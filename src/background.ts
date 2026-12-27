// Everything that runs while the app may be closed: geofence, short watch window, alerts, Live Activity.
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import Sense from '../modules/parking-sense';
import { estimate, holidayDefaults, planAlerts, settle, staircase } from '../core/engine';
import { decide } from '../core/sense';
import ParkingActivity from './ParkingActivity';
import { clock, dur, money, range } from './format';
import { t } from './i18n';
import { active, get, patchSession } from './store';
import type { Place, Fee, Fix, Pos, Session } from './types';

const FENCE = 'parkfee-geofence', WATCH = 'parkfee-watch', RADIUS = 150, H = 36e5;
export const holidaysOf = (s: Session, until: number) => holidayDefaults(s.entry, until, s.rules.timezone, s.holidays);
export const feeAt = (s: Session, now: number): Fee => estimate(s.rules, s.entry, Math.max(now, s.entry + 1), { holidays: holidaysOf(s, now + 50 * H) }) as Fee;
export const feeFinal = (s: Session): Fee => settle(s.rules, s.entry, s.exitFrom ?? s.exit!, s.exit!, { holidays: holidaysOf(s, s.exit!) }) as Fee;

let chain: Promise<unknown> = Promise.resolve();
const serial = <T,>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => {}); return p; };
const quiet = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.warn('[parkfee]', e); } };
const limit = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), ms))]);
const toFix = (l: Location.LocationObject): Fix => ({ t: l.timestamp, lat: l.coords.latitude, lng: l.coords.longitude, acc: l.coords.accuracy ?? 50, speed: l.coords.speed });

// ---------- alerts and lock screen ----------
export async function setupNotifications() {
  Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }) });
  const still = { identifier: 'still', buttonTitle: t('stillParked'), options: { opensAppToForeground: true } };
  await quiet(() => Notifications.setNotificationCategoryAsync('left', [still]));
  await quiet(() => Notifications.setNotificationCategoryAsync('ask', [{ identifier: 'left', buttonTitle: t('yesLeft'), options: { opensAppToForeground: true } }, still]));
  await quiet(() => Notifications.setNotificationCategoryAsync('rise', [{ identifier: 'left', buttonTitle: t('end'), options: { opensAppToForeground: true } }]));
}
const notify = (title: string, body: string, categoryIdentifier: string, id: string) =>
  quiet(() => Notifications.scheduleNotificationAsync({ content: { title, body, categoryIdentifier, data: { id }, sound: true }, trigger: null }));

async function scheduleAlerts(s: Session) {
  await quiet(() => Notifications.cancelAllScheduledNotificationsAsync());
  const now = Date.now(), until = now + 26 * H, cur = s.rules.currency;
  const plan = planAlerts(staircase(s.rules, s.entry, until, { holidays: holidaysOf(s, until) }), now) as { fireAt: number; at: number; min: number; max: number; fromMin: number; fromMax: number }[];
  for (const a of plan) await quiet(() => Notifications.scheduleNotificationAsync({
    content: { title: t('nRise'), body: t('nRiseBody', s.lotName, range({ min: a.fromMin, max: a.fromMax }, cur), range(a, cur), clock(a.at, s.rules.timezone)), categoryIdentifier: 'rise', data: { id: s.id }, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.fireAt) }
  }));
}
const cardProps = (s: Session, now: number) => {
  const e = feeAt(s, now), cur = s.rules.currency, n = e.next;
  return { props: { lot: s.lotName, fee: range(e, cur), since: s.entry, sinceLabel: clock(s.entry, s.rules.timezone), nextAt: n?.at ?? null, nextFee: n ? range(n, cur) : '', nextLabel: n ? `${range(n, cur)} · ${clock(n.at, s.rules.timezone)}` : e.state === 'capped' ? t('capped') : '',
    staleFee: n ? `${money(n.min, cur)}+` : '', staleLabel: n ? t('then', clock(n.at, s.rules.timezone)) : '' }, stale: n ? new Date(n.at) : undefined };
};
export async function refreshCard(allowStart = false) {
  await quiet(async () => {
    const s = active(), list = ParkingActivity.getInstances();
    if (!s) { for (const a of list) await a.end('immediate'); return; }
    const { props, stale } = cardProps(s, Date.now());
    if (list.length) await list[0].update(props, stale); else if (allowStart) ParkingActivity.start(props, 'parkfee://', stale);
  });
}

// ---------- leaving detection ----------
export type AutoStatus = 'on' | 'off' | 'denied' | 'nospot';
export async function autoStatus(): Promise<AutoStatus> {
  const s = active(); if (!s) return 'off';
  const bg = await Location.getBackgroundPermissionsAsync();
  if (!bg.granted) return bg.canAskAgain || bg.status === 'undetermined' ? 'off' : 'denied';
  if (!s.spot) return 'nospot';
  return (await Location.hasStartedGeofencingAsync(FENCE)) ? 'on' : 'off';
}
async function startFence(s: Session) {
  if (!s.spot || !(await Location.getBackgroundPermissionsAsync()).granted) return;
  await Location.startGeofencingAsync(FENCE, [{ identifier: s.id, latitude: s.spot.lat, longitude: s.spot.lng, radius: RADIUS, notifyOnEnter: true, notifyOnExit: true }]);
}
async function stopSensing() {
  await quiet(async () => { if (await Location.hasStartedGeofencingAsync(FENCE)) await Location.stopGeofencingAsync(FENCE); });
  await stopWatch();
}
const stopWatch = () => quiet(async () => { if (await Location.hasStartedLocationUpdatesAsync(WATCH)) await Location.stopLocationUpdatesAsync(WATCH); });
const startWatch = () => quiet(async () => {
  if (!(await Location.hasStartedLocationUpdatesAsync(WATCH))) await Location.startLocationUpdatesAsync(WATCH, { accuracy: Location.Accuracy.High, distanceInterval: 25, activityType: Location.ActivityType.AutomotiveNavigation, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: false });
});
const carNow = (): boolean => { const c = get().car, r = Sense?.carRoute() ?? null; return !!r && (c ? r.id === c.id : r.carPlay); };

export async function whereAmI(): Promise<Pos | null> {
  const p = await Location.getForegroundPermissionsAsync(); if (!p.granted) return null;
  const l = (await limit(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 10000)) ?? (await limit(Location.getLastKnownPositionAsync({ maxAge: 5 * 60e3, requiredAccuracy: 150 }), 2000));
  return l && (l.coords.accuracy ?? 999) <= 150 ? { lat: l.coords.latitude, lng: l.coords.longitude, acc: l.coords.accuracy ?? 50 } : null;
}

// Where am I parked? Apple Maps' name for the nearest garage, plus the street address. Free, no typing.
export async function placeAt(p: Pos): Promise<Place | null> {
  const [near, geo] = await Promise.all([Sense?.nearbyParking ? limit(Sense.nearbyParking(p.lat, p.lng, 150), 6000) : null, limit(Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng }), 6000)]);
  const best = [...(near ?? [])].sort((a, b) => a.distance - b.distance)[0], g = geo?.[0], address = g ? [g.streetNumber, g.street].filter(Boolean).join(' ') || g.name || '' : '';
  const name = best && best.distance <= Math.max(70, p.acc ?? 0) ? best.name : '';
  return name || address ? { name, address } : null;
}

async function evaluate() {
  const s = active(); if (!s?.spot || s.ask) { await stopWatch(); return; }
  const now = Date.now(), activities = (Sense ? await limit(Sense.queryActivities(s.since, now), 5000) : null) ?? [];
  const r = (decide as (o: object) => unknown)({ spot: s.spot, radius: RADIUS, activities, fixes: s.fixes, car: carNow(), usesCarLink: !!get().car, startOutside: s.startOutside, now }) as { status: string; earliest: number; latest: number };
  if (active()?.id !== s.id) return; // ended by hand meanwhile
  if (r.status === 'pending') return startWatch();
  await stopWatch();
  if (r.status === 'departed') {
    await finish(s.id, r.latest, Math.max(s.entry, r.earliest), true);
    const done = get().sessions.find(x => x.id === s.id)!;
    await notify(t('nLeft', range(feeFinal(done), s.rules.currency)), t('nLeftBody', s.lotName, dur(done.exit! - done.entry)), 'left', s.id);
  } else if (r.status === 'ask') {
    patchSession(s.id, { ask: { from: Math.max(s.entry, r.earliest), to: r.latest } });
    await notify(t('nAsk'), t('nAskBody', s.lotName), 'ask', s.id);
  }
}
const addFix = (f: Fix) => { const s = active(); if (s) patchSession(s.id, { fixes: [...s.fixes, f].slice(-80) }); };

TaskManager.defineTask(FENCE, ({ data, error }: TaskManager.TaskManagerTaskBody<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>) => serial(async () => {
  const s = active(); if (error || !s?.spot || data.region.identifier !== s.id) return;
  if (data.eventType === Location.GeofencingEventType.Enter) {
    addFix({ t: Date.now(), lat: s.spot.lat, lng: s.spot.lng, acc: 20, speed: null });
    await stopWatch();
  } else {
    const l = await limit(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 8000);
    if (l) addFix(toFix(l));
    await evaluate();
    // No usable fix yet (for example, just out of an underground garage): keep watching for a while.
    if (!l && active()?.id === s.id) await startWatch();
  }
  await refreshCard();
}));
TaskManager.defineTask(WATCH, ({ data, error }: TaskManager.TaskManagerTaskBody<{ locations: Location.LocationObject[] }>) => serial(async () => {
  if (error || !active()) return stopWatch();
  data.locations.forEach(l => addFix(toFix(l)));
  await evaluate();
}));

// ---------- session control ----------
export async function begin(s: Session) {
  await quiet(async () => { const p = await Notifications.getPermissionsAsync(); if (!p.granted && p.canAskAgain) await Notifications.requestPermissionsAsync(); });
  await scheduleAlerts(s); await refreshCard(true);
  await quiet(async () => {
    if (!(await Location.getForegroundPermissionsAsync()).granted) await Location.requestForegroundPermissionsAsync();
    const pos = await whereAmI(), cur = active(); if (cur?.id !== s.id) return;
    if (pos) patchSession(s.id, { spot: pos }); // otherwise keep the garage's saved location, if any
    await startFence(active()!);
  });
}
export async function changed() { const s = active(); if (s) { await scheduleAlerts(s); await refreshCard(true); } }
export function finish(id: string, exit: number, exitFrom: number | null, auto: boolean) {
  patchSession(id, { exit, exitFrom, auto, ask: null });
  return (async () => { await stopSensing(); await quiet(() => Notifications.cancelAllScheduledNotificationsAsync()); await refreshCard(); })();
}
// The user says the car is still parked. They may be away from it, so wait for them to come back first.
export async function resume(id: string) {
  const s = get().sessions.find(x => x.id === id), other = active(); if (!s || (other && other.id !== id)) return;
  const pos = await whereAmI(), away = s.auto || !!s.ask || !!pos;
  const inside = !!pos && !!s.spot && Math.hypot((pos.lat - s.spot.lat) * 111195, (pos.lng - s.spot.lng) * 111195 * Math.cos(pos.lat * Math.PI / 180)) <= RADIUS;
  patchSession(id, { exit: null, exitFrom: null, auto: false, ask: null, fixes: [], since: Date.now(), startOutside: away && !inside });
  await changed(); await quiet(() => startFence(active()!));
}
export async function enableAuto(): Promise<AutoStatus> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (Sense && Sense.motionStatus() === 'undetermined') await limit(Sense.queryActivities(Date.now() - 60e3, Date.now()), 30000); // shows the motion prompt
  if (!bg.granted) return 'denied';
  const s = active(); if (s) { if (!s.spot) { const pos = await whereAmI(); if (pos) patchSession(s.id, { spot: pos }); } await quiet(() => startFence(active()!)); }
  return autoStatus();
}
export function onResponse(f: () => void) {
  const handle = async (r: Notifications.NotificationResponse) => {
    const id = r.notification.request.content.data?.id as string | undefined, s = get().sessions.find(x => x.id === id); if (!s) return;
    if (r.actionIdentifier === 'left' && s.exit == null) await finish(s.id, s.ask?.to ?? Date.now(), s.ask?.from ?? null, false);
    if (r.actionIdentifier === 'still') await resume(s.id);
    f();
  };
  const last = Notifications.getLastNotificationResponse(); if (last) { handle(last); Notifications.clearLastNotificationResponse(); }
  const sub = Notifications.addNotificationResponseReceivedListener(r => { handle(r); Notifications.clearLastNotificationResponse(); }); return () => sub.remove();
}
export const carRoute = () => Sense?.carRoute() ?? null;
export const wake = () => serial(async () => { if (active()?.fixes.length) await evaluate(); await changed(); });
