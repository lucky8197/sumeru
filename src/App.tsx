import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rankTools } from './lib/matcher';
import { useToolsStore } from './store/toolsStore';
import { ToolList } from './components/ToolList';
import { IconClose, IconFolder, IconDownload, IconUpload, IconSun, IconMoon, IconSpark, IconDownloadArrow } from './components/Icons';
import { AddToolDialog, type ToolForm } from './components/AddToolDialog';
import { ClipboardTab, TextTab } from './components/V2Tabs';
import { ColorTab } from './components/ColorTab';
import { HotkeyDialog } from './components/HotkeyDialog';
import { HotkeyHealthTab } from './components/HotkeyHealthTab';
import type { ScoredTool } from './lib/matcher';
import { hideWindow, hotkeyStatus, launchToolRemote, loadTools, onOpenShortcut, onOpenTab, registerHotkey, unregisterHotkey, resolveDroppedPaths, pickFiles, onFileDrop, startWindowDrag, saveJsonViaDialog, openJsonViaDialog } from './lib/tauriApi';
import { matchToolByNatural } from './lib/natural';
import { parseImport } from './lib/configIO';
import { startClipboardAuto } from './lib/clipboardAuto';
import type { ToolType } from './types';

type Mode = 'tools' | 'clipboard' | 'text' | 'color' | 'hotkeys';

export default function App() {
  const { tools, hydrate, add, update, toggle, markUsed } = useToolsStore();
  const [mode, setMode] = useState<Mode>('tools');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [hotkeyFor, setHotkeyFor] = useState<string | null>(null);
  const [panelKey, setPanelKey] = useState('Alt+Q');
  const [dragActive, setDragActive] = useState(false);
  const [dropMsg, setDropMsg] = useState('');
  const [dropBusy, setDropBusy] = useState(false);
  const [light, setLight] = useState(() => localStorage.getItem('sumeru.theme') === 'light');
  const inputRef = useRef<HTMLInputElement>(null);
  const items = useMemo(() => {
    const ranked = rankTools(tools, query);
    if (ranked.length) return ranked;
    const natural = matchToolByNatural(query, tools);
    return natural ? [{ tool: natural, score: 1 }] : ranked;
  }, [tools, query]);

  useEffect(() => { void loadTools().then(hydrate); }, [hydrate]);
  useEffect(() => { void startClipboardAuto(); }, []);
  useEffect(() => {
    let alive = true;
    void hotkeyStatus().then((s) => { if (alive && s.show) setPanelKey(s.show); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => { document.body.classList.toggle('light', light); localStorage.setItem('sumeru.theme', light ? 'light' : 'dark'); }, [light]);
  useEffect(() => {
    let un = () => {};
    void onOpenShortcut(() => { setQuery(''); setMode('tools'); setTimeout(() => inputRef.current?.focus(), 30); }).then((fn) => { un = fn; });
    return () => un();
  }, []);
  useEffect(() => {
    let un = () => {};
    const modes: Mode[] = ['tools', 'clipboard', 'text', 'color', 'hotkeys'];
    void onOpenTab((m) => { if (modes.includes(m as Mode)) { setQuery(''); setMode(m as Mode); } }).then((fn) => { un = fn; });
    return () => un();
  }, []);

  const exportTools = async () => {
    try {
      const saved = await saveJsonViaDialog(`sumeru-tools-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(tools, null, 2));
      if (saved) setDropMsg('已导出到 ' + saved);
      setTimeout(() => setDropMsg(''), 4000);
    } catch (e) { setDropMsg('导出失败：' + (e instanceof Error ? e.message : String(e))); setTimeout(() => setDropMsg(''), 6000); }
  };
  const importTools = async () => {
    try {
      const text = await openJsonViaDialog();
      if (!text) return;
      const parsed = parseImport(text);
      if (!parsed) { setDropMsg('文件格式不正确，未找到可导入的工具'); setTimeout(() => setDropMsg(''), 4000); return; }
      const merged = [...tools, ...parsed.filter((p) => !tools.some((t) => t.id === p.id))];
      hydrate(merged); void (await import('./lib/tauriApi')).saveTools(merged);
      setDropMsg('已导入 ' + parsed.length + ' 个工具');
      setTimeout(() => setDropMsg(''), 4000);
    } catch (e) { setDropMsg('导入失败：' + (e instanceof Error ? e.message : String(e))); setTimeout(() => setDropMsg(''), 6000); }
  };
  const saveForm = (f: ToolForm) => {
    if (editing) update(editing, { ...f, pinyinInitials: f.alias.join('') });
    else add(f);
    setShowAdd(false); setEditing(null);
  };
  const openAdd = () => { setEditing(null); setShowAdd(true); };
  const openEdit = (item: ScoredTool) => { setEditing(item.tool.id); setShowAdd(true); };
  const saveHotkey = async (hk: string | undefined): Promise<void> => {
    if (!hotkeyFor) return;
    const tool = tools.find((t) => t.id === hotkeyFor);
    if (hk) {
      // 先注册新组合；失败时会抛错，不覆盖旧配置。
      await registerHotkey(hk);
    }
    if (tool?.hotkey && tool.hotkey !== hk) {
      try { await unregisterHotkey(tool.hotkey); } catch { /* 旧键可能已失效，忽略 */ }
    }
    update(hotkeyFor, { hotkey: hk });
    setHotkeyFor(null);
  };

  const registerDropped = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    setDropBusy(true); setDropMsg('');
    try {
      const candidates = await resolveDroppedPaths(paths);
      let added = 0;
      for (const c of candidates) {
        if (!c.target || !c.name) continue;
        const exists = useToolsStore.getState().tools.some((t) => t.target.toLowerCase() === c.target.toLowerCase());
        if (exists) continue;
        const entry = add({ name: c.name, type: (c.type as ToolType) ?? 'file', target: c.target, args: c.args, alias: [], group: '' });
        void entry;
        added += 1;
      }
      const skipped = candidates.length - added;
      setDropMsg(added || skipped ? `已注册 ${added} 个${skipped ? `，跳过 ${skipped} 个重复/无效项` : ''}` : '未识别到可注册的文件');
      setTimeout(() => setDropMsg(''), 3500);
    } catch (e) {
      setDropMsg('解析失败：' + (e instanceof Error ? e.message : String(e)));
      setTimeout(() => setDropMsg(''), 5000);
    } finally { setDropBusy(false); }
  }, [add]);

  const handlePickFiles = useCallback(async () => {
    try { const picked = await pickFiles(); await registerDropped(picked); } catch (e) { setDropMsg('选择文件失败：' + (e instanceof Error ? e.message : String(e))); }
  }, [registerDropped]);

  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void onFileDrop((paths) => { setDragActive(false); void registerDropped(paths); }, () => setDragActive(true), () => setDragActive(false)).then((fn) => { if (alive) un = fn; else fn(); });
    return () => { alive = false; un?.(); };
  }, [registerDropped]);

  const pick = useCallback((item: ScoredTool) => {
    markUsed(item.tool.id); setDropMsg('');
    void launchToolRemote(item.tool).then(() => {
      void hideWindow();
    }).catch((e) => {
      setDropMsg('启动失败：' + (e instanceof Error ? e.message : String(e)));
      setTimeout(() => setDropMsg(''), 5000);
    });
  }, [markUsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (document.querySelector('.clip-preview-backdrop')) return; e.preventDefault(); void hideWindow(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  const tabs: { m: Mode; label: string }[] = [
    { m: 'tools', label: '工具' }, { m: 'clipboard', label: '剪贴板' },
    { m: 'text', label: '文本' }, { m: 'color', label: '取色' },
    { m: 'hotkeys', label: '热键' },
  ];

  const onPanelMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    // 这些区域不触发窗口拖动。
    if (target.closest('button, input, textarea, select, a, label, [role="button"], [role="option"], [role="tab"], .dialog, .dialog-backdrop, .tool-item, .clip-item, .clip-main, .hk-record, .hotkey-record, .tab-body, .tool-list, .drop-overlay, img')) return;
    // 其余空白区域按住可拖动窗口。
    if (window.getSelection?.()?.toString()) return;
    e.preventDefault();
    void startWindowDrag();
  };

  return (
    <div className="panel" onMouseDown={onPanelMouseDown}>
      <div className="tab-bar">
        <div className="tab-list">
          {tabs.map((t) => (
            <button key={t.m} className={"tab " + (mode === t.m ? 'active' : '')} onClick={() => setMode(t.m)}>{t.label}</button>
          ))}
        </div>
        <button className="win-close" title="隐藏到托盘（仍可用热键唤起）" aria-label="隐藏到托盘" onClick={() => { setQuery(''); void hideWindow(); }}><IconClose /></button>
      </div>
      {mode === 'tools' && (<>
        <div className="search-row">
          <span className="logo"><IconSpark /></span>
          <input ref={inputRef} className="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="须弥 · 搜索工具，w/d/l+空格按组筛选  拖入 exe/快捷方式注册" />
          <button className="add-btn" onClick={openAdd} title="手动注册工具">+</button>
          <button className="add-btn" onClick={() => void handlePickFiles()} title="选择文件/快捷方式注册" disabled={dropBusy}><IconFolder /></button>
        </div>
        <ToolList items={items} hasTools={tools.length > 0} onPick={pick} onToggle={toggle} onEdit={openEdit} onHotkey={(i) => setHotkeyFor(i.tool.id)} />
      </>)}
      {mode === 'clipboard' && <ClipboardTab />}
      {mode === 'text' && <TextTab />}
      {mode === 'color' && <ColorTab />}
      {mode === 'hotkeys' && <HotkeyHealthTab panelKey={panelKey} onPanelKeyChange={(k) => setPanelKey(k)} />}
      {dragActive && (<div className="drop-overlay"><div className="drop-card"><div className="drop-ico"><IconDownloadArrow /></div><div className="drop-title">松开即可注册工具</div><div>支持 .exe 程序、.lnk 快捷方式、.url 网址快捷方式、文件夹和其它文件</div></div></div>)}
      {dropMsg && <div className="drop-toast">{dropMsg}</div>}
      <div className="footer"><span className="footer-hint">↑↓ 选择 · Enter 启动 · {panelKey} 唤起/隐藏 · Esc 关闭</span><span className="footer-tools"><button className="theme-btn" title="导出工具配置" aria-label="导出工具配置" onClick={() => void exportTools()}><IconDownload /></button><button className="theme-btn" title="导入工具配置" aria-label="导入工具配置" onClick={() => void importTools()}><IconUpload /></button><button className="theme-btn" title={light ? '切换到深色主题' : '切换到浅色主题'} aria-label="切换主题" onClick={() => setLight((v) => !v)}>{light ? <IconMoon /> : <IconSun />}</button></span></div>
      {hotkeyFor && <HotkeyDialog tool={tools.find((t) => t.id === hotkeyFor)!} tools={tools} onSave={saveHotkey} onClose={() => setHotkeyFor(null)} />}
      {showAdd && <AddToolDialog initial={editing ? tools.find((t) => t.id === editing) : undefined} onSave={saveForm} onClose={() => { setShowAdd(false); setEditing(null); }} />}
    </div>
  );
}