import test from 'node:test';
import assert from 'node:assert/strict';
import { estimate, staircase, validate, questions, matchLot, trust } from './engine.js';
import { SCENARIOS, replay } from './detector.js';

const LA = 'America/Los_Angeles', M = 60e3, H = 60 * M;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const T = s => Date.parse(s);
const per = (unit, price, first) => ({ type: 'steps', steps: [...(first ? [first] : []), { upTo: null, unit, price }] });
const win = (from, to, pricing, days = ALL, cap = null) => ({ label: '', from, to, pricing, days, cap });
const R = o => ({ currency: 'CNY', timezone: 'Asia/Shanghai', freeMinutes: 0, freeMode: null, windows: [win('00:00', '24:00', per(60, 5))],
  crossing: 'split', outside: null, dailyCap: null, capBasis: null, specials: [], ...o });
const E = T('2026-12-23T10:00:00+08:00'); // 周三
const fee = (r, e, x, o) => { const z = estimate(r, e, x, o); return z.min === z.max ? z.min / 100 : [z.min / 100, z.max / 100]; };

test('按小时计费：整点不多收，过一秒进下一单位', () => {
  const r = R({});
  assert.equal(fee(r, E, E + 1000), 5);
  assert.equal(fee(r, E, E + H), 5);
  assert.equal(fee(r, E, E + H + 1000), 10);
});
test('免费时长：边界免费；两种算法；未知时给区间', () => {
  const b = { freeMinutes: 30 };
  assert.equal(fee(R({ ...b, freeMode: 'within' }), E, E + 30 * M), 0);
  assert.equal(fee(R({ ...b, freeMode: 'within' }), E, E + 70 * M), 10);
  assert.equal(fee(R({ ...b, freeMode: 'deduct' }), E, E + 70 * M), 5);
  assert.deepEqual(fee(R(b), E, E + 70 * M), [5, 10]);
  assert.equal(estimate(R(b), E, E + 70 * M).exact, false);
});
test('阶梯收费：首小时 10，之后每半小时 4', () => {
  const r = R({ windows: [win('00:00', '24:00', per(30, 4, { upTo: 60, unit: 60, price: 10 }))] });
  assert.equal(fee(r, E, E + 60 * M), 10);
  assert.equal(fee(r, E, E + 61 * M), 14);
  assert.equal(fee(r, E, E + 121 * M), 22);
});
test('每日封顶：24 小时制与自然日制', () => {
  const s = T('2026-12-23T20:00:00+08:00'), x = s + 10 * H; // 20:00 → 次日 06:00
  assert.equal(fee(R({ dailyCap: 15, capBasis: 'rolling_24h' }), s, x), 15);
  assert.equal(fee(R({ dailyCap: 15, capBasis: 'calendar_day' }), s, x), 30);
  assert.deepEqual(fee(R({ dailyCap: 15 }), s, x), [15, 30]);
  assert.equal(fee(R({ dailyCap: 15, capBasis: 'rolling_24h' }), s, s + 25 * H), 20);
});
test('封顶后，下一次涨价是新周期开始', () => {
  const n = estimate(R({ dailyCap: 15, capBasis: 'rolling_24h' }), E, E + 5 * H).next;
  assert.equal(n.at, E + 24 * H); assert.equal(n.min, 2000);
});
test('下一次涨价：普通、免费期内、恰在边界', () => {
  assert.equal(estimate(R({}), E, E + 10 * M).next.at, E + H);
  const f = estimate(R({ freeMinutes: 30, freeMode: 'within' }), E, E + 10 * M).next;
  assert.equal(f.at, E + 30 * M); assert.equal(f.min, 500);
  assert.equal(estimate(R({}), E, E + H).next.at, E + H);
});
const dn = crossing => R({ crossing, windows: [win('08:00', '20:00', per(60, 6)), win('20:00', '08:00', { type: 'flat', price: 10, per: 'window' })] });
test('分时段：白天按时、夜间一口价，跨零点只收一次夜间', () => {
  const s = T('2026-12-23T18:30:00+08:00');
  assert.equal(fee(dn('split'), s, s + 2 * H), 22);  // 18:30、19:30 两单位 + 夜间
  assert.equal(fee(dn('split'), s, s + 13 * H), 22); // 次日 07:30
  assert.equal(fee(dn('split'), s, s + 14 * H), 28); // 次日 08:30
  assert.equal(fee(dn('carry'), s, T('2026-12-23T20:10:00+08:00')), 12);
  assert.deepEqual(fee(dn(null), s, T('2026-12-23T20:10:00+08:00')), [12, 22]);
});
test('时段封顶单独生效', () => {
  const r = R({ outside: 'free', windows: [win('08:00', '20:00', per(60, 6), ALL, 20)] });
  assert.equal(fee(r, E, E + 8 * H), 20);
  assert.equal(fee(r, E, E + 23 * H), 26);
});
test('周末与工作日不同价', () => {
  const r = R({ windows: [win('00:00', '24:00', per(60, 5), [1, 2, 3, 4, 5]), win('00:00', '24:00', per(60, 8), [0, 6])] });
  assert.equal(fee(r, E, E + 2 * H), 10);
  assert.equal(fee(r, T('2026-12-26T10:00:00+08:00'), T('2026-12-26T12:00:00+08:00')), 16);
});
test('节假日：未确认给区间，确认后唯一', () => {
  const r = R({ windows: [win('00:00', '24:00', per(60, 5)), win('00:00', '24:00', per(60, 9), ['H'])] });
  const z = estimate(r, E, E + 30 * M);
  assert.deepEqual([z.min, z.max, z.holidayMatters], [500, 900, true]);
  assert.equal(fee(r, E, E + 30 * M, { holidays: { '2026-12-23': true } }), 9);
  assert.equal(fee(r, E, E + 30 * M, { holidays: { '2026-12-23': false } }), 5);
});
test('未写明的时段：不当作免费，标记“至少”', () => {
  const r = R({ windows: [win('08:00', '18:00', per(60, 5))] });
  const z = estimate(r, E, E + 9 * H);
  assert.equal(z.atLeast, true); assert.equal(z.exact, false); assert.equal(z.min, 4000);
  assert.equal(estimate({ ...r, outside: 'free' }, E, E + 9 * H).exact, true);
});
test('阶梯只写到 3 小时：之后标记“至少”', () => {
  const r = R({ windows: [win('00:00', '24:00', { type: 'steps', steps: [{ upTo: 180, unit: 60, price: 5 }] })] });
  assert.equal(estimate(r, E, E + 3 * H).exact, true);
  assert.equal(estimate(r, E, E + 3 * H + 1000).atLeast, true);
});
test('早鸟价：按时离场用特价，超时恢复正常计费', () => {
  const r = R({ currency: 'USD', timezone: LA, windows: [win('00:00', '24:00', per(20, 4))], dailyCap: 40, capBasis: 'rolling_24h',
    specials: [{ label: '早鸟', days: [1, 2, 3, 4, 5], entryFrom: '06:00', entryTo: '09:00', exitBy: '18:00', price: 15 }] });
  const s = T('2026-12-23T08:30:00-08:00'), by = T('2026-12-23T18:00:00-08:00');
  assert.equal(fee(r, s, s + 5 * H), 15);
  const n = estimate(r, s, s + 5 * H).next; assert.equal(n.at, by); assert.equal(n.min, 4000);
  assert.equal(fee(r, s, by + M), 40);
  assert.equal(fee(r, T('2026-12-23T09:30:00-08:00'), T('2026-12-23T10:00:00-08:00')), 8);
});
test('每次入场一口价，不随天数增加', () => {
  assert.equal(fee(R({ windows: [win('00:00', '24:00', { type: 'flat', price: 12, per: 'entry' })] }), E, E + 40 * H), 12);
});
test('夏令时：按真实经过的时间计费', () => {
  const r = R({ currency: 'USD', timezone: LA }), s = T('2026-03-08T00:30:00-08:00');
  assert.equal(fee(r, s, T('2026-03-08T03:30:00-07:00')), 10); // 钟面 3 小时，实际 2 小时
  const n = { ...dn('split'), timezone: LA }, e = T('2026-03-07T21:00:00-08:00');
  assert.equal(fee(n, e, T('2026-03-08T07:59:00-07:00')), 10);
  assert.equal(fee(n, e, T('2026-03-08T08:01:00-07:00')), 16);
});
test('金额无浮点误差', () => assert.equal(estimate(R({ windows: [win('00:00', '24:00', per(20, 0.1))] }), E, E + 59 * M).min, 30));
test('阶梯图与逐点计算一致且单调', () => {
  const r = dn('split'), s = T('2026-12-23T18:30:00+08:00'), p = staircase(r, s, s + 20 * H);
  for (let i = 1; i < p.length; i++) { assert.ok(p[i].min >= p[i - 1].min); assert.equal(p[i].min, estimate(r, s, p[i].at + 1).min); }
});
test('随机规则：费用只增不减、next 之前不变、封顶不超', () => {
  let seed = 7; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
  for (let k = 0; k < 150; k++) {
    const cap = 20 + rnd(30), cut = 6 + rnd(6), cut2 = 17 + rnd(5), f = h => String(h).padStart(2, '0') + ':00';
    const r = R({ timezone: [LA, 'Asia/Shanghai'][rnd(2)], freeMinutes: rnd(4) * 10, freeMode: ['within', 'deduct'][rnd(2)], dailyCap: cap, capBasis: 'rolling_24h',
      crossing: ['split', 'carry'][rnd(2)], windows: [win(f(cut), f(cut2), per([15, 20, 30, 60][rnd(4)], 1 + rnd(9))), win(f(cut2), f(cut), per(60, 1 + rnd(5)))] });
    const s = E + rnd(10080) * M; let prev = -1;
    for (let x = 0; x <= 30 * H; x += 37 * M) {
      const z = estimate(r, s, s + x); assert.ok(z.exact && z.min >= prev); prev = z.min;
      assert.ok(z.min <= cap * 100 * Math.ceil(Math.max(x, 1) / (24 * H)));
      if (z.next) { assert.equal(estimate(r, s, z.next.at).min, z.min); assert.ok(estimate(r, s, z.next.at + 1).min > z.min); }
    }
  }
});
test('校验与提问', () => {
  assert.deepEqual(validate(R({})), []);
  assert.ok(validate(R({ currency: '', windows: [win('8点', '20:00', per(0, null))] })).length >= 4);
  assert.deepEqual(questions(R({ freeMinutes: 15, dailyCap: 30, crossing: null, windows: [win('08:00', '20:00', per(60, 5)), win('20:00', '23:00', per(60, 2))] })).map(q => q.field), ['freeMode', 'capBasis', 'crossing', 'outside']);
});
test('停车场匹配：唯一、相邻、未知', () => {
  const A = { id: 'a', lat: 34.05, lng: -118.25 }, B = { id: 'b', lat: 34.0503, lng: -118.25 }, C = { id: 'c', lat: 34.06, lng: -118.25 };
  assert.equal(matchLot({ lat: 34.05, lng: -118.25 }, [A, C]).lot.id, 'a');
  assert.equal(matchLot({ lat: 34.0501, lng: -118.25 }, [A, B]).status, 'ambiguous');
  assert.equal(matchLot({ lat: 34.1, lng: -118.25 }, [A, B]).status, 'none');
});
test('可信度：新、过期、冲突', () => {
  assert.equal(trust({ confirmedAt: E }, E + H).level, 'ok');
  assert.equal(trust({ confirmedAt: E }, E + 200 * 24 * H).level, 'stale');
  assert.equal(trust({ confirmedAt: E, disputed: true }, E).level, 'conflict');
});
for (const s of SCENARIOS) test('驶离判断：' + s.name, () => assert.equal(replay(s).outcome, s.expect));

import { sanitize, exifGps } from './scan.js';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
test('识别结果清洗：脏数据变成待填写，不变成 0 元', () => {
  const s = sanitize({ currency: '¥', freeMinutes: '15', windows: [{ days: ['1', 9, 'H'], from: '8:00', to: '25:00', pricing: { type: 'steps', steps: [{ upTo: null, unit: '30', price: null }] } }], freeMode: 'maybe', dailyCap: '' }, LA);
  assert.deepEqual(s.rules.windows[0].days, [1, 'H']); assert.equal(s.rules.windows[0].from, '08:00'); assert.equal(s.rules.windows[0].to, '');
  assert.equal(s.rules.windows[0].pricing.steps[0].price, null); assert.equal(s.rules.freeMinutes, 15); assert.equal(s.rules.dailyCap, null);
  assert.ok(validate(s.rules).length >= 3); assert.ok(validate(sanitize(null, LA).rules).length);
});
test('照片 GPS：读取与缺失', x => {
  try { execFileSync('python3', ['-c', 'import PIL'], { stdio: 'ignore' }); } catch { return x.skip('需要 Python 的 Pillow'); }
  execFileSync('python3', ['-c', `
from PIL import Image
im=Image.new('RGB',(8,8)); e=im.getexif(); g=e.get_ifd(0x8825)
g[1]='N'; g[2]=(34.0,3.0,0.0); g[3]='W'; g[4]=(118.0,15.0,0.0)
im.save('/tmp/g.jpg',exif=e); im.save('/tmp/n.jpg')`]);
  const rd = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const p = exifGps(rd('/tmp/g.jpg')); assert.ok(Math.abs(p.lat - 34.05) < 1e-6 && Math.abs(p.lng + 118.25) < 1e-6);
  assert.equal(exifGps(rd('/tmp/n.jpg')), null);
});
