// 剪贴板条目的筛选、搜索与格式化纯函数。
type ClipKind = 'text' | 'image';
export type ClipFilterKind = 'all' | 'text' | 'image' | 'link';

interface ClipLike {
  kind: ClipKind;
  link?: boolean;
}

export function classifyClipKind(item: ClipLike, filter: ClipFilterKind): boolean {
  if (filter === 'all') return true;
  if (filter === 'image') return item.kind === 'image';
  if (filter === 'text') return item.kind === 'text';
  return item.kind === 'text' && item.link === true;
}

export function countByFilter(items: ClipLike[]): Record<ClipFilterKind, number> {
  return {
    all: items.length,
    text: items.filter((i) => i.kind === 'text').length,
    image: items.filter((i) => i.kind === 'image').length,
    link: items.filter((i) => i.kind === 'text' && i.link === true).length,
  };
}
interface ClipSearchable extends ClipLike {
  id?: string;
  text?: string;
  width?: number;
  height?: number;
}

/** 在已筛选的记录中搜索，不区分大小写，空格分隔多关键词（AND）；图片按尺寸文字匹配。 */
export function searchClipItems<T extends ClipSearchable>(items: T[], query: string): T[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return items;
  return items.filter((it) => {
    if (it.kind === 'image') {
      const dims = (it.width && it.height ? it.width + 'x' + it.height + ' ' + it.width + '×' + it.height : '') + ' 图片 image';
      const hay = dims.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    }
    const hay = (it.text ?? '').toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}

/** 取首行作为标题，压缩空白并截断到 24 个字符。 */
export function clipTitle(text: string, max = 24): string {
  const first = (text ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
  const clean = first.replace(/\s+/g, ' ');
  if (!clean) return '文本片段';
  return clean.length > max ? clean.slice(0, max) + '…' : clean;
}

