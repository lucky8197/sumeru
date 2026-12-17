import type { ToolEntry } from '../types';

// 确定性解析：识别“打开/启动 + 工具名”这类口令，不依赖模型。
export function matchToolByNatural(text: string, tools: ToolEntry[]): ToolEntry | undefined {
  const q = text.replace(/^(请|帮我|帮我打开|打开|启动|运行|开一下)\s*/, '').trim().toLowerCase();
  if (!q) return undefined;
  const enabled = tools.filter((t) => t.enabled);
  // 匹配优先级：精确名 > 别名 > 包含；同分取使用频率高者。
  const exact = enabled.find((t) => t.name.toLowerCase() === q);
  if (exact) return exact;
  const alias = enabled.find((t) => (t.alias ?? []).some((a) => a.toLowerCase() === q));
  if (alias) return alias;
  const contains = enabled.filter((t) => t.name.toLowerCase().includes(q) || (t.alias ?? []).some((a) => a.toLowerCase().includes(q)));
  return contains.sort((a, b) => b.useCount - a.useCount)[0];
}
