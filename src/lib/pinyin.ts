// 轻量拼音首字母转换：内置常用字表，纯函数实现。
const CHAR_INITIAL: Record<string, string> = {
  '微':'w','信':'x','我':'w','的':'d','文':'w','件':'j','打':'d','开':'k',
  '设':'s','置':'z','工':'g','具':'j','管':'g','理':'l','应':'y','用':'y',
  '搜':'s','索':'s','查':'c','找':'z','笔':'b','记':'j','待':'d','办':'b',
  '备':'b','忘':'w','日':'r','历':'l','天':'t','气':'q','时':'s','钟':'z',
  '计':'j','算':'s','器':'q','本':'b','转':'z','换':'h','格':'g',
  '式':'s','化':'h','清':'q','单':'d','贴':'t','级':'j','别':'b',
  '旅':'l','行':'x','照':'z','片':'p','相':'x','册':'c','音':'y','乐':'l',
  '播':'b','放':'f','系':'x','统':'t','快':'k','捷':'j','键':'j','面':'m',
  '板':'b','中':'z','英':'y','拼':'p',
};

type Provider = (text: string) => string;
let provider: Provider = (text) => {
  let out = '';
  for (const ch of text) {
    const c = CHAR_INITIAL[ch];
    out += c ?? (/[a-z0-9]/i.test(ch) ? ch.toLowerCase() : '');
  }
  return out;
};

export function setPinyinProvider(next: Provider): void {
  provider = next;
}

export function toInitials(text: string): string {
  return provider(text);
}
