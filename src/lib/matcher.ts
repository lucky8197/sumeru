import type { ToolEntry } from '../types';

export interface ScoredTool { tool: ToolEntry; score: number }

export const FIELD_WEIGHTS = {
  namePrefix: 100, nameContains: 80, alias: 60,
  pinyinInitials: 50, pinyin: 40, group: 20, target: 10,
} as const;

function norm(s: string | undefined): string { return (s ?? '').trim().toLowerCase(); }

// 分组前缀固定为 w/d/l，不提供自定义。
const GROUP_PREFIX: Record<string, string> = { w: '工作', d: '开发', l: '生活' };

interface ParsedQuery { group?: string; text: string }
export function parseQuery(raw: string): ParsedQuery {
  const i = raw.indexOf(' ');
  if (i > 0) {
    const key = norm(raw.slice(0, i));
    if (GROUP_PREFIX[key]) return { group: GROUP_PREFIX[key], text: norm(raw.slice(i + 1)) };
  }
  return { text: norm(raw) };
}

export function scoreTool(tool: ToolEntry, rawQuery: string): number {
  if (!tool.enabled) return -1;
  const q = norm(rawQuery);
  if (!q) return 0;
  const name = norm(tool.name), target = norm(tool.target);
  const aliases = (tool.alias ?? []).map(norm);
  const initials = norm(tool.pinyinInitials), pinyin = norm(tool.pinyin), group = norm(tool.group);
  let score = -1;
  if (name.startsWith(q)) score = FIELD_WEIGHTS.namePrefix;
  else if (name.includes(q)) score = FIELD_WEIGHTS.nameContains;
  if (aliases.some((a) => a.startsWith(q) || a.includes(q))) score = Math.max(score, FIELD_WEIGHTS.alias);
  if (initials && initials.startsWith(q)) score = Math.max(score, FIELD_WEIGHTS.pinyinInitials);
  if (pinyin && pinyin.startsWith(q)) score = Math.max(score, FIELD_WEIGHTS.pinyin);
  if (group && group.includes(q)) score = Math.max(score, FIELD_WEIGHTS.group);
  if (target.includes(q)) score = Math.max(score, FIELD_WEIGHTS.target);
  return score;
}

export function rankTools(tools: ToolEntry[], query: string, limit = 50): ScoredTool[] {
  const parsed = parseQuery(query);
  return tools
    .map((tool) => ({ tool, score: scoreTool(tool, parsed.text) }))
    .filter((x) => x.score >= 0 && (!parsed.group || norm(x.tool.group) === parsed.group))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const fa = Math.log2(a.tool.useCount + 1), fb = Math.log2(b.tool.useCount + 1);
      if (fa !== fb) return fb - fa;
      return a.tool.name.localeCompare(b.tool.name);
    })
    .slice(0, limit);
}