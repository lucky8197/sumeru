import { create } from 'zustand';
import type { ToolEntry, ToolType } from '../types';
import { createTool } from '../types';
import { toInitials } from '../lib/pinyin';
import { saveTools } from '../lib/tauriApi';

interface ToolsState {
  tools: ToolEntry[];
  hydrated: boolean;
  hydrate: (tools: ToolEntry[]) => void;
  add: (input: { name: string; type: ToolType; target: string; alias?: string[]; group?: string; args?: string }) => ToolEntry;
  update: (id: string, patch: Partial<ToolEntry>) => void;
  remove: (id: string) => void;
  toggle: (id: string) => void;
  markUsed: (id: string) => void;
}

function persist(tools: ToolEntry[]) { void saveTools(tools); }

export const useToolsStore = create<ToolsState>((set, get) => ({
  tools: [],
  hydrated: false,
  hydrate: (tools) => set({ tools, hydrated: true }),
  add: (input) => {
    const tool = createTool({
      ...input,
      pinyinInitials: input.alias?.join('') || toInitials(input.name),
    });
    const tools = [...get().tools, tool];
    set({ tools });
    persist(tools);
    return tool;
  },
  update: (id, patch) => {
    const tools = get().tools.map((t) => (t.id === id ? { ...t, ...patch } : t));
    set({ tools });
    persist(tools);
  },
  remove: (id) => {
    const tools = get().tools.filter((t) => t.id !== id);
    set({ tools });
    persist(tools);
  },
  toggle: (id) => {
    const tools = get().tools.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t));
    set({ tools });
    persist(tools);
  },
  markUsed: (id) => {
    const tools = get().tools.map((t) => (t.id === id
      ? { ...t, useCount: t.useCount + 1, lastUsed: Date.now() }
      : t));
    set({ tools });
    persist(tools);
  },
}));