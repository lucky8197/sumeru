export type TextOp = 'upper' | 'lower' | 'title' | 'trim' | 'json' | 'timestamp' | 'full2half' | 'half2full' | 'camel' | 'snake' | 'kebab';

// 全角/半角转换只覆盖 ASCII 与常见标点，不依赖第三方库。
const FULL_START = 0xFF01, FULL_END = 0xFF5E;

export function fullToHalf(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out += c >= FULL_START && c <= FULL_END ? String.fromCodePoint(c - 0xFEE0) : ch === '\u3000' ? ' ' : ch;
  }
  return out;
}

export function halfToFull(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out += c >= 0x21 && c <= 0x7E ? String.fromCodePoint(c + 0xFEE0) : ch === ' ' ? '\u3000' : ch;
  }
  return out;
}

// 纯函数转换，同一输入始终得到同一输出。
function words(s: string): string[] {
  return s.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^\w\u4e00-\u9fa5]+/).filter(Boolean);
}

export function transformText(op: TextOp, input: string): string {
  switch (op) {
    case 'upper': return input.toUpperCase();
    case 'lower': return input.toLowerCase();
    case 'title': return input.replace(/\b\w/g, (c) => c.toUpperCase());
    case 'trim': return input.trim().replace(/[ \t]+/g, ' ');
    case 'json': {
      try { return JSON.stringify(JSON.parse(input), null, 2); }
      catch { return input; }  // 非法 JSON 原样返回
    }
    case 'timestamp': {
      const n = Number(input);
      if (!Number.isFinite(n) || !input.trim()) return input;
      const ms = n < 1e11 ? n * 1000 : n;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? input : d.toISOString();
    }
    case 'full2half': return fullToHalf(input);
    case 'half2full': return halfToFull(input);
    case 'camel': { const w = words(input); return w.map((x, i) => i ? x.charAt(0).toUpperCase() + x.slice(1).toLowerCase() : x.toLowerCase()).join(''); }
    case 'snake': return words(input).map((x) => x.toLowerCase()).join('_');
    case 'kebab': return words(input).map((x) => x.toLowerCase()).join('-');
  }
}

export const TEXT_OPS: { op: TextOp; label: string }[] = [
  { op: 'upper', label: '转大写' }, { op: 'lower', label: '转小写' },
  { op: 'title', label: '首字母大写' }, { op: 'trim', label: '压缩空格' },
  { op: 'json', label: 'JSON 美化' }, { op: 'timestamp', label: '时间戳转时间' },
  { op: 'full2half', label: '全角转半角' }, { op: 'half2full', label: '半角转全角' },
  { op: 'camel', label: '驼峰命名' }, { op: 'snake', label: '下划线命名' }, { op: 'kebab', label: '短横线命名' },
];