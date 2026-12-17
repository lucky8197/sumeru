import { describe, expect, it } from 'vitest';
import { createTool } from '../src/types';
import { FIELD_WEIGHTS, parseQuery, rankTools, scoreTool } from '../src/lib/matcher';
import { setPinyinProvider, toInitials } from '../src/lib/pinyin';

const wechat = createTool({
  name: '微信', type: 'app', target: 'C:\\Program Files\\WeChat.exe',
  alias: ['wx', 'wechat'], pinyinInitials: 'wx', pinyin: 'weixin', group: '生活',
  useCount: 10,
});
const code = createTool({
  name: 'VS Code', type: 'app', target: 'code.exe', alias: ['vscode'], useCount: 3,
});
const disabled = createTool({
  name: '停用项', type: 'app', target: 'x.exe', enabled: false,
});
const tools = [wechat, code, disabled];

describe('scoreTool', () => {
  it('名称前缀得分最高', () => {
    expect(scoreTool(code, 'vs')).toBe(FIELD_WEIGHTS.namePrefix);
  });
  it('别名命中', () => {
    expect(scoreTool(wechat, 'wx')).toBe(FIELD_WEIGHTS.alias);
  });
  it('拼音首字母命中', () => {
    expect(scoreTool(wechat, 'wx')).toBeGreaterThanOrEqual(FIELD_WEIGHTS.pinyinInitials);
  });
  it('停用工具不参与', () => {
    expect(scoreTool(disabled, '停用')).toBe(-1);
  });
  it('空查询返回 0', () => {
    expect(scoreTool(wechat, '')).toBe(0);
  });
});

describe('rankTools', () => {
  it('按分数与频率排序', () => {
    const ranked = rankTools(tools, '微信');
    expect(ranked[0].tool.name).toBe('微信');
    expect(ranked.some((x) => x.tool.name === '停用项')).toBe(false);
  });
  it('空查询时按使用频率排序', () => {
    const ranked = rankTools(tools, '');
    expect(ranked[0].tool.useCount).toBeGreaterThanOrEqual(ranked[1].tool.useCount);
  });
  it('限制返回数量', () => {
    expect(rankTools(tools, '', 1)).toHaveLength(1);
  });
});

describe('pinyin provider', () => {
  it('默认首字母映射', () => {
    expect(toInitials('微信')).toBe('wx');
  });
  it('可替换 provider 后再恢复', () => {
    setPinyinProvider(() => 'custom');
    expect(toInitials('任意')).toBe('custom');
    setPinyinProvider((text) => [...text].map((ch) => ({'微':'w','信':'x'} as Record<string,string>)[ch] ?? '').join(''));
    expect(toInitials('微信')).toBe('wx');
  });
});
describe('group prefix', () => {
  const work = createTool({ name: '报表', type: 'file', target: 'r.xlsx', group: '工作', useCount: 2 });
  const play = createTool({ name: '游戏', type: 'app', target: 'g.exe', group: '生活', useCount: 9 });
  it('解析前缀', () => {
    expect(parseQuery('w 报表')).toEqual({ group: '工作', text: '报表' });
    expect(parseQuery('微信')).toEqual({ text: '微信' });
  });
  it('按分组过滤', () => {
    const ranked = rankTools([work, play], 'w 报表');
    expect(ranked).toHaveLength(1);
    expect(ranked[0].tool.name).toBe('报表');
  });
  it('前缀+空查询列出该组', () => {
    expect(rankTools([work, play], 'w ')).toHaveLength(1);
  });
});
