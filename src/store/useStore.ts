import { create } from 'zustand';

export interface LogEntry {
  msg: string;
  tag: 'info' | 'ok' | 'warn' | 'err';
}

interface AppState {
  globalLogs: LogEntry[];
  addLog: (msg: string, tag: LogEntry['tag']) => void;
  clearLogs: () => void;
}

export const useStore = create<AppState>((set) => ({
  globalLogs: [],
  addLog: (msg, tag) => set((state) => ({ globalLogs: [...state.globalLogs, { msg, tag }] })),
  clearLogs: () => set({ globalLogs: [] }),
}));
