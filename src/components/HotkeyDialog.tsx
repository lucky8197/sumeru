import { useEffect, useRef, useState } from 'react';
import { conflictMessage, detectHotkeyConflict, normalizeHotkey, type Conflict } from '../lib/hotkeys';
import { probeHotkeys, type HotkeyProbe } from '../lib/tauriApi';
import type { ToolEntry } from '../types';

export function HotkeyDialog({ tool, tools, onSave, onClose }: {
  tool: ToolEntry;
  tools: ToolEntry[];
  onSave: (hotkey: string | undefined) => void | Promise<void>;
  onClose: () => void;
}) {
  const [keys, setKeys] = useState<string[]>([]);
  const [conflict, setConflict] = useState<Conflict>({ kind: 'none' });
  const [probe, setProbe] = useState<HotkeyProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [saving, setSaving] = useState(false);
  const value = normalizeHotkey(keys);
  const seq = useRef(0);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      const arr: string[] = [];
      if (e.ctrlKey) arr.push('Control');
      if (e.altKey) arr.push('Alt');
      if (e.shiftKey) arr.push('Shift');
      if (e.metaKey) arr.push('Meta');
      if (!['Control','Alt','Shift','Meta'].includes(e.key)) arr.push(e.key);
      const next = normalizeHotkey(arr);
      setKeys(next ? arr : []);
      setSaveErr('');
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, []);

  useEffect(() => {
    if (!value) { setConflict({ kind: 'none' }); setProbe(null); return; }
    setConflict(detectHotkeyConflict(value, tools, tool.id));
    const my = ++seq.current;
    setProbing(true);
    void probeHotkeys([value]).then((res) => {
      if (my !== seq.current) return;
      setProbe(res[0] ?? null);
    }).catch(() => { if (my === seq.current) setProbe(null); })
      .finally(() => { if (my === seq.current) setProbing(false); });
  }, [value, tools, tool.id]);

  const frontBlock = conflict.kind !== 'none' ? conflictMessage(conflict) : '';
  const ownToolHotkey = probe?.status === 'self' && !!tool.hotkey && tool.hotkey.toLowerCase() === value.toLowerCase();
  const nativeBlocked = !!probe && probe.status !== 'free' && !ownToolHotkey;
  const blocked = !!frontBlock || nativeBlocked;
  const nativeReason = !probe ? ''
    : probe.status === 'occupied' ? '该组合已被其他程序全局占用'
    : probe.status === 'system' ? ('该组合是 Windows 系统热键' + (probe.note ? '（' + probe.note + '）' : ''))
    : probe.status === 'self' ? ('已被' + (probe.owner || '须弥其他功能') + '占用')
    : probe.status === 'invalid' ? (probe.note || '该组合无法注册')
    : '';
  const warning = frontBlock || (nativeBlocked ? nativeReason : '') || (probe?.advisory ? '注意：' + probe.advisory : '');
  const statusText = !value ? '' : probing ? '正在检测系统占用…' : probe ? (probe.status === 'free' ? '系统检测：未被占用' : '') : '';

  const submit = async () => {
    if (!value || blocked || saving) return;
    setSaving(true); setSaveErr('');
    try {
      await onSave(value);
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally { setSaving(false); }
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>设置快捷键 · {tool.name}</h3>
        <div className={'hotkey-record' + (!value ? ' recording' : '')} onClick={() => { setKeys([]); setSaveErr(''); }}>
          {value || '按下快捷键…（如 F8 或 Ctrl+Alt+W）'}
        </div>
        {statusText && <div className="hotkey-ok">{statusText}</div>}
        {warning && <div className="hotkey-warn">{warning}</div>}
        {saveErr && <div className="hotkey-warn">注册失败：{saveErr}</div>}
        <div className="dialog-actions">
          {tool.hotkey && <button onClick={() => void onSave(undefined)}>清除</button>}
          <button onClick={onClose}>取消</button>
          <button className="primary" disabled={!value || blocked || probing || saving} onClick={() => void submit()}>{saving ? '保存中…' : '保存'}</button>
        </div>
      </div>
    </div>
  );
}