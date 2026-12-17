import { useEffect, useState } from 'react';
import type { ScoredTool } from '../lib/matcher';
import { ToolItem } from './ToolItem';

export function ToolList({ items, hasTools, onPick, onToggle, onEdit, onHotkey }: {
  items: ScoredTool[];
  hasTools: boolean;
  onPick: (item: ScoredTool) => void;
  onToggle: (id: string) => void;
  onEdit: (item: ScoredTool) => void;
  onHotkey: (item: ScoredTool) => void;
}) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
      if (e.key === 'Enter' && items[active]) { e.preventDefault(); onPick(items[active]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, active, onPick]);

  return (
    <div className="tool-list" role="listbox">
      {items.length === 0 && (
        <div className="empty">
          {hasTools ? (
            '没有匹配的工具'
          ) : (
            <>
              <div className="empty-title">还没有注册工具</div>
              <div>把 .exe 可执行文件、.lnk 快捷方式或其它文件拖到这里即可注册</div>
              <div>也可以点右上角 + 手动添加，或点上方文件夹图标选择文件</div>
              <div className="empty-tagline">须弥 · 轻量本地的 Windows 效率面板：热键冲突能查 · 剪贴板原图能看 · 全部免费不登录</div>
            </>
          )}
        </div>
      )}
      {items.map((item, i) => (
        <ToolItem key={item.tool.id} item={item} active={i === active}
          onPick={() => onPick(item)} onToggle={() => onToggle(item.tool.id)} onEdit={() => onEdit(item)} onHotkey={() => onHotkey(item)} />
      ))}
    </div>
  );
}