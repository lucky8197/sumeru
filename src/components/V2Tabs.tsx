import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClipboardHistory, type ClipRecord } from '../lib/clipboardAuto';
import { classifyClipKind, countByFilter, clipTitle, searchClipItems, type ClipFilterKind } from '../lib/clipboardModel';
import { hideWindow, writeClipboardText, type ClipDetail } from '../lib/tauriApi';
import { useToolsStore } from '../store/toolsStore';
import { IconRefresh, IconSearch, IconClose, IconPin, IconCopy, IconRichText, IconPaste, IconStar, IconText } from './Icons';
import { TEXT_OPS, transformText, type TextOp } from '../lib/textTools';


function timeAgo(ts?: number): string {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return new Date(ts).toLocaleDateString();
}

function fmtBytes(n?: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

type Filter = ClipFilterKind;

/** 按空格分词，用 <mark> 包住命中的关键词，其余文本原样保留。 */
function highlightMatch(text: string, query: string) {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return text;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, (ch) => '\\' + ch));
  const re = new RegExp('(' + escaped.join('|') + ')', 'gi');
  const parts = text.split(re);
  return parts.map((p, i) => (i % 2 === 1 ? <mark key={i} className="clip-mark">{p}</mark> : p));
}

export function ClipboardTab() {
  const clip = useClipboardHistory();
  const addTool = useToolsStore((s) => s.add);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, ClipDetail>>({});
  const [preview, setPreview] = useState<{ item: ClipRecord; src?: string; error?: string } | null>(null);
  const [toast, setToast] = useState('');
  const [previewCopied, setPreviewCopied] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const flash = (m: string) => {
    setToast(m);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  };
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPreview(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [preview]);
  useEffect(() => {
    if (!menuId) return;
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.clip-menu') || t.closest('.clip-more')) return;
      setMenuId(null);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menuId]);

  const byFilter = clip.items.filter((it) => classifyClipKind(it, filter));
  const items = searchClipItems(byFilter, query);
  const counts = countByFilter(clip.items);
  // 预取可见文本条目的纯文本与 HTML，供展开预览和富文本复制使用。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const missing = items.filter((it) => it.kind === 'text' && !detail[it.id]).slice(0, 12);
      for (const it of missing) {
        try { const d = await clip.detail(it.id); if (!cancelled) setDetail((prev) => ({ ...prev, [it.id]: d })); } catch { /* 忽略单条失败 */ }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.id).join(','), detail]);
  const openPreview = async (it: ClipRecord) => {
    if (it.kind !== 'image') return;
    setPreviewCopied(false);
    setPreview({ item: it });
    try {
      const src = await clip.previewImage(it.id);
      setPreview((cur) => (cur && cur.item.id === it.id ? { ...cur, src } : cur));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPreview((cur) => (cur && cur.item.id === it.id ? { ...cur, error: msg } : cur));
    }
  };
  const copyItem = async (it: ClipRecord) => {
    setBusyId(it.id); setMenuId(null);
    try {
      if (it.kind === 'image') { await clip.copyImage(it.id); flash('已复制图片'); }
      else if (it.text) { await clip.copyText(it.text); flash('已复制全文'); }
      setCopiedId(it.id); setTimeout(() => setCopiedId((v) => (v === it.id ? null : v)), 1500);
    } finally { setBusyId(null); }
  };
  const copyPreviewImage = async () => {
    if (!preview || preview.error) return;
    setBusyId(preview.item.id);
    try {
      await clip.copyImage(preview.item.id);
      setPreviewCopied(true);
      setCopiedId(preview.item.id);
      flash('已复制图片，可直接粘贴');
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => { setPreviewCopied(false); setToast(''); }, 2200);
    } catch (e) {
      flash('复制图片失败：' + (e instanceof Error ? e.message : String(e)));
    } finally { setBusyId(null); }
  };
  const copyPlain = async (it: ClipRecord) => {
    if (it.kind === 'image') return openPreview(it);
    setMenuId(null);
    const src = detail[it.id]?.text ?? it.text ?? '';
    await clip.copyText(src);
    flash('已复制为纯文本');
  };
  const copyHtml = async (it: ClipRecord) => {
    if (it.kind === 'image') return openPreview(it);
    setMenuId(null);
    let html = detail[it.id]?.html;
    if (!html) { try { html = (await clip.detail(it.id)).html; } catch { /* ignore */ } }
    if (html) { await clip.copyRich(html, it.text ?? ''); flash('已复制富文本（粘贴到 Word/邮件会保留段落与列表）'); }
    else { await clip.copyText(it.text ?? ''); flash('已复制纯文本'); }
  };
  const pasteItem = async (it: ClipRecord) => {
    if (it.kind === 'image') return openPreview(it);
    setMenuId(null);
    let html = detail[it.id]?.html;
    if (!html) { try { html = (await clip.detail(it.id)).html; } catch { /* ignore */ } }
    await clip.pasteText(it.text ?? '', html);
    flash('已粘贴到当前窗口（面板已隐藏）');
    setTimeout(() => { void hideWindow(); }, 120);
  };
  const saveAsTool = (it: ClipRecord) => {
    if (it.kind === 'image' || !it.text) return;
    const target = it.text.trim();
    if (!target) return;
    const dup = useToolsStore.getState().tools.find((t) => t.type === 'snippet' && t.target === target);
    setMenuId(null);
    if (dup) { flash('该文本已经是工具「' + dup.name + '」'); return; }
    const name = clipTitle(it.text);
    addTool({ name, type: 'snippet', target });
    flash('已收藏为工具片段「' + name + '」，可在工具页搜索并回车粘贴');
  };
  const filters: { k: Filter; label: string }[] = [
    { k: 'all', label: '全部' }, { k: 'text', label: '文本' },
    { k: 'image', label: '图片' }, { k: 'link', label: '链接' },
  ];
  const isSearching = query.trim().length > 0;
  return (
    <div className="tab-body" onClick={() => { if (menuId) setMenuId(null); }}>
      <div className="clip-toolbar">
        <div className="clip-filters" role="tablist">
          {filters.map((f) => (
            <button key={f.k} role="tab" aria-selected={filter === f.k}
              className={'clip-filter' + (filter === f.k ? ' active' : '')} onClick={() => { setFilter(f.k); setMenuId(null); }}>
              {f.label}<span className="clip-count">{counts[f.k]}</span>
            </button>
          ))}
        </div>
        <div className="clip-actions">
          <button className="op-btn" title="重新读取剪贴板历史" onClick={() => void clip.refresh()}><IconRefresh /> 刷新</button>
        </div>
      </div>
      <div className="clip-search">
        <span className="clip-search-ico"><IconSearch size={14} /></span>
        <input className="search" value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setQuery(''); } }}
          placeholder="搜索剪贴板历史（文本/链接关键词，图片可输 680x520）…" aria-label="搜索剪贴板历史" />
        {query && <button className="clip-search-clear" title="清除搜索" aria-label="清除搜索" onClick={() => setQuery('')}><IconClose /></button>}
      </div>
      {clip.status && <div className="clip-status">{clip.status}</div>}
      <div className="tool-list clip-list">
        {!clip.loading && items.length === 0 && (
          <div className="empty">
            <div className="empty-title">{isSearching ? '没有匹配的剪贴板记录' : (clip.items.length ? '该分类下暂无记录' : '剪贴板历史还是空的')}</div>
            <div>{isSearching ? '换个关键词试试；搜索只匹配当前分类，点「全部」可搜全部类型' : '复制文字或截图（如 Win+Shift+S、QQ/微信截图），约 1 秒内自动出现在这里'}</div>
          </div>
        )}
        {items.map((it) => {
          const isImage = it.kind === 'image';
          const expanded = expandedId === it.id;
          const d = detail[it.id];
          return (
            <div key={it.id} className={'clip-item' + (isImage ? ' clip-image' : '') + (it.pinned ? ' pinned' : '') + (copiedId === it.id ? ' copied' : '')}>
              <button className="clip-main" onClick={() => { if (isImage) void openPreview(it); else void copyItem(it); }} disabled={busyId === it.id}
                title={isImage ? '点击预览大图（在预览中可复制）' : '点击复制全文'}>
                {isImage && it.thumb ? (
                  <img className="clip-thumb" src={it.thumb} alt={`${it.width} x ${it.height} 图片`} draggable={false} />
                ) : null}
                <div className="clip-meta">
                  {isImage ? (
                    <div className="clip-line">
                      <span className="clip-badge image">图片</span>
                      <span className="clip-dim">{it.width} × {it.height}</span>
                      {it.bytes ? <span className="clip-dim">{fmtBytes(it.bytes)}</span> : null}
                    </div>
                  ) : (
                    <>
                      <div className={'clip-text' + (expanded ? ' expanded' : '')}>{isSearching ? highlightMatch(d?.text ?? it.text ?? '', query) : (it.text)}</div>
                      <div className="clip-line">
                        {it.link ? <span className="clip-badge link">链接</span> : null}
                        {it.link ? <span className="clip-dim clip-url">{it.text}</span> : null}
                      </div>
                    </>
                  )}
                  <div className="clip-line clip-sub">
                    <span>{timeAgo(it.createdAt)}</span>
                    {copiedId === it.id ? <span className="clip-copied">已复制</span> : null}
                  </div>
                </div>
              </button>
              <div className="clip-item-actions">
                {isImage
                  ? <button className="clip-icon preview" title="预览大图" aria-label="预览大图" onClick={() => void openPreview(it)}><IconSearch size={15} /></button>
                  : <button className={'clip-icon clip-more' + (menuId === it.id ? ' active' : '')} title="更多操作" aria-label="更多操作" onClick={(e) => {
                      e.stopPropagation();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      const menuH = 210; // 菜单实测高度，向上弹出时用来算起点
                      const below = window.innerHeight - r.bottom;
                      const rawTop = below >= menuH + 8 ? r.bottom + 4 : r.top - menuH - 4;
                      // 按钮坐标可能超出窗口，把菜单夹紧在可见区域内。
                      const top = Math.max(8, Math.min(rawTop, window.innerHeight - menuH - 8));
                      setMenuPos({ top, right: Math.max(8, window.innerWidth - r.right) });
                      setMenuId(menuId === it.id ? null : it.id);
                    }}>···</button>}
<button className={'clip-icon' + (it.pinned ? ' active' : '')} title={it.pinned ? '取消固定' : '固定'}
                  aria-label={it.pinned ? '取消固定' : '固定'} onClick={() => void clip.togglePin(it.id)}><IconPin filled={!!it.pinned} /></button>
                <button className="clip-icon danger" title="删除这条记录" aria-label="删除这条记录" onClick={() => void clip.remove(it.id)}><IconClose /></button>
              </div>
              {expanded && !isImage && (
                <div className="clip-expand">
                  <pre className="clip-expand-text">{d?.text ?? it.text ?? ''}</pre>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {menuId && menuPos && (() => {
        const it = clip.items.find((x) => x.id === menuId);
        if (!it || it.kind === 'image') return null;
        const expanded = expandedId === it.id;
        return createPortal((
          <div className="clip-menu" role="menu" style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }} onClick={(e) => e.stopPropagation()}>
            <button role="menuitem" onClick={() => void copyItem(it)}><IconCopy /> 复制全文</button>
<button role="menuitem" onClick={() => void copyPlain(it)}><IconText /> 复制为纯文本</button>
            <button role="menuitem" onClick={() => void copyHtml(it)}><IconRichText /> 复制为富文本（保留段落/列表）</button>
            <button role="menuitem" onClick={() => void pasteItem(it)}><IconPaste /> 直接粘贴到当前窗口</button>
            <button role="menuitem" disabled={!it.text?.trim()} onClick={() => saveAsTool(it)}><IconStar filled={false} /> 收藏为工具片段</button>
            <button role="menuitem" onClick={() => { setMenuId(null); setExpandedId(expanded ? null : it.id); }}>{expanded ? '收起全文' : '展开全文预览'}</button>
          </div>
        ), document.body);
      })()}
      {toast && !preview && createPortal(<div className="clip-toast" role="status">{toast}</div>, document.body)}
      {preview && createPortal((
        <div className="clip-preview-backdrop" onClick={() => setPreview(null)}>
          <div className="clip-preview-card" onClick={(e) => e.stopPropagation()}>
            <div className="clip-preview-head">
              <div className="clip-preview-title">图片预览 <span className="clip-dim">{preview.item.width} × {preview.item.height}{preview.item.bytes ? ' · ' + fmtBytes(preview.item.bytes) : ''}</span></div>
              <button className="clip-preview-close" title="关闭预览" aria-label="关闭预览" onClick={() => setPreview(null)}><IconClose /></button>
            </div>
            <div className="clip-preview-stage">
              {preview.error ? (
                <div className="clip-preview-error">原图加载失败：{preview.error}</div>
              ) : preview.src ? (
                <img className="clip-preview-img" src={preview.src} alt={`${preview.item.width} × ${preview.item.height} 图片预览`} draggable={false} />
              ) : (
                <div className="clip-preview-loading">正在加载原图…</div>
              )}
            </div>
            <div className="clip-preview-foot">
              <span className="clip-dim">{timeAgo(preview.item.createdAt)}{previewCopied ? ' · 已复制到剪贴板' : ''}</span>
              <div className="clip-preview-actions">
                <button className={'op-btn primary' + (previewCopied ? ' copied' : '')} disabled={!!preview.error || busyId === preview.item.id} onClick={() => void copyPreviewImage()}>{previewCopied ? '✓ 已复制' : '复制图片'}</button>
                <button className="op-btn" onClick={() => setPreview(null)}>关闭</button>
              </div>
            </div>
          </div>
        </div>
      ), document.body)}
    </div>
  );
}


export function TextTab() {
  const [input, setInput] = useState('');
  const [op, setOp] = useState<TextOp>('upper');
  const output = transformText(op, input);
  const copy = async () => { try { await writeClipboardText(output); } catch {} };
  return (
    <div className="tab-body">
      <textarea className="text-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="粘贴要处理的文字…" />
      <div className="op-row">{TEXT_OPS.map((x) => (
        <button key={x.op} className={"op-btn " + (op === x.op ? 'active' : '')} onClick={() => setOp(x.op)}>{x.label}</button>
      ))}</div>
      <pre className="text-output">{output || '结果'}</pre>
      <button className="primary wide" onClick={() => void copy()}>复制结果</button>
    </div>
  );
}