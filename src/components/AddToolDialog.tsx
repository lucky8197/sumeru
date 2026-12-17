import { useState } from 'react';
import type { ToolEntry, ToolType } from '../types';

export interface ToolForm { name: string; type: ToolType; target: string; alias: string[]; group: string }
export function AddToolDialog({ initial, onSave, onClose }: {
  initial?: ToolEntry;
  onSave: (input: ToolForm) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<ToolType>(initial?.type ?? 'app');
  const [target, setTarget] = useState(initial?.target ?? '');
  const [alias, setAlias] = useState((initial?.alias ?? []).join(', '));
  const [group, setGroup] = useState(initial?.group ?? '');

  const submit = () => {
    if (!name.trim() || !target.trim()) return;
    onSave({
      name: name.trim(), type, target: target.trim(),
      alias: alias.split(/[,，\s]+/).filter(Boolean), group: group.trim(),
    });
    onClose();
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{initial ? '编辑工具' : '注册高频工具'}</h3>
        <label>名称<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="微信" /></label>
        <label>类型<select value={type} onChange={(e) => setType(e.target.value as ToolType)}>
          <option value="app">应用</option><option value="file">文件/文件夹</option>
          <option value="url">网址</option><option value="command">命令/脚本</option>
          <option value="snippet">文本片段</option>
        </select></label>
        <label>目标<input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="路径 / URL / 命令 / 文本" /></label>
        <label>别名（逗号分隔）<input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="wx, wechat" /></label>
        <label>分组<input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="工作 / 生活 / 开发" /></label>
        <div className="dialog-actions">
          <button onClick={onClose}>取消</button>
          <button className="primary" onClick={submit} disabled={!name.trim() || !target.trim()}>{initial ? '保存' : '添加'}</button>
        </div>
      </div>
    </div>
  );
}