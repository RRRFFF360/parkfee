import { File, Paths } from 'expo-file-system';
import type { Session, State } from './types';

const empty = (): State => ({ lots: [], sessions: [], car: null });
const file = () => new File(Paths.document, 'parking.json');
const backup = () => new File(Paths.document, 'parking.backup.json');
const read = (f: File): State | null => { try { return f.exists ? { ...empty(), ...JSON.parse(f.textSync()) } : null; } catch { return null; } };

let state: State | null = null;
const subs = new Set<() => void>();
export const get = (): State => (state ??= read(file()) ?? read(backup()) ?? empty());
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function set(next: Partial<State>) {
  const prev = state ? JSON.stringify(state) : null;
  state = { ...get(), ...next };
  // Keep the previous good copy, so an interrupted write never loses an active session.
  if (prev) backup().write(prev);
  file().write(JSON.stringify(state));
  subs.forEach(f => f());
}
export const active = (): Session | undefined => get().sessions.find(s => s.exit == null);
export const patchSession = (id: string, p: Partial<Session>) => set({ sessions: get().sessions.map(s => (s.id === id ? { ...s, ...p } : s)) });
