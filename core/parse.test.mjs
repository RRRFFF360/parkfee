import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSign, readDuration } from './parse.js';
import { sanitize } from './scan.js';
import { estimate, validate } from './engine.js';
const LA = 'America/Los_Angeles', HR = 36e5, T = Date.parse('2026-12-23T10:00:00-08:00');
// 画一块虚拟的牌子：每行 [文字, 价格...]，可倾斜；joined 表示整行被识别成一段
const sign = (rows, { skew = 0, joined = false, split = 420 } = {}) => rows.flatMap((r, i) => { const y = 100 + i * 50, L = (x, t) => { const w = t.length * 13, Y = q => y + (q - 60) * skew; return { text: t, conf: 0.9, box: [[x, Y(x)], [x + w, Y(x + w)], [x + w, Y(x + w) + 26], [x, Y(x) + 26]] }; }; return joined ? [L(60, r.filter(Boolean).join(' '))] : r.map((t, j) => t && L(j ? split + (j - 1) * 170 : 60, t)).filter(Boolean); });
const run = (rows, o) => parseSign(sign(rows, o), LA), fees = (p, hs, at = T) => { const r = sanitize(p, LA).rules; assert.deepEqual(validate(r), []); return hs.map(h => { const e = estimate(r, at, at + h * HR); return e.atLeast ? '>' + e.min / 100 : e.min / 100; }); };
const real = JSON.parse(readFileSync(new URL('./real-signs.json', import.meta.url)));

test('真实照片：芝加哥（倾斜、小数点漏读、下半截被裁）', () => { const p = parseSign(real.chicago, LA); assert.deepEqual(fees(p, [0.4, 0.9, 1.5, 2.5, 6, 13]), [12, 22, 26, 31, 35, '>35']); assert.ok(p.unclear.some(x => x.includes('$35.00'))); });
test('真实照片：MGM（平日与周末两列）', () => { const p = parseSign(real.mgm, LA); assert.deepEqual(p.windows.map(w => w.days), [[1, 2, 3, 4], [5, 6, 0]]); assert.deepEqual(fees(p, [1, 20, 30]), [20, 20, 40]); assert.deepEqual(fees(p, [1, 30], Date.parse('2026-12-26T10:00:00-08:00')), [25, 50]); });
test('真实照片：Caesars（排除住客、会员价格，提示活动价）', () => { const p = parseSign(real.caesars, LA); assert.deepEqual(fees(p, [5, 30, 50]), [50, 100, 150]); assert.ok(p.unclear.some(x => /event rates/.test(x))); });
test('真实照片：太模糊的牌子拒绝，不乱猜', () => { const p = parseSign(real.pay_here, LA); assert.equal(p.ok, false); assert.equal(p.windows.length, 0); });

const hourly = [['0-1 Hour', '$10.00'], ['1-2 Hours', '$18.00'], ['2-3 Hours', '$24.00'], ['3-24 Hours', '$30.00']];
for (const skew of [-0.12, -0.05, 0, 0.05, 0.12]) test(`倾斜 ${skew}`, () => assert.deepEqual(fees(run(hourly, { skew }), [0.5, 1.5, 2.5, 9]), [10, 18, 24, 30]));
test('整行识别成一段', () => assert.deepEqual(fees(run(hourly, { joined: true }), [0.5, 1.5, 2.5, 9]), [10, 18, 24, 30]));
test('首小时 + 每增加一段 + 每日封顶', () => { const p = run([['First Hour', '$8'], ["Each Add'l 30 min", '$3'], ['Daily Maximum', '$25']]); assert.deepEqual(fees(p, [0.5, 1.2, 1.8, 10]), [8, 11, 14, 25]); });
test('每 20 分钟 $4，封顶 $40', () => assert.deepEqual(fees(run([['Each 20 Minutes', '$4.00'], ['Daily Max', '$40.00']]), [0.2, 0.9, 12]), [4, 12, 40]));
test('免费首小时，只限第一天要提示', () => { const p = run([['0-60 minutes', 'No Charge'], ['Over 1 to 4 hours', '$7'], ['Over 4 to 24 hours', '$10'], ['Over 24 hours each additional day', '$10'], ['(1st Day Only)']]); assert.deepEqual(fees(p, [0.9, 2, 10, 30]), [0, 7, 10, 20]); assert.ok(p.unclear.some(x => /first day/.test(x))); });
test('早鸟与晚间', () => { const p = run([...hourly, ['Early Bird $15'], ['In by 9:00 AM Out by 6:00 PM']]); assert.deepEqual([p.specials[0].entryTo, p.specials[0].exitBy, p.specials[0].price], ['09:00', '18:00', 15]); assert.equal(run([...hourly, ['After 5 PM $12']]).specials[0].entryFrom, '17:00'); });
test('中间一行没读到：留空并提醒，不把价格错位', () => { const p = run([hourly[0], ['1-2 Hours'], hourly[2], hourly[3]]); assert.equal(p.windows[0].pricing.steps[1].price, null); assert.ok(p.unclear.length); assert.ok(validate(sanitize(p, LA).rules).length); });
test('价格比更短的停车便宜：不采用', () => { const p = run([['0-1 Hour', '$18'], ['1-2 Hours', '$8'], ['2-3 Hours', '$24']]); assert.equal(p.windows[0].pricing.steps[1].price, null); });
test('只有本地居民、丢票价格时不当作普通价格', () => { const p = run([['0-24 Hours', '$20'], ['Locals 0-24 Hours', '$5'], ['Lost Ticket', '$60']]); assert.deepEqual(fees(p, [3]), [20]); });
test('不是收费牌', () => { assert.equal(run([['EXIT ONLY'], ['Clearance 7 ft']]).ok, false); assert.equal(run([['EXIT ONLY']]).isSign, false); assert.equal(parseSign([], LA).ok, false); });
test('时长写法', () => { for (const [s, a, b] of [['30 Min. or Less', 0, 30], ['31 Min. to 1 Hour', 31, 60], ['Over0to24hours', 0, 1440], ['0-24HOURS', 0, 1440], ['Up to 2 hrs', 0, 120], ['1 - 2 Hours', 60, 120]]) { const d = readDuration(s); assert.deepEqual([d?.from, d?.to], [a, b], s); } });

import { parseBest } from './parse.js';
const v6 = JSON.parse(readFileSync(new URL('./real-signs-v6.json', import.meta.url)));
test('新模型：Pay Here 牌子两遍读数一致，“57”还原为 $7', () => {
  const p = parseBest(v6.pay_here, LA); assert.equal(p.agree, true); assert.deepEqual(fees(p, [0.9, 2, 10, 30]), [0, 7, 10, 20]);
});
test('新模型：其余三张真实照片', () => { for (const [k, h, f] of [['chicago', [0.4, 0.9, 1.5, 2.5, 6], [12, 22, 26, 31, 35]], ['mgm', [1, 30], [20, 40]], ['caesars', [5, 30], [50, 100]]]) assert.deepEqual(fees(parseBest(v6[k], LA), h), f, k); });
test('两遍不一致：给出结果但标记不一致', () => { const a = sign(hourly), b = sign([['0-1 Hour', '$10.00'], ['1-2 Hours', '$19.00'], ['2-3 Hours', '$24.00'], ['3-24 Hours', '$30.00']]); const p = parseBest([a, b], LA); assert.equal(p.agree, false); assert.match(p.unclear[0], /didn’t match/); });
test('价格写在前面、按小时、按星期一口价', () => {
  assert.deepEqual(fees(run([['$3 per 20 minutes'], ['$36 daily maximum']]), [0.2, 1.2, 12]), [3, 12, 36]);
  assert.deepEqual(fees(run([['Hourly Rate', '$5'], ['Daily Max', '$20']]), [0.5, 1.5, 12]), [5, 10, 20]);
  assert.deepEqual(fees(run([['Mon-Fri', '$8'], ['Sat-Sun', '$15']]), [3]), [8]);
});
test('“首小时”没读到价格时，不能只用后面的单价', () => assert.ok(validate(sanitize(run([['First Hour'], ['Each Additional 30 Min', '$3']]), LA).rules).length));

test('真实照片：上下分段的牌子（平日、早鸟、夜间、周末）', () => {
  const p = parseBest(JSON.parse(readFileSync(new URL('./real-sign-sections.json', import.meta.url))), LA);
  assert.equal(p.agree, true); assert.equal(p.name, '376 Flinders Street');
  assert.deepEqual(fees(p, [0.4, 0.9, 1.5, 2.5, 8]), [3, 14, 28, 42, 42]);
  assert.deepEqual(fees(p, [0.4, 0.9, 1.5, 8], Date.parse('2026-12-26T10:00:00-08:00')), [4, 8, 10, 12]);
  assert.equal(p.unclear.filter(x => /not included/.test(x)).length, 2);
});
test('分段牌子：小字清楚时，早鸟和夜间价自动生效', () => {
  const rows = [['Monday to Friday'], ['0 - 0.5 hour', '$3.00'], ['0.5 - 1 hour', '$14.00'], ['1 - 2 hours', '$28.00'], ['2 - 3 hours', '$42.00'], ['3 + hours', '$42.00'], ['Early Bird', '$15.00'], ['Enter between 6:00am - 9:30am'], ['Exit between 2:00pm & 8:00pm'], ['Night Rate', '$8.00'], ['Enter after 5:00pm'], ['Exit before 6:00am the following day'], ['Weekend Rate'], ['0 - 1 hour', '$8.00'], ['1 - 2 hours', '$10.00'], ['2 + hours', '$12.00'], ['Maximum daily fee will be charged for lost tickets']];
  const p = run(rows); assert.equal(p.ok, true);
  assert.deepEqual(p.specials.map(s => [s.price, s.entryFrom, s.entryTo, s.exitBy, s.exitNextDay, s.days.length]), [[15, '06:00', '09:30', '20:00', false, 5], [8, '17:00', '23:59', '06:00', true, 5]]);
  assert.deepEqual(fees(p, [3, 14], Date.parse('2026-12-23T17:30:00-08:00')).slice(0, 1), [8]);
  assert.deepEqual(fees(p, [8], Date.parse('2026-12-23T08:00:00-08:00')), [15]);
});
test('同一行被拆成几块文字也能拼回', () => {
  const L = (x, y, t) => ({ text: t, conf: 1, box: [[x, y], [x + t.length * 12, y], [x + t.length * 12, y + 24], [x, y + 24]] });
  const p = parseSign([L(60, 0, '0'), L(84, 0, '- 1 hour'), L(400, 0, '$5.00'), L(60, 50, '1 - 2'), L(135, 50, 'hours'), L(400, 50, '$9.00'), L(60, 100, '2+'), L(130, 100, 'hours'), L(400, 100, '$12.00')], LA);
  assert.deepEqual(fees(p, [0.5, 1.5, 9]), [5, 9, 12]);
});
