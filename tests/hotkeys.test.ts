import { describe, expect, it } from 'vitest';
import { conflictMessage, detectHotkeyConflict, normalizeHotkey } from '../src/lib/hotkeys';
describe('normalizeHotkey', () => {
  it('修饰键排序+主键大写', () => {
    expect(normalizeHotkey(['Shift','Control','a'])).toBe('Ctrl+Shift+A');
  });
  it('Win 映射 + 功能键', () => {
    expect(normalizeHotkey(['Meta','F12'])).toBe('Win+F12');
  });
  it('Esc 简写', () => {
    expect(normalizeHotkey(['Escape'])).toBe('Esc');
  });
  it('无主键返回空', () => {
    expect(normalizeHotkey(['Control','Shift'])).toBe('');
  });
  it('特殊按键：斜杠/引号/方向键/功能键转写', () => {
    expect(normalizeHotkey(['Alt','/'])).toBe('Alt+/');
    expect(normalizeHotkey(['Control','Shift','Quote'])).toBe('Ctrl+Shift+\'');
    expect(normalizeHotkey(['Alt','ArrowUp'])).toBe('Alt+Up');
    expect(normalizeHotkey(['Control','Alt','PrintScreen'])).toBe('Ctrl+Alt+PrintScreen');
  });
});
describe('conflict', () => {
  const tools=[{id:'1',name:'微信',hotkey:'Ctrl+Alt+W'},{id:'2',name:'浏览器'}];
  it('重复检测', () => {
    const c=detectHotkeyConflict('Ctrl+Alt+W', tools);
    expect(c.kind).toBe('duplicate');
    expect(conflictMessage(c)).toContain('微信');
  });
  it('排除自身', () => {
    expect(detectHotkeyConflict('Ctrl+Alt+W', tools, '1').kind).toBe('none');
  });
  it('面板热键冲突', () => {
    expect(detectHotkeyConflict('Alt+Space', tools).kind).toBe('panel');
    expect(detectHotkeyConflict('Ctrl+Alt+Space', tools).kind).toBe('panel');
    expect(detectHotkeyConflict('Ctrl+Alt+Q', tools).kind).toBe('panel');
  });
  it('系统热键冲突', () => {
    expect(detectHotkeyConflict('Win+R', tools).kind).toBe('system');
  });
  it('无冲突', () => {
    expect(detectHotkeyConflict('Ctrl+Alt+K', tools).kind).toBe('none');
  });
});