import { describe, expect, it } from 'vitest';
import { fullToHalf, halfToFull, transformText } from '../src/lib/textTools';

describe('text transforms', () => {
  it('大小写与标题', () => {
    expect(transformText('upper', 'hello')).toBe('HELLO');
    expect(transformText('title', 'hello world')).toBe('Hello World');
  });
  it('命名格式转换', () => {
    expect(transformText('camel', 'hello world')).toBe('helloWorld');
    expect(transformText('snake', 'Hello World')).toBe('hello_world');
    expect(transformText('kebab', 'helloWorld')).toBe('hello-world');
  });
  it('压缩空格', () => {
    expect(transformText('trim', '  a   b  ')).toBe('a b');
  });
  it('JSON 美化与非法回退', () => {
    expect(transformText('json', '{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(transformText('json', 'not json')).toBe('not json');
  });
  it('时间戳', () => {
    expect(transformText('timestamp', '0')).toBe('1970-01-01T00:00:00.000Z');
    expect(transformText('timestamp', 'abc')).toBe('abc');
  });
  it('全半角互转', () => {
    expect(fullToHalf('ＡＢＣＱ')).toBe('ABCQ');
    expect(halfToFull('AB')).toBe('ＡＢ');
    expect(fullToHalf('　')).toBe(' ');
  });
});
