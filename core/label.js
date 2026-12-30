// 逐个价格判断含义。只看这个价格旁边的词和它上面的小标题，不关心整块牌子长什么样。
// 认识的直接给标签；不认识的列入 unknown，交给设备上的模型从固定选项里选，或提醒用户。
import { readDays, readDuration, _layout } from './parse.js';
const { tidy } = _layout, H = 60, D = 1440;
const WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
export const norm = s => tidy(s.toLowerCase().replace(/(\d):[o0]{2}(?=\s?[ap])/g, '$1:00').replace(/\bper (\d+ ?min\w*|(?:half )?hour|hr) (?:after|beyond) (?:the )?(?:first|1st) hour/g, 'each additional $1').replace(/\bmi[rn]\b/g, 'min').replace(new RegExp(`\\b(${Object.keys(WORDS).join('|')})\\b`, 'g'), w => WORDS[w]).replace(/\bhalf[- ](an? )?hour/g, '0.5 hour').replace(/\b(\d) ?1\/2(?= ?h)/g, '$1.5').replace(/\b1\/2(?= ?h)/g, '0.5').replace(/½(?= ?h)/g, '0.5'))
  .replace(/\bbeyond\b|\blonger than\b|\bin excess of\b/g, 'over').replace(/\bhour(s?) after\b/g, 'hour$1 thereafter').replace(/\b(\d+) hours? parking\b/g, '$1 hours')
  .replace(/there after/g, 'thereafter').replace(/\bper (an? )?1\/ ?(?=hour|hr)/g, 'per 0.5 ')
  .replace(/\b(?:max(?:imum)?|up) to (\d+) ?(?:hours?|hrs?)/g, 'up to $1 hours').replace(/\b(\d+) ?(min|hour|hr)[a-z]*\.? ?(?:-|to) ?(?:close|closing)\b/g, 'over $1 $2').replace(/^(\W*)(\d+) ?- ?(?:close|closing)\b/, '$1over $2 ?');
// 普通司机不付、或不是临停价格的词。这是有限的词汇，不是版式
const NOT_ME = /\b(residents?|handicap(ped)?|disabled|disability|accessible|placards?|week(ly|s)?|month(ly|s)?|annual|years?|yearly|permits?|lost|motorcycles?|mopeds?|scooters?|bicycles?|bikes?|rvs?|bus|buses|vans?|vanpool|suvs?|trucks?|trailers?|oversized?|tailgat\w*|camping|campers?|evs?|electric|kwh|charging|events?|concerts?|valet|hotel|lodgers?|guests?|members?|rewards?|loyalty|employees?|faculty|staff|students?|seniors?|veterans?|military|carpools?|contractors?|tenants?|validat\w*|reserved|surcharge|tax|taxes|deposit|replacement|towing|towed|citation|fines?)\b/;
const ME = /\b(without|no validation|others?|regular|general|public|visitors?|transient|hourly|daily rates|day rates|all vehicles|self[- ]?park)/;
const SCOPE = /\b(with validation|validated|validation|guests?|members?|residents?|employees?|permit holders?|monthly|valet)\b/;
const TIME = '(\\d{1,2})(?::(\\d\\d))?\\s*([ap])(?:\\.?m)?\\.?(?![a-z])', clock = (h, m, ap) => String(+h % 12 + (ap === 'p' ? 12 : 0)).padStart(2, '0') + ':' + (m || '00');
const re = p => new RegExp(p.replace(/T/g, TIME));
const RANGE = re('T\\s*(?:-|to|and|&|until|till)\\s*T'), IN = re('\\b(?:enter|entry|in|arrive|arrival)\\b[^\\d]{0,14}T'), OUT = re('\\b(?:exit|out|leave|depart|departure)\\b[^\\d]{0,14}T(?:\\s*(?:-|to|and|&)\\s*T)?'), AFTER = re('\\bafter\\s*T');
const TIMED = /early\s*bird|\b(night|evening|overnight|nights|evenings)\b/;

const DN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// “Mon-Fri”“Weekends”，以及“Sat & Sun”“Sundays”这类逐个列出的日期
export const daysIn = s => { const t = s.replace(/\bmon\w*\.? ?(-|to) ?f\w*\b/g, 'mon-fri'); const d = readDays(t); if (d) return d.days; const m = [...t.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|rsday|urday|days|r|rs)?\b/g)].map(x => DN.indexOf(x[1])); return m.length ? [...new Set(m)] : /\bholidays?\b/.test(t) ? ['H'] : null; };
function timed(t) { // 入场/离场时间
  const x = t.replace(/\b12\s*mid(?:night)?\b(?![ -]?day\b)/g, '12 am').replace(/(\d{1,2})\s*-\s*(\d{1,2})\s*([ap])m/g, '$1$3m-$2$3m'); let m;
  const o = OUT.exec(x), out = o ? (o[4] ? clock(o[4], o[5], o[6]) : clock(o[1], o[2], o[3])) : null, head = o ? x.slice(0, o.index) + x.slice(o.index + o[0].length) : x;
  if ((m = RANGE.exec(head))) { const a = clock(m[1], m[2], m[3]), b = clock(m[4], m[5], m[6]); return b <= a && !out ? { from: a, to: '23:59', out: b } : { from: a, to: b, out }; } // “6PM - 6AM”：晚上入场，次日早上前离场
  if ((m = AFTER.exec(head))) return { from: clock(m[1], m[2], m[3]), to: '23:59', out };
  if ((m = IN.exec(head)) && !/\b(by|before)\b/.test(m[0]) && /enter/.test(m[0])) return { from: clock(m[1], m[2], m[3]), to: '23:59', out }; // “Enter 7am”没说“之前”：从 7 点起
  if (m) return { from: '00:00', to: clock(m[1], m[2], m[3]), out };
  return null;
}
// 价目表是连续的：上一档到哪里，下一档就从哪里开始。用它补回没写的单位和丢了一半的“½”
function chain(text) {
  let u = '', end = null; const half = x => (/^1 ?1?\/2?$|^1½$/.test(x) && x !== '1/2' ? 1.5 : /^0?\/2$|^1\/2$|^½$/.test(x) ? 0.5 : /^\d\/$/.test(x) ? +x[0] + 0.5 : +x), F = '(\\d*\\/2?|\\d½|½|\\d+(?:\\.\\d+)?)', R = new RegExp(`^\\W*${F} ?(?:-|to) ?${F} ?\\W*h(?:ou)?rs?\\b`);
  return text.map(t => { if (/^\W*over \d+ \?/.test(t)) return t.replace('?', u || 'hours'); const m = /\d ?(min|h(?=ou?r|r))/.exec(t); if (m) u = m[1] === 'min' ? 'min' : 'hours';
    const k = R.exec(t); if (k && /[\/½]/.test(k[0])) { let a = half(k[1]), b = half(k[2]); if (end !== null && a !== end) a = end; if (b <= a) b = a + 1; t = `${a} - ${b} hours`; }
    const z = /^\W*[\d.]+ ?(?:-|to) ?([\d.]+) ?h/.exec(t); if (z) end = +z[1]; return t; });
}
export function labelSign(layout) {
  if (!layout) return { labels: [], unknown: [] };
  const { rows, prices } = layout, at = i => prices.filter(p => p.row === i), text = chain(rows.map(norm)), labels = [], unknown = [];
  let days = null, skip = false, unit = '', win = null, nth = 0, plus = null;
  for (let i = 0; i < rows.length; i++) {
    if (layout.cuts?.includes(i)) { days = null; skip = false; unit = ''; win = null; }
    const here = at(i), t = text[i];
    if (!here.length) { // 没有价格的行：可能是小标题
      if (/^\W*hourly( rates?)?\W*$/.test(t)) unit = 'hours'; else if (/^\W*(hours?|hrs?|time)\b/.test(t) && /rate|price|fee|cost|\|/.test(t)) unit = 'hours'; else if (/^\W*min(ute)?s?\b/.test(t) && /rate|price|fee|\|/.test(t)) unit = 'min';
      const spans = [...t.matchAll(new RegExp(RANGE, 'g'))]; // “MON-FRI 6 AM - 5 PM”后面直接跟价格：分时段计价
      if (spans.length && !TIMED.test(t) && at(i + 1).length && t.replace(new RegExp(RANGE, 'g'), '').replace(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*|holidays?|weekdays?|weekends?|[^a-z]/g, '').length < 4) { win = spans.map(m => ({ from: clock(m[1], m[2], m[3]), to: clock(m[4], m[5], m[6]) })); nth = 0; const d = daysIn(t); if (d) days = [...new Set([...d, ...(/holiday/.test(t) ? ['H'] : [])])]; skip = false; continue; }
      const pm = new RegExp('\\bafter\\s*' + TIME + '\\s*(?:on\\s*)?(sun|mon|tue|wed|thu|fri|sat)').exec(t); if (pm) plus = { from: clock(pm[1], pm[2], pm[3]), day: DN.indexOf(pm[4]) }; // “AFTER 4PM FRIDAY AND ALL DAY SATURDAY AND SUNDAY”
      const next = rows.findIndex((_, j) => j > i && at(j).length), title = t.length < 60 && next > i && !RANGE.test(t);
      if (title && !readDuration(t)) { const d = daysIn(t); if (d && !t.includes(' | ')) { days = [...new Set([...d, ...(/holiday/.test(t) ? ['H'] : [])])]; skip = false; }
        if (ME.test(t)) skip = false; else if (/with (parking )?validation .*\b(for|from|of|in|at)$/.test(t)) { const q = labels.at(-1) || null, u = unknown.at(-1); if (u && prices.find(p => p.id === u.id).row === i - 1) { unknown.pop(); labels.push({ id: u.id, v: prices.find(p => p.id === u.id).v, kind: 'SKIP' }); } else if (q && prices.find(p => p.id === q.id).row === i - 1) q.kind = 'SKIP'; }
        else if (SCOPE.test(t) && next - i <= 2 && !/subject|liab|apply/.test(t)) skip = true; }
      continue;
    }
    // 自己这行写得不全时，借上一行（换行的标签）；后面几行没有价格的是补充说明
    let j = i + 1; const tail = []; while (j < rows.length && !at(j).length && tail.length < 3 && !(daysIn(text[j]) && !RANGE.test(text[j]) && !/after/.test(text[j]))) tail.push(text[j++]);
    const prev = i && !at(i - 1).length ? text[i - 1] : '', after = tail.join(' ');
    for (const p of here) {
      let own = t; if (unit && /^[\d.]+\s*(-|to)\s*[\d.]+$|^[\d.]+\s*\+$/.test(own)) own += ' ' + unit;
      const bare = !own || /^\W*$/.test(own); if (bare) own = tail[0] || prev;
      let l = null, ctx = '';
      if (bare || TIMED.test(own) || IN.test(own)) { const up = []; for (let q = i - 1; q >= 0 && i - q <= 5 && !at(q).length && !layout.cuts?.includes(q + 1); q--) up.unshift(text[q]); // 只有大字价格的牌子：条件写在上下几行
        ctx = [...up, bare ? '' : own, after].join(' '); if ((bare ? !readDuration(own) : !TIMED.test(own)) && (TIMED.test(ctx) || IN.test(ctx))) { const w = (!bare && timed(own + ' ' + after)) || timed(ctx); l = w ? { kind: 'SPECIAL', ...w } : null; } }
      const lastL = labels.at(-1); if (!l && lastL?.kind === 'SPECIAL' && daysIn(own) && /^\W*$/.test(own.replace(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b|\b(and|to|thru|through)\b|holidays?|week(day|end)s?/g, ''))) { const { kind, from, to, out } = lastL; l = { kind, from, to, out }; } // “Sun–Thu $10 / Fri & Sat $7”共用上面的时间
      l ??= one(own, after); if (l?.kind === 'SKIP' && l.small && ctx) { const w = timed(ctx); if (w) l = { kind: 'SPECIAL', ...w }; } if ((!l || l.kind === 'VISIT') && prev && own === t) { const both = one(prev + ' ' + own, after); if (both?.kind === 'SKIP' ? !SCOPE.test(prev) || skip : both && !l && t.length < 12) l = both; }
      const scope = (p.head && daysIn(norm(p.head))) || daysIn(own) || (l?.kind === 'SPECIAL' && (daysIn(ctx) || (!at(i + 1).length && daysIn(text[i + 1] || '')))) || days; if (p.small && l) l.small = true;
      if (skip && !(l && l.kind === 'SKIP')) l = { kind: 'SKIP' };
      if (plus && l) { if (['DAY', 'VISIT'].includes(l.kind)) labels.push({ id: p.id, v: p.v, kind: 'SPECIAL', from: plus.from, to: '23:59', out: null, days: [plus.day] }); plus = null; }
      // 同一行有好几列价格：有“总价”就只认总价，“税”那一列不是停车费
      if (p.head && here.length > 1) { const h = p.head.toLowerCase(), total = here.some(q => /\btotal\b/i.test(q.head)); if (total ? !/\btotal\b/.test(h) : /tax\b/.test(h)) l = { kind: 'SKIP' }; }
      if (!l && p.digits === 1 && !p.sure && !p.dec && prices.some(q => q.sure)) l = { kind: 'SKIP', small: true }; // 图标、标志里误读出来的单个数字
      if (!l) { unknown.push({ id: p.id, text: [`$${p.v}`, t ? rows[i].trim() : ''].filter(Boolean).join(' ') }); continue; }
      labels.push({ id: p.id, v: p.v, ...l, ...(scope && l.kind !== 'SKIP' ? { days: scope } : {}), ...(win && !['SKIP', 'SPECIAL'].includes(l.kind) ? { win: win[Math.min(win.length - 1, win.length > 1 ? nth++ : 0)] } : {}) });
    }
  }
  // 只有一档、又没说“首”或“每”的时长（“20 minutes $5”加全天价），就是每 20 分钟收一次
  const base = labels.filter(l => ['UPTO', 'OVER', 'EACH'].includes(l.kind)); if (base.length === 1 && base[0].bare && labels.some(l => ['DAY', 'MAX'].includes(l.kind))) base[0].kind = 'EACH';
  // “每 24 小时 $45”和更小的计费单位同时出现时，它是封顶
  const each = labels.filter(l => l.kind === 'EACH' && !l.after); if (each.length > 1) each.filter(l => l.n === D).forEach(l => { l.kind = 'MAX'; delete l.n; });
  // 没有小数点的三位数（“$4⁰⁰”读成 400）：停车不会一次收几百块
  for (const l of labels) { const p = prices.find(q => q.id === l.id); if (l.kind !== 'SKIP' && l.v >= 100 && !p.dec && p.digits >= 3 && !(p.alt < 100 && l.v % 100)) { l.v /= 100; l.small = true; } }
  // 同一个“1 小时”出现两次、价格不同：前一个的“½”没读出来
  const same = labels.filter(l => l.kind === 'UPTO' && l.n === H); if (same.length === 2 && same[0].v < same[1].v && String(same[0].days) === String(same[1].days)) { same[0].n = 30; same[0].small = true; }
  // 价目表之后、隔着别的条款又出现的价格，如果和前面矛盾，就不是临停价
  const byId = [...labels].sort((a, b) => a.id - b.id); byId.forEach((l, i) => { if (!['UPTO', 'MAX'].includes(l.kind)) return; const before = byId.slice(0, i), gap = before.findIndex(q => q.kind === 'SKIP'), ladder = before.slice(0, gap < 0 ? 0 : gap).filter(q => ['UPTO', 'MAX'].includes(q.kind) && String(q.days) === String(l.days) && String(q.win?.from) === String(l.win?.from)); if (ladder.length < 3) return;
    const top = Math.max(...ladder.map(q => q.v)); if (l.kind === 'MAX' ? ladder.some(q => q.kind === 'MAX' || q.n >= D) && l.v !== top : ladder.some(q => (q.n ?? D) <= l.n && q.v > l.v)) { l.kind = 'SKIP'; l.small = true; } });
  // “$”常被误读成 5 或 8：别的价格都带 $，而这个数放不进递增的价目，去掉首位才放得下
  if (prices.some(p => /\$/.test(p.text))) { const up = labels.filter(l => l.kind === 'UPTO').sort((a, b) => a.n - b.n), firm = l => /\$/.test(prices.find(p => p.id === l.id).text);
    for (const l of labels) { const p = prices.find(q => q.id === l.id); const alt = p.alt ?? (/^[58]\d+(\.\d\d)?$/.test(p.text.trim()) ? +p.text.trim().slice(1) : null); if (alt == null || firm(l)) continue; const k = up.indexOf(l), hi = k < 0 ? Infinity : up.slice(k + 1).find(firm)?.v ?? (up[k + 1] && prices.find(q => q.id === up[k + 1].id).alt) ?? Infinity; if (l.v >= 100 || l.v > hi) { l.v = alt; l.small = true; } } }
  return { labels, unknown };
}
function one(t, after) {
  const max = /\bmax/.test(t); if (/\b(max|up)\w* (to|til|until) (close|closing)\b/.test(t)) return { kind: 'CLOSE' };
  if (NOT_ME.test(t.replace(/\bno (validation|permit)\b|\bwithout validation\b|weekend|weekday/g, '')) && !/\bvisitor|general|without validation/.test(t)) return { kind: 'SKIP' };
  if (TIMED.test(t) || (!max && AFTER.test(t))) { const w = timed(t) || timed(t + ' ' + after); return w ? { kind: 'SPECIAL', ...w } : { kind: 'SKIP', small: true }; }
  const d = readDuration(t.replace(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/g, ' ').replace(/\s+/g, ' ').trim());
  if (max) { const n = /(\d+(?:\.\d+)?)\s*(hours?|hrs?)/.exec(t), a = /after\s*(\d+)\s*(hours?|hrs?)/.exec(t) || /^\W*after\s*(\d+)\s*(hours?|hrs?)/.exec(after); if (a) return { kind: 'MAX', after: a[1] * H }; return n && +n[1] < 24 ? { kind: 'CAPTO', n: n[1] * H } : { kind: 'MAX' }; }
  if (d && !d.max) {
    if (d.each && d.to === undefined) return /\bday|daily/.test(t) && d.each === D ? { kind: 'DAY' } : { kind: 'EACH', n: d.each, ...(d.more || /thereafter/.test(t) ? { more: true } : {}), ...(d.each < H && /\bup to (the )?(first|1st|1) hour/.test(t + ' ' + after) ? { until: H } : {}) };
    if (d.to === null) return d.from >= D ? { kind: 'EACH', n: D, after: d.from } : { kind: 'OVER', n: d.from };
    if (d.to === D && /\ball day\b/.test(t)) return { kind: 'DAY' };
    if (d.to) return { kind: 'UPTO', n: d.to, bare: d.from === null };
  }
  if (/\b(daily|all day|per day|day rate|day pass|full day)\b/.test(t)) return { kind: 'DAY' };
  if (/\bflat\b|\bper (entry|visit|vehicle|car|exit|space)\b|\beach (vehicle|car)\b|^\W*(cars?|autos?|automobiles?|vehicles|parking|self[- ]?park(ing)?|general parking|all vehicles)\W*$/.test(t)) return /all day/.test(t) ? { kind: 'DAY' } : { kind: 'VISIT' };
  return null;
}
