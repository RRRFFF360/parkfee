import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from './engine.js';
import { decide } from './sense.js';
import { SPOT } from './detector.js';
const M = 60e3, H = 60 * M, LA = 'America/Los_Angeles', ALL = [0, 1, 2, 3, 4, 5, 6];
const f = (min, m, speed = 0, acc = 15) => ({ t: min * M, lat: SPOT.lat + m / 111195, lng: SPOT.lng, acc, speed });
const a = (min, value, confidence = 2) => ({ t: min * M, value, confidence });
const go = o => decide({ spot: SPOT, ...o, now: o.now * M });
const rules = o => ({ currency: 'USD', timezone: LA, freeMinutes: 0, freeMode: null, crossing: null, outside: null, dailyCap: 40, capBasis: 'rolling_24h', specials: [],
  windows: [{ label: '', days: ALL, from: '00:00', to: '24:00', cap: null, pricing: { type: 'steps', steps: [{ upTo: null, unit: 20, price: 4 }] } }], ...o });

test('开走：系统已标记乘车', () => { const r = go({ activities: [a(1, 'walking'), a(60, 'walking'), a(62, 'vehicle')], fixes: [f(64, 400, 9)], now: 64 }); assert.equal(r.status, 'departed'); assert.equal(r.earliest, 62 * M); assert.equal(r.latest, 64 * M); });
test('开走：乘车标记滞后，靠车速判断', () => assert.equal(go({ activities: [a(1, 'walking'), a(60, 'still')], fixes: [f(64, 400, 9)], now: 64 }).status, 'departed'));
test('开走：低速拥堵，先观察，补上标记后判定', () => {
  const o = { activities: [a(1, 'walking'), a(60, 'still')], fixes: [f(64, 300, 2)] };
  assert.equal(go({ ...o, now: 64 }).status, 'pending');
  assert.equal(go({ ...o, activities: [...o.activities, a(66, 'vehicle')], now: 66 }).status, 'departed');
});
test('步行离开：观察两分钟后结束观察，不判驶离', () => {
  const o = { activities: [a(1, 'walking')], fixes: [f(5, 260, 1.4)] };
  assert.equal(go({ ...o, now: 5 }).status, 'pending'); assert.equal(go({ ...o, now: 8 }).status, 'walking');
});
test('步行离开后打车、坐公交，不判驶离', () => assert.equal(go({ activities: [a(1, 'walking'), a(9, 'vehicle')], fixes: [f(5, 260, 1.4), f(12, 3000, 14)], now: 30 }).status, 'walking'));
test('刚走出去两分钟就上车，仍不判驶离', () => assert.equal(go({ activities: [a(1, 'walking'), a(7, 'vehicle')], fixes: [f(5, 260, 1.4), f(8, 900, 12)], now: 8 }).status !== 'departed', true));
test('步行离开、返回、再开走', () => assert.equal(go({ activities: [a(1, 'walking'), a(50, 'walking'), a(56, 'vehicle')], fixes: [f(5, 260, 1.4), f(54, 0), f(58, 500, 10)], now: 58 }).status, 'departed'));
test('打车回到停车场后再开走', () => { const x = go({ activities: [a(1, 'walking'), a(9, 'vehicle'), a(40, 'vehicle'), a(50, 'walking'), a(53, 'vehicle')], fixes: [f(5, 260, 1.4), f(12, 3000, 14), f(50, 0), f(55, 600, 11)], now: 55 }); assert.equal(x.status, 'departed'); assert.equal(x.earliest, 53 * M); });
test('GPS 漂移（误差大）不触发', () => assert.equal(go({ activities: [a(1, 'still')], fixes: [f(20, 180, 0, 60), f(25, 900, 0, 800)], now: 25 }).status, 'parked'));
test('低可信度的乘车标记不采用', () => assert.equal(go({ activities: [a(1, 'walking'), a(4, 'vehicle', 0)], fixes: [f(5, 260, 1.4)], now: 20 }).status, 'walking'));
test('没有运动权限：只凭车速仍可判断', () => { assert.equal(go({ fixes: [f(64, 400, 9)], now: 64 }).status, 'departed'); assert.equal(go({ fixes: [f(64, 300, 1.3)], now: 80 }).status, 'walking'); });
test('绑定了车载蓝牙：未连上就询问，连上则判定', () => {
  const o = { activities: [a(60, 'vehicle')], fixes: [f(63, 500, 10)], usesCarLink: true, now: 63 };
  assert.equal(go({ ...o, car: false }).status, 'ask'); assert.equal(go({ ...o, car: true }).status, 'departed'); assert.equal(go({ ...o, car: true }).confidence, 'high');
});
test('用户撤销后：人在场外坐车不会再次触发，回场后开走才触发', () => {
  assert.equal(go({ startOutside: true, activities: [a(1, 'vehicle')], fixes: [f(2, 3000, 14), f(20, 9000, 14)], now: 40 }).status, 'walking');
  assert.equal(go({ startOutside: true, activities: [a(1, 'vehicle'), a(60, 'walking'), a(66, 'vehicle')], fixes: [f(2, 3000, 14), f(62, 0), f(68, 700, 12)], now: 68 }).status, 'departed');
});
test('联邦节假日：2027 年与法院公布的日历一致', () => {
  const h = E.usHolidays(2027);
  for (const d of ['01-01', '01-18', '02-15', '05-31', '06-18', '06-19', '07-04', '07-05', '09-06', '10-11', '11-11', '11-25', '12-24', '12-25', '12-31']) assert.ok(h.has('2027-' + d), d);
  assert.equal(h.size, 15); assert.ok(E.usHolidays(2026).has('2026-07-03'));
});
test('节假日：平日不提问，圣诞节才提问', () => {
  const r = rules({ dailyCap: null, capBasis: null, windows: [...rules().windows, { ...rules().windows[0], days: ['H'], pricing: { type: 'flat', price: 25, per: 'window' } }] });
  const at = s => { const t = Date.parse(s); return E.estimate(r, t, t + 10 * M, { holidays: E.holidayDefaults(t, t + 10 * M, LA) }); };
  assert.equal(at('2026-12-23T10:00:00-08:00').holidayMatters, false); assert.equal(at('2026-12-25T10:00:00-08:00').holidayMatters, true);
});
test('离场时刻为区间：跨过涨价点时给范围', () => {
  const t = Date.parse('2026-12-23T10:00:00-08:00');
  const x = E.settle(rules(), t, t + 39 * M, t + 42 * M); assert.deepEqual([x.min, x.max, x.exact], [800, 1200, false]);
  assert.equal(E.settle(rules(), t, t + 41 * M, t + 44 * M).exact, true);
});
test('提醒：每 20 分钟涨价只提醒首次；早鸟失效的大跳价会提醒', () => {
  const t = Date.parse('2026-12-23T10:00:00-08:00');
  assert.equal(E.planAlerts(E.staircase(rules({ dailyCap: null, capBasis: null }), t, t + 5 * H), t).length, 1);
  const eb = rules({ specials: [{ label: 'EB', days: ALL, entryFrom: '06:00', entryTo: '09:00', exitBy: '18:00', exitNextDay: false, price: 15 }] }), s = Date.parse('2026-12-23T08:30:00-08:00');
  const p = E.planAlerts(E.staircase(eb, s, s + 20 * H), s); assert.equal(p[0].at, Date.parse('2026-12-23T18:00:00-08:00')); assert.equal(p[0].fireAt, p[0].at - 10 * M); assert.equal(p[0].max, 4000);
});
test('原生时区偏移与 Intl 结果一致（含夏令时切换）', () => {
  const r = rules({ dailyCap: null, capBasis: null, crossing: 'split', windows: [{ ...rules().windows[0], from: '08:00', to: '20:00' }, { ...rules().windows[0], from: '20:00', to: '08:00', pricing: { type: 'flat', price: 10, per: 'window' } }] });
  const ts = ['2026-03-07T21:00:00-08:00', '2026-10-31T21:00:00-07:00', '2026-12-23T10:00:00-08:00'].map(Date.parse);
  const run = () => ts.flatMap(t => [1, 6, 11, 14, 30].map(h => E.estimate(r, t, t + h * H).min)); const base = run();
  const off = (ms, tz) => { try { const s = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).format(ms), m = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(s); return m[1] ? (m[1] === '-' ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60) : 0; } catch { return null; } };
  E.setOffsetProvider(off);
  try { assert.deepEqual(run(), base); assert.equal(E.validate(r).length, 0); assert.ok(E.validate({ ...r, timezone: 'Mars/X' }).length); } finally { E.setOffsetProvider(null); }
});
