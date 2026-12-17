import type { ToolEntry } from '../types';

// 导入文件按不可信数据处理：只认数组与必要字段，缺省字段补默认值。
export function parseImport(text: string): ToolEntry[] | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data)) return null;
    const out: ToolEntry[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      if (typeof o.name !== 'string' || typeof o.target !== 'string' || typeof o.type !== 'string') continue;
      out.push({
        id: typeof o.id === 'string' ? o.id : `${Date.now()}-${out.length}`,
        name: o.name, type: o.type as ToolEntry['type'], target: o.target,
        args: typeof o.args === 'string' ? o.args : undefined,
        alias: Array.isArray(o.alias) ? o.alias.filter((x): x is string => typeof x === 'string') : [],
        pinyin: typeof o.pinyin === 'string' ? o.pinyin : undefined,
        pinyinInitials: typeof o.pinyinInitials === 'string' ? o.pinyinInitials : undefined,
        group: typeof o.group === 'string' ? o.group : undefined,
        hotkey: typeof o.hotkey === 'string' ? o.hotkey : undefined,
        useCount: typeof o.useCount === 'number' ? o.useCount : 0,
        enabled: typeof o.enabled === 'boolean' ? o.enabled : true,
        createdAt: typeof o.createdAt === 'number' ? o.createdAt : Date.now(),
      } as ToolEntry);
    }
    return out;
  } catch { return null; }
}
