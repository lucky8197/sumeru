import { describe, expect, it } from 'vitest';
import { classifyClipKind, clipTitle, searchClipItems } from '../src/lib/clipboardModel';

describe('clipboard model classification', () => {
  it('separates images from text and links', () => {
    const items = [
      { id: '1', kind: 'text' as const, text: 'hello world' },
      { id: '2', kind: 'text' as const, text: 'https://example.com/a', link: true },
      { id: '3', kind: 'image' as const, width: 10, height: 10 },
    ];
    expect(items.filter((i) => classifyClipKind(i, 'all')).length).toBe(3);
    expect(items.filter((i) => classifyClipKind(i, 'text')).map((i) => i.id)).toEqual(['1', '2']);
    expect(items.filter((i) => classifyClipKind(i, 'image')).map((i) => i.id)).toEqual(['3']);
    expect(items.filter((i) => classifyClipKind(i, 'link')).map((i) => i.id)).toEqual(['2']);
  });
  it('searchClipItems: 关键词过滤文本/链接、忽略大小写、多词 AND、图片按尺寸', () => {
    const items = [
      { id: '1', kind: 'text' as const, text: 'Hello World 报告' },
      { id: '2', kind: 'text' as const, text: 'hello 你好', link: false },
      { id: '3', kind: 'image' as const, width: 680, height: 520 },
      { id: '4', kind: 'text' as const, text: '邮件草稿：季度汇报', link: false },
    ];
    expect(searchClipItems(items, 'hello').map((i) => i.id)).toEqual(['1', '2']);
    expect(searchClipItems(items, 'HELLO world').map((i) => i.id)).toEqual(['1']);
    expect(searchClipItems(items, '汇报').map((i) => i.id)).toEqual(['4']);
    expect(searchClipItems(items, '680').map((i) => i.id)).toEqual(['3']);
    expect(searchClipItems(items, '   ').length).toBe(4);
  });
  it('clipTitle: 取首行并截断到指定长度', () => {
    expect(clipTitle('  第一行标题 \n第二行')).toBe('第一行标题');
    expect(clipTitle('a'.repeat(30), 10)).toBe('aaaaaaaaaa…');
    expect(clipTitle('')).toBe('文本片段');
  });
});
