import type { ScoredTool } from '../lib/matcher';
import { IconKeyboard, IconEdit, IconPower } from './Icons';

const TYPE_LABEL: Record<string, string> = {
  app: '应用', file: '文件', url: '网址', command: '命令', snippet: '片段',
};

export function ToolItem({ item, active, onPick, onToggle, onEdit, onHotkey }: {
  item: ScoredTool;
  active: boolean;
  onPick: () => void;
  onToggle: () => void;
  onEdit: () => void;
  onHotkey: () => void;
}) {
  const { tool } = item;
  return (
    <div className={"tool-item " + (active ? 'active ' : '') + (tool.enabled ? '' : 'disabled')}
      onClick={onPick} role="option" aria-selected={active}>
      <span className="tool-type">{TYPE_LABEL[tool.type]}</span>
      <span className="tool-name">{tool.name}</span>
      <span className="tool-target">{tool.target}</span>
      <div className="tool-actions">
        {tool.hotkey && <button className="tool-type tool-hotkey" onClick={(e) => { e.stopPropagation(); onHotkey(); }} title="设置快捷键">{tool.hotkey}</button>}
        <button className="tool-toggle" onClick={(e) => { e.stopPropagation(); onHotkey(); }} title="设置快捷键" aria-label="设置快捷键"><IconKeyboard /></button>
        <button className="tool-toggle" onClick={(e) => { e.stopPropagation(); onEdit(); }} title="编辑" aria-label="编辑"><IconEdit /></button>
        <button className={'tool-toggle tool-power' + (tool.enabled ? ' on' : ' off')} onClick={(e) => { e.stopPropagation(); onToggle(); }}
          title={tool.enabled ? '禁用' : '启用'} aria-label={tool.enabled ? '禁用' : '启用'}>
          <IconPower />
        </button>
      </div>
    </div>
  );
}