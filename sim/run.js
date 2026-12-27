import { M } from './mocks.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as bg from '../src/background.ts';
import { active, get, set } from '../src/store.ts';
const MIN = 6e4, T0 = Date.UTC(2026, 11, 23, 18), S = { lat: 34.05, lng: -118.25 }, off = m => ({ lat: S.lat + m / 111195, lng: S.lng });
const rules = { currency: 'USD', timezone: 'America/Los_Angeles', freeMinutes: 0, freeMode: null, crossing: null, outside: null, dailyCap: 40, capBasis: 'rolling_24h', specials: [], windows: [{ label: '', days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '24:00', cap: null, pricing: { type: 'steps', steps: [{ upTo: null, unit: 60, price: 5 }] } }] };
const at = (m, p) => { M.now = T0 + m * MIN; if (p !== undefined) M.pos = p; }, act = (m, value) => M.acts.push({ t: T0 + m * MIN, value, confidence: 2 });
const fence = async type => { if (M.fence) await M.tasks['parkfee-geofence']({ data: { eventType: type, region: M.fence }, error: null }); };
const track = async () => { if (M.watch) await M.tasks['parkfee-watch']({ data: { locations: [{ timestamp: M.now, coords: { latitude: M.pos.lat, longitude: M.pos.lng, accuracy: M.pos.acc ?? 15, speed: M.pos.speed ?? 0 } }] }, error: null }); };
const start = async (o = {}) => { Object.assign(M, { acts: [], notes: [], sched: [], fence: null, watch: false, card: null, route: null, perms: true, ...o }); at(0, off(0)); if (o.pos === null) M.pos = null;
  const s = { id: 's' + Math.random(), lotId: 'L', lotName: 'Garage', rules, entry: T0, exit: null, exitFrom: null, auto: false, paid: null, holidays: {}, ackOutside: false, spot: null, fixes: [], since: T0, startOutside: false, ask: null };
  set({ sessions: [s], lots: [], car: o.car ?? null }); await bg.begin(s); return s.id; };
const S1 = () => get().sessions[0];

test('walk away, come back, drive off', async () => {
  await start(); assert.ok(M.fence && M.card); assert.equal(M.card.fee, '$5'); assert.ok(M.sched.length >= 5);
  act(1, 'walking'); at(5, { ...off(260), speed: 1.4 }); await fence(2); assert.ok(active()); assert.ok(M.watch, 'watches briefly');
  at(8, { ...off(400), speed: 1.3 }); await track(); assert.equal(M.watch, false, 'stops GPS after deciding it was a walk'); assert.ok(active());
  act(10, 'still'); act(95, 'walking'); at(100, off(20)); await fence(1); assert.equal(M.card.fee, '$10');
  act(103, 'vehicle'); at(105, { ...off(500), speed: 10 }); await fence(2);
  assert.equal(active(), undefined); assert.equal(S1().auto, true); assert.equal(S1().exitFrom, T0 + 103 * MIN); assert.equal(S1().exit, T0 + 105 * MIN);
  assert.equal(M.fence, null); assert.equal(M.watch, false); assert.equal(M.card, null); assert.equal(M.sched.length, 0); assert.match(M.notes.at(-1).content.title, /\$10/);
});
test('leave on foot, then taxi: keeps running', async () => {
  await start(); act(1, 'walking'); at(5, { ...off(260), speed: 1.4 }); await fence(2); act(9, 'vehicle'); at(12, { ...off(3000), speed: 14 }); await track(); at(30, off(9000)); await track(); assert.ok(active()); assert.equal(M.watch, false); assert.equal(M.notes.length, 0);
});
test('underground: no fix at exit, first fix comes later', async () => {
  await start(); act(1, 'walking'); act(60, 'vehicle'); at(62, null); await fence(2); assert.ok(M.watch); assert.ok(active()); at(64, { ...off(900), speed: 12 }); await track(); assert.equal(active(), undefined);
});
test('slow traffic: motion label arrives late', async () => {
  await start(); act(1, 'walking'); act(60, 'still'); at(64, { ...off(300), speed: 2 }); await fence(2); assert.ok(active()); act(65, 'vehicle'); at(66, { ...off(380), speed: 2 }); await track(); assert.equal(active(), undefined);
});
test('wrong stop: resume, ride home, come back, drive off', async () => {
  const id = await start(); act(20, 'vehicle'); at(23, { ...off(600), speed: 11 }); await fence(2); assert.equal(active(), undefined);
  await bg.resume(id); assert.ok(active()); assert.ok(M.fence && M.card); assert.ok(active().startOutside);
  at(24, { ...off(1500), speed: 12 }); act(24, 'vehicle'); await fence(2); at(40, off(9000)); await track(); assert.ok(active(), 'does not stop again on the same ride');
  act(200, 'walking'); at(202, off(10)); await fence(1); act(206, 'vehicle'); at(208, { ...off(700), speed: 12 }); await fence(2); assert.equal(active(), undefined); assert.equal(S1().entry, T0);
});
test('linked car: friend drives → ask; own car → stop', async () => {
  const car = { id: 'bt1', name: 'My car' };
  await start({ car }); act(20, 'vehicle'); at(23, { ...off(600), speed: 11 }); await fence(2); assert.ok(active().ask); assert.equal(M.watch, false); assert.equal(M.notes.at(-1).content.categoryIdentifier, 'ask');
  const from = active().ask.from; bg.onResponse(() => {}); at(30); M.respond({ actionIdentifier: 'left', notification: { request: { content: { data: { id: S1().id } } } } }); await new Promise(r => setTimeout(r, 20)); assert.equal(S1().exitFrom, from); assert.equal(S1().exit, T0 + 23 * MIN);
  await start({ car, route: { id: 'bt1', name: 'My car', carPlay: false } }); act(20, 'vehicle'); at(23, { ...off(600), speed: 11 }); await fence(2); assert.equal(active(), undefined);
});
test('no permission: timer still works, nothing senses', async () => { await start({ perms: false }); assert.equal(M.fence, null); assert.equal(await bg.autoStatus(), 'denied'); assert.equal(bg.feeAt(active(), T0 + 61 * MIN).min, 1000); });
test('damaged save file: falls back to the previous copy', async () => { const { build } = await import('./store-again.js'); await start(); set({ car: null }); M.files['parking.json'] = '{"lots":['; assert.equal((await build()).get().sessions.length, 1); });

test('place: nearest Apple Maps garage, else street address', async () => {
  M.geo = [{ streetNumber: '225', street: 'Broadway' }]; M.near = [{ name: 'Far', distance: 140 }, { name: 'NBC Parking', distance: 22 }]; assert.deepEqual(await bg.placeAt(S), { name: 'NBC Parking', address: '225 Broadway' });
  M.near = [{ name: 'Far', distance: 140 }]; assert.deepEqual(await bg.placeAt(S), { name: '', address: '225 Broadway' }); M.near = []; M.geo = []; assert.equal(await bg.placeAt(S), null);
});
test('price unknown: session runs, no alerts, no made-up fee', async () => {
  const id = await start(); const u = { ...rules, dailyCap: null, windows: [{ ...rules.windows[0], pricing: { type: 'steps', steps: [{ upTo: null, unit: 60, price: null, unknown: true }] } }] };
  set({ sessions: [{ ...S1(), rules: u }] }); await bg.changed(); assert.equal(M.sched.length, 0); assert.equal(M.card.fee, '—'); assert.equal(bg.feeAt(active(), T0 + 9 * MIN).atLeast, true); assert.ok(id);
});
