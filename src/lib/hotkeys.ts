// 快捷键规范化与冲突检测。格式：修饰键+主键，如 Ctrl+Shift+A、Alt+Space。
const MODS: Record<string,string> = { Control: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Meta: 'Win' };

export function normalizeHotkey(keys: string[]): string {
  const mods = new Set<string>();
  let main = '';
  for (const k of keys) {
    if (MODS[k]) mods.add(MODS[k]);
    else if (/^[A-Za-z0-9]$/.test(k)) main = k.toUpperCase();
    else if (/^F\d{1,2}$/.test(k)) main = k.toUpperCase();
    else if (['Space','Enter','Tab','Escape'].includes(k)) main = k === 'Escape' ? 'Esc' : k;
    else if (k.length === 1 && /[^a-z0-9]/i.test(k)) main = k.toUpperCase();
    else if (/^(Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Backspace|Delete|Insert|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PrintScreen|Pause|CapsLock|ContextMenu|Numpad[0-9])$/.test(k)) {
      main = ({ Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PrintScreen: 'PrintScreen', Pause: 'Pause', CapsLock: 'CapsLock', ContextMenu: 'Apps', NumpadAdd: 'Numpad+', NumpadSubtract: 'Numpad-', NumpadMultiply: 'Numpad*', NumpadDivide: 'Numpad/', NumpadDecimal: 'Numpad.' } as Record<string,string>)[k] ?? k;
    }
    else main = k;
  }
  if (!main) return '';
  const order = ['Ctrl','Alt','Shift','Win'].filter((m) => mods.has(m));
  return [...order, main].join('+');
}

// 面板候选唤起键，需与 Rust 侧 PANEL_KEYS 保持一致。
const PANEL_HOTKEYS = ['Ctrl+Alt+Space', 'Ctrl+Shift+Space', 'Alt+Q', 'Alt+Space', 'Ctrl+Alt+Q', 'Esc'];

// 热键体检使用的预设候选清单。
export const PROBE_PRESETS: string[] = [
  'Ctrl+Alt+Space', 'Ctrl+Shift+Space', 'Ctrl+Alt+W', 'Ctrl+Alt+Q',
  'Alt+Q', 'Alt+Space', 'Alt+Shift+Space', 'Alt+Shift+S', 'Alt+Shift+A',
  'Alt+X', 'Alt+Z', 'Alt+W', 'Alt+A', 'Alt+D', 'Alt+F1', 'Alt+F2', 'Alt+F3',
  'Alt+F4', 'Alt+Tab', 'Ctrl+Space', 'Ctrl+Q', 'Ctrl+Shift+Q',
  'Win+Space', 'Win+Q', 'Win+R', 'Win+E', 'Win+D', 'Win+Shift+S', 'Escape',
];
// 常见系统保留热键，覆盖易冲突的高频组合。
const SYSTEM_HOTKEYS = [
  'Win+R', 'Win+L', 'Win+D', 'Win+E', 'Win+I', 'Ctrl+Alt+Del',
  'Alt+F4', 'Alt+Tab', 'Ctrl+Shift+Esc', 'Win+Tab',
];

type ConflictKind = 'duplicate' | 'panel' | 'system' | 'none';
export interface Conflict { kind: ConflictKind; with?: string }

export function detectHotkeyConflict(
  candidate: string,
  tools: { id: string; name: string; hotkey?: string }[],
  excludeId?: string,
): Conflict {
  const dup = tools.find((t) => t.id !== excludeId && t.hotkey === candidate);
  if (dup) return { kind: 'duplicate', with: dup.name };
  if (PANEL_HOTKEYS.includes(candidate)) return { kind: 'panel', with: candidate };
  if (SYSTEM_HOTKEYS.includes(candidate)) return { kind: 'system', with: candidate };
  return { kind: 'none' };
}

export function conflictMessage(c: Conflict): string {
  switch (c.kind) {
    case 'duplicate': return `已被工具「${c.with}」占用`;
    case 'panel': return `与面板热键 ${c.with} 冲突`;
    case 'system': return `与系统热键 ${c.with} 冲突`;
    default: return '';
  }
}
