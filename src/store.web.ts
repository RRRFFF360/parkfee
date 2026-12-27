import type { Session, State } from './types';
const empty = (): State => ({ lots: [], sessions: [], car: null });
let state: State | null = null;
const subs = new Set<() => void>();
export const get = (): State => (state ??= { ...empty(), ...JSON.parse(localStorage.getItem('parkfee') || '{}') });
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function set(next: Partial<State>) { state = { ...get(), ...next }; localStorage.setItem('parkfee', JSON.stringify(state)); subs.forEach(f => f()); }
export const active = (): Session | undefined => get().sessions.find(s => s.exit == null);
export const patchSession = (id: string, p: Partial<Session>) => set({ sessions: get().sessions.map(s => (s.id === id ? { ...s, ...p } : s)) });
