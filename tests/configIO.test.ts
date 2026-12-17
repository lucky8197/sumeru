import { describe, expect, it } from 'vitest';
import { parseImport } from '../src/lib/configIO';
describe('config import', () => {
  it('正常导入', () => {
    const r = parseImport(JSON.stringify([{ name: '微信', type: 'app', target: 'wx.exe' }]));
    expect(r).toHaveLength(1);
    expect(r![0].name).toBe('微信');
    expect(r![0].enabled).toBe(true);
  });
  it('过滤非法项', () => {
    const r = parseImport(JSON.stringify([{ name: 'x' }, null, 3]));
    expect(r).toHaveLength(0);
  });
  it('非数组返回 null', () => {
    expect(parseImport('{}')).toBeNull();
    expect(parseImport('bad json')).toBeNull();
  });
});
