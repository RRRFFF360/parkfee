// Browser preview used only for checking screens. No sensing, alerts or lock screen here.
import { estimate, holidayDefaults, settle } from '../core/engine';
import { patchSession } from './store';
import type { Fee, Place, Pos, Session } from './types';
const hol = (s: Session, u: number) => holidayDefaults(s.entry, u, s.rules.timezone, s.holidays);
export const feeAt = (s: Session, now: number) => estimate(s.rules, s.entry, Math.max(now, s.entry + 1), { holidays: hol(s, now + 18e7) }) as Fee;
export const feeFinal = (s: Session) => settle(s.rules, s.entry, s.exitFrom ?? s.exit!, s.exit!, { holidays: hol(s, s.exit!) }) as Fee;
export const holidaysOf = hol;
export type AutoStatus = 'on' | 'off' | 'denied' | 'nospot';
export const autoStatus = async (): Promise<AutoStatus> => 'off', enableAuto = async (): Promise<AutoStatus> => 'on', setupNotifications = async () => {}, begin = async (s: Session) => { if ((globalThis as { __place?: Place }).__place) patchSession(s.id, { spot: { lat: 34.05, lng: -118.25 } }); }, changed = async () => {}, wake = async () => {};
export const finish = async (id: string, exit: number, exitFrom: number | null, auto: boolean) => patchSession(id, { exit, exitFrom, auto, ask: null });
export const resume = async (id: string) => patchSession(id, { exit: null, exitFrom: null, auto: false, ask: null });
export const placeAt = async (_: Pos): Promise<Place | null> => (globalThis as { __place?: Place }).__place ?? null, whereAmI = async (): Promise<Pos | null> => null, onResponse = (_: () => void) => () => {}, carRoute = () => null as { id: string; name: string; carPlay: boolean } | null;
