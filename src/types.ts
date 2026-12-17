export type ToolType = 'app' | 'file' | 'url' | 'command' | 'snippet';

export interface ToolEntry {
  id: string;
  name: string;
  type: ToolType;
  target: string;
  args?: string;
  alias?: string[];
  pinyin?: string;
  pinyinInitials?: string;
  group?: string;
  hotkey?: string;
  useCount: number;
  lastUsed?: number;
  createdAt: number;
  enabled: boolean;
  confirmBeforeRun?: boolean;
}

export function createTool(partial: Partial<ToolEntry> & Pick<ToolEntry, 'name' | 'type' | 'target'>): ToolEntry {
  return {
    id: partial.id ?? crypto.randomUUID(),
    name: partial.name,
    type: partial.type,
    target: partial.target,
    args: partial.args,
    alias: partial.alias ?? [],
    pinyin: partial.pinyin,
    pinyinInitials: partial.pinyinInitials,
    group: partial.group,
    hotkey: partial.hotkey,
    useCount: partial.useCount ?? 0,
    lastUsed: partial.lastUsed,
    createdAt: partial.createdAt ?? Date.now(),
    enabled: partial.enabled ?? true,
    confirmBeforeRun: partial.confirmBeforeRun ?? false,
  };
}
