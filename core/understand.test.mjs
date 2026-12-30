import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BENCH, linesOf, grade } from './bench.js';
import { layoutSign, understand, readSign, ignored } from './understand.js';
import { parseBest } from './parse.js';
import { estimate } from './engine.js';
const LA = 'America/Los_Angeles', load = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
for (const q of BENCH) for (const skew of [0, 0.1, -0.1]) test(`标签格式能表达：${q.n}（倾斜 ${skew}）`, () => { const l = layoutSign(linesOf(q.rows, skew)), r = understand(q.gold, l, LA); assert.ok(r.ok, r.why + '\n' + l.text); assert.equal(grade(r.rules, q, estimate), 'right'); });
const laz = layoutSign(load('./real-sign-laz.json')[0]), good = BENCH[0].gold;
test('真实照片 LAZ：版面还原，4 小时后按 $13 封顶', () => { assert.match(laz.text, /First Hour {2}\[P1 \$2\]/); assert.match(laz.text, /Weekly Maximum {2}\[P5 \$78\]/); const r = understand(good, laz, LA); assert.equal(grade(r.rules, BENCH[0], estimate), 'right'); assert.deepEqual(ignored(r.labels, laz).map(x => x.slice(-3)), [' $9', '$78']); });
test('真实照片：芝加哥与 MGM 的版面还原', () => { const v = load('./real-signs-v6.json'), c = layoutSign(v.chicago[0]).text; assert.match(c, /30 Min\. or Less {2}\[P1 \$12\]/); assert.match(c, /3- 12 Hours {2}\[P\d \$35\]/); assert.match(layoutSign(v.mgm[0]).text, /Over 24 hours {2}\[P3 \$20 under "[^"]*Weekdays \(Mon-Thu\)"\] {2}\[P4 \$25 under "[^"]*Weekends \(Fri-Sun\)"\]/); });
test('核对：编造的时长、漏答、未知格式、价格递减都拒绝', () => {
  for (const [a, w] of [[good.replace('4 HOUR', '6 HOUR'), /6 HOUR/], [good.split('\n').slice(0, 4).join('\n'), /P5: missing/], [good.replace('EACH 1 HOUR', 'CHARGE'), /P2/], ['I cannot help with that.', /missing/], ['P1 UPTO 1 HOUR\nP2 UPTO 4 HOUR\nP3 UPTO 1 HOUR\nP4 SKIP\nP5 SKIP', /./]]) { const r = understand(a, laz, LA); assert.equal(r.ok, false, a); assert.match(r.why, w); }
});
test('核对：容忍多余的格式，如方括号、冒号、重复价格', () => assert.ok(understand('[P1]: $2 UPTO 1 HOUR\n- P2 $2 EACH 1 HOUR\nP3: MAX AFTER 4 HOURS\nP4 SKIP (disabled)\nP5 SKIP weekly', laz, LA).ok));

import { labelSign } from './label.js';
import { compile, readChoice } from './understand.js';
import { HOLDOUT } from './bench2.js';
import { FINAL } from './bench3.js';
const HARD = new Set(['Then each']); // “Hour 2 $5”是累计还是另加，牌子本身有歧义：必须提醒
for (const q of [...BENCH, ...HOLDOUT, ...FINAL]) test('逐价判断：' + q.n, async () => {
  for (const skew of [0, 0.06, -0.06]) { const L = linesOf(q.rows, skew), r = await readSign([L, L], LA, { parse: parseBest, ask: null }), g = r.rules ? grade(r.rules, q, estimate) : 'none'; if (HARD.has(q.n)) assert.equal(r.sure, false); else assert.equal(g, 'right', JSON.stringify(r.main.labels) + r.main.why); }
});
test('真实照片六张：逐价判断', async () => {
  const v = load('./real-signs-v6.json'), S = [[v.pay_here, { 0.9: 0, 2: 7, 10: 10, 30: 20 }], [v.chicago, { 0.4: 12, 0.9: 22, 1.5: 26, 2.5: 31, 8: 35 }], [v.mgm, { 5: 20, 30: 40 }, { 5: 25 }], [v.caesars, { 5: 50, 30: 100 }], [load('./real-sign-laz.json'), { 0.5: 2, 1.5: 4, 3.5: 8, 5: 13, 12: 13 }], [load('./real-sign-sections.json'), { 0.4: 3, 1.5: 28, 9: 42 }, { 0.4: 4, 9: 12 }]];
  for (const [p, fees, sat] of S) { const r = await readSign(p, LA, { parse: parseBest, ask: null }); assert.ok(r.rules, r.main?.why + '\n' + r.layout?.text); assert.notEqual(grade(r.rules, { fees, sat }, estimate), 'wrong', JSON.stringify(r.main.labels) + '\n' + r.layout.text); }
});
test('并排特价：入场条件粘在一起，早晚分别计价，未写明的时段仍未知', async () => {
  const r = await readSign(load('./real-web-signs2.json').chi_special, LA, { parse: parseBest, ask: null });
  assert.ok(r.rules); assert.equal(r.sure, false);
  const wed = Date.parse('2026-06-10T00:00:00-07:00'), sat = wed + 3 * 864e5;
  const fee = (day, at, h) => {
    const t = day + at * 36e5, e = estimate(r.rules, t, t + h * 36e5);
    assert.equal(e.min, e.max);
    return e.atLeast ? null : e.min;
  };
  assert.deepEqual([fee(wed, 8, 5), fee(wed, 17, 4), fee(wed, 12, 2)], [1600, 1000, null]);
  assert.equal(fee(wed, 17, 8), null); // 夜场只到午夜
  assert.deepEqual([fee(sat, 8, 5), fee(sat, 17, 4)], [null, null]); // 两栏共用 Mon.-Fri.
});
test('并排特价：倾斜时仍按列匹配带分钟的入场条件', async () => {
  const rows = [['', 'Early Bird', 'Night Rate'], ['', 'Enter before 8:30 AM | After 6:15 PM'], ['', '$13', '$7']];
  for (const skew of [0, 0.1, -0.1]) {
    const r = await readSign([linesOf(rows, skew)], LA, { parse: parseBest, ask: null });
    assert.deepEqual(r.rules?.specials.map(s => [s.price, s.entryFrom, s.entryTo]), [[13, '00:00', '08:30'], [7, '18:15', '23:59']]);
  }
});
test('并排特价：只有一列价格或缺少对应标题时不拆行', () => {
  const terms = 'Enter before 8:30 AM | After 6:15 PM';
  const stacked = [['', 'Early Bird', 'Night Rate'], ['', terms], ['', '$13'], ['', '$7']];
  const tax = [['', 'Rate', 'Tax'], ['', terms], ['', '$13', '$7']];
  for (const rows of [stacked, tax]) assert.ok(layoutSign(linesOf(rows)).rows.includes(terms));
});
test('不认识的价格：问模型，结果始终要求核对；模型不可用则列出来', async () => {
  const L = linesOf([['Each hour', '$4'], ['Max', '$20'], ['Zebra zone', '$7']]); let n = 0;
  const a = await readSign([L], LA, { parse: parseBest, ask: async (i, q) => { n++; assert.match(q, /Zebra zone/); return '5'; } }); assert.equal(n, 1); assert.equal(a.sure, false); assert.equal(a.main.guessed.length, 1); assert.equal(estimate(a.rules, 0, 9 * 36e5).max >= 2000, true);
  const b = await readSign([L], LA, { parse: parseBest, ask: async () => { throw new Error('busy'); } }); assert.equal(b.error, 'busy'); assert.equal(b.main.unknown.length, 1); assert.equal(b.sure, false); assert.ok(b.rules);
  assert.deepEqual([readChoice('5'), readChoice('Answer: 1'), readChoice('6'), readChoice('no idea')], [{ kind: 'SKIP' }, { kind: 'VISIT' }, null, null]);
});
test('两种读法不一致：给出分歧时长和两个金额', async () => { const r = await readSign(load('./real-sign-laz.json'), LA, { parse: parseBest, ask: null }); assert.equal(r.sure, false); if (r.diff) assert.equal(r.diff.a.min, 1300); });
test('空白照片', async () => assert.equal((await readSign([[], []], LA, { parse: parseBest, ask: null })).rules, null));

// 替身模型：按关键字从给定选项里选，选不到就选第一个
const pick = want => async (_, __, qs) => Object.fromEntries(qs.map(q => [q.name, q.choices.find(c => want[q.name] && c.includes(want[q.name])) ?? q.choices[0]]));
const go2 = (rows, want) => { const L = linesOf(rows); return readSign([L, L], 'America/Los_Angeles', { ask: async () => '5', look: pick(want), parse: parseBest }); };
const LAZ = [['First Hour', '$2'], ["Each Addt'l Hour", '$2'], ['Daily Maximum', '$13'], ['(After 4 Hours)'], ['Daily Handicap'], ['Parking', '$9'], ['Weekly Maximum', '$78'], ['(7th Day Free)']], PACK = [['MONDAY - THURSDAY'], ['Per Half Hour', '$5'], ['Daily Max Rate', '$25'], ['AFTER 4PM FRIDAY AND ALL DAY'], ['SATURDAY AND SUNDAY'], ['Daily Flat Rate', '$25'], ['LOST TICKET FEE', '$30']];
test('看图：选项只含牌子上出现过的时长', async () => { let seen; const L = linesOf(LAZ); await readSign([L, L], 'America/Los_Angeles', { ask: null, look: async (_, __, q) => { seen = q; return {}; }, parse: parseBest }); assert.equal(seen.length, 5); assert.ok(seen[0].choices.includes('total for a stay of up to 1 hour')); assert.ok(!seen.some(q => q.choices.some(c => /30 min|8 hour/.test(c)))); });
test('看图：逐个价格一致才算确定', async () => {
  const z = await go2(LAZ, { P1: 'up to 1 hour', P2: 'every 1 hour', P3: 'most a driver', P4: 'not for', P5: 'not for' }); assert.equal(z.saw, true); assert.equal(z.sure, true, z.log.join('\n'));
  const x = await go2(LAZ, { P1: 'up to 1 hour', P2: 'every 1 hour', P3: 'most a driver', P4: 'flat', P5: 'not for' }); assert.equal(x.sure, false); assert.equal(x.diff, null); assert.match(x.log.join(), /P4 code SKIP \| photo DAY/);
});
test('看图：Pack Square 分日期', async () => {
  const p = await go2(PACK, { P1: 'every 30 minutes', P1_days: 'Monday, Tuesday, Wednesday, Thursday', P2: 'most a driver', P2_days: 'Monday, Tuesday, Wednesday, Thursday', P3: 'flat', P3_days: 'Sunday, Saturday', P4: 'not for', P4_days: 'every' }); assert.match(p.log.join(), /agrees 4\/4/, p.log.join('\n')); assert.equal(p.sure, true);
  const fee = (at, h) => { const t = Date.parse(at + '-07:00'); return estimate(p.rules, t, t + h * 36e5, { holidays: {} }); }; assert.equal(fee('2026-06-10T10:00', 2).max, 2000); assert.equal(fee('2026-06-13T10:00', 5).max, 2500); assert.equal(fee('2026-06-12T17:00', 3).max, 2500); assert.equal(fee('2026-06-12T10:00', 2).atLeast, true);
});
test('看图：代码读不懂时用模型的判断，但要核对', async () => { const f = await go2([['Two flavors', '$4'], ['3 hours', ''], ['Zed', '$9']].map(x => x.filter(Boolean)), { P1: 'flat', P2: 'not for' }); assert.equal(f.sure, false); });
