// 停车计费引擎：纯函数、无依赖，网页 / React Native / 服务端共用。
// 金额内部一律用整数“分”；时间一律用毫秒时间戳；收费时段按停车场所在时区解释。
//
// 规则结构（null = 牌子没写清，绝不猜）：
// { currency, timezone, freeMinutes, freeMode: 'within'|'deduct'|null,
//   windows: [{ label, days:[0-6|'H'], from:'HH:MM', to:'HH:MM',
//               pricing: {type:'steps', steps:[{upTo:分钟|null, unit, price}]}
//                      | {type:'flat', price, per:'window'|'entry'},
//               cap }],
//   crossing: 'split'|'carry'|null,          跨时段的计费单位怎么算
//   outside:  'free'|null,                   牌子没覆盖的时段
//   dailyCap, capBasis: 'calendar_day'|'rolling_24h'|null,
//   specials: [{ label, days, entryFrom, entryTo, exitBy, exitNextDay, price }] }

const MIN = 60e3, DAY = 1440;
const cents = n => Math.round(Number(n) * 100);

// ---------- 时区 ----------
// 手机端由原生代码提供时区偏移（秒），不依赖 JS 引擎的 Intl 支持；时区无效时返回 null
let offsetFn = null;
export const setOffsetProvider = f => { offsetFn = f; offs.clear(); };
const fmts = new Map(), offs = new Map();
// 时区偏移只会在整刻钟变化，按刻钟缓存，避免反复换算
function offset(ms, tz) {
  const q = Math.floor(ms / 9e5), k = tz + q; let o = offs.get(k); if (o !== undefined) return o;
  if (offsetFn) o = offsetFn(q * 9e5, tz) ?? 0; else { const p = wall(q * 9e5, tz); o = (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - q * 9e5) / 1000; }
  if (offs.size > 20000) offs.clear(); offs.set(k, o); return o;
}
function parts(ms, tz) {
    const d = new Date(ms + offset(ms, tz) * 1000);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
}
function wall(ms, tz) {
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = {};
  for (const x of f.formatToParts(ms)) p[x.type] = +x.value;
  return p;
}
export function local(ms, tz) {
  const p = parts(ms, tz);
  const day = Date.UTC(p.year, p.month - 1, p.day);
  return { day, date: new Date(day).toISOString().slice(0, 10), dow: new Date(day).getUTCDay(),
    min: p.hour * 60 + p.minute + p.second / 60 };
}
// 当地某日第 min 分钟 → 时间戳（夏令时安全）
function instant(day, min, tz) {
  const want = day + min * MIN;
  let t = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(t, tz);
    const got = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) + (((t % 1000) + 1000) % 1000);
    if (got === want) break;
    t += want - got;
  }
  return t;
}
export const hm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m && +m[1] <= 24 && +m[2] < 60 && +m[1] * 60 + +m[2] <= DAY ? +m[1] * 60 + +m[2] : null; };
const span = w => { const a = hm(w.from), b = hm(w.to); return a === b || (a === 0 && b === DAY) ? [0, DAY] : b > a ? [a, b] : [a, b + DAY]; };

// ---------- 校验与提问 ----------
export function validate(r) {
  const e = [];
  if (!/^[A-Z]{3}$/.test(r.currency || '')) e.push('缺少币种');
  try { if (!r.timezone || (offsetFn ? offsetFn(0, r.timezone) == null : !new Intl.DateTimeFormat('en', { timeZone: r.timezone }))) throw 0; } catch { e.push('时区无效'); }
  if (!r.windows?.length) e.push('至少需要一个收费时段');
  if (!(r.freeMinutes >= 0)) e.push('免费时长无效');
  if (r.dailyCap != null && !(r.dailyCap > 0)) e.push('每日封顶必须大于 0');
  (r.windows || []).forEach((w, i) => {
    const n = `时段 ${i + 1}`;
    if (hm(w.from) == null || hm(w.to) == null) e.push(`${n}：起止时间无效`);
    if (!w.days?.length) e.push(`${n}：没有选择适用日期`);
    if (w.cap != null && !(w.cap > 0)) e.push(`${n}：封顶必须大于 0`);
    const p = w.pricing;
    if (p?.type === 'flat') { if (!(p.price >= 0) || p.price === null) e.push(`${n}：缺少价格`); }
    else if (!p?.steps?.length) e.push(`${n}：缺少价格`);
    else {
      let last = 0;
      p.steps.forEach((s, j) => {
        if (!(s.unit > 0)) e.push(`${n} 第 ${j + 1} 档：计费单位必须大于 0`);
        if (s.price === null ? !s.unknown : !(s.price >= 0)) e.push(`${n} 第 ${j + 1} 档：缺少价格`);
        if (s.upTo != null && !(s.upTo > last)) e.push(`${n} 第 ${j + 1} 档：时长必须递增`);
        if (s.upTo == null && j < p.steps.length - 1) e.push(`${n} 第 ${j + 1} 档：只有最后一档可以不限时长`);
        last = s.upTo ?? Infinity;
      });
    }
  });
  (r.specials || []).forEach((s, i) => {
    if ([s.entryFrom, s.entryTo].some(x => hm(x) == null) || (s.exitBy && hm(s.exitBy) == null) || s.price === null || !(s.price >= 0) || !s.days?.length) e.push(`特价 ${i + 1}：信息不完整`);
  });
  return e;
}

// 一周内按 15 分钟采样，找出未覆盖与互相重叠的时段
export function coverage(r) {
  let gap = false, overlap = false;
  for (const dow of [0, 1, 2, 3, 4, 5, 6]) for (let m = 0; m < DAY; m += 15) {
    const n = r.windows.filter(w => { const [a, b] = span(w);
      return (w.days.includes(dow) && m >= a && m < b) || (b > DAY && w.days.includes((dow + 6) % 7) && m < b - DAY); }).length;
    if (!n) gap = true; if (n > 1) overlap = true;
  }
  return { gap, overlap };
}

// 需要用户确认的条款。field 为 null 时这些条款会被当作“未知”参与区间计算。
export function questions(r) {
  const q = [], c = coverage(r);
  if (r.freeMinutes > 0 && !r.freeMode) q.push({ field: 'freeMode', ask: `停车超过免费的 ${r.freeMinutes} 分钟后，费用从什么时候算起？`,
    options: [['within', '从入场算起（免费时间作废）'], ['deduct', '从免费时间结束后算起']] });
  if (r.dailyCap != null && !r.capBasis) q.push({ field: 'capBasis', ask: '每日封顶的“一天”怎么算？',
    options: [['rolling_24h', '从入场起每 24 小时'], ['calendar_day', '按自然日，过零点重新算']] });
  if (r.windows.length > 1 && r.windows.some(w => w.pricing.type === 'steps') && !r.crossing) q.push({ field: 'crossing', ask: '停车跨过两个收费时段时，最后一个计费单位怎么算？',
    options: [['split', '到时段边界截断，立即按新价格计'], ['carry', '用完当前计费单位，再按新价格计']] });
  if (c.gap && !r.outside) q.push({ field: 'outside', ask: '有些时段牌子上没有写价格，这些时段收费吗？',
    options: [['free', '不收费'], ['unknown', '不清楚，到时提醒我']] });
  if (c.overlap) q.push({ field: null, ask: '有两个收费时段互相重叠。目前以排在前面的为准，请检查时段设置。', options: [] });
  return q;
}

// ---------- 核心：把停车过程展开成逐笔费用 ----------
// 返回 { charges:[{at, amount, list, label, capped}], unknownFrom }；at 时刻之后离场即产生该笔费用
function expand(r, entry, until, v) {
  const tz = r.timezone, charges = [];
  const isHol = d => v.holidays?.[d] ?? v.holidayUnknown ?? false;
  const hasH = r.windows.some(w => w.days.includes('H'));
  const applies = (w, day) => { const date = new Date(day).toISOString().slice(0, 10);
    return hasH && isHol(date) ? w.days.includes('H') : w.days.includes(new Date(day).getUTCDay()); };
  const find = t => { // 命中的时段实例：{w, i, start, end}
    const l = local(t, tz);
    for (let i = 0; i < r.windows.length; i++) { const w = r.windows[i], [a, b] = span(w);
      for (const d of [l.day, l.day - DAY * MIN]) if (applies(w, d)) {
        const s = instant(d, a, tz), e = instant(d, b, tz);
        if (t >= s && t < e) {
          // 排在前面的时段可能在途中开始，提前截断
          let end = e;
          for (let k = 0; k < i; k++) for (const dd of [l.day, l.day + DAY * MIN]) if (applies(r.windows[k], dd)) {
            const s2 = instant(dd, span(r.windows[k])[0], tz); if (s2 > t && s2 < end) end = s2; }
          return { w, i, start: s, end, whole: b - a === DAY };
        } } }
    return null;
  };
  const nextStart = t => { const l = local(t, tz); let best = Infinity;
    for (const w of r.windows) for (let k = 0; k < 9; k++) { const d = l.day + k * DAY * MIN;
      if (applies(w, d)) { const s = instant(d, span(w)[0], tz); if (s > t && s < best) best = s; } }
    return best; };

  const bill = entry + (v.freeMode === 'deduct' ? r.freeMinutes * MIN : 0);
  const rolling = r.dailyCap != null && v.capBasis === 'rolling_24h';
  const used = new Map();
  const push = (at, price, label, w) => {
    const list = cents(price); let amount = list;
    const lim = [];
    if (w.occ && w.cap != null) lim.push(['w' + w.i + '|' + w.occ, cents(w.cap)]);
    if (r.dailyCap != null) lim.push([rolling ? 'r' + Math.floor((at - bill) / (DAY * MIN)) : 'd' + local(at, tz).date, cents(r.dailyCap)]);
    for (const [k, c] of lim) amount = Math.min(amount, Math.max(0, c - (used.get(k) || 0)));
    for (const [k] of lim) used.set(k, (used.get(k) || 0) + amount);
    charges.push({ at, amount, list, label, capped: amount < list });
  };

  let t = bill, seg = null, guard = 0;
  while (t < until && guard++ < 20000) {
    const h = find(t);
    if (!h) {
      if (v.outside !== 'free') return { charges, unknownFrom: t };
      const n = nextStart(t); if (n === Infinity) break; t = n; seg = null; continue;
    }
    const cyc = rolling ? Math.floor((t - bill) / (DAY * MIN)) : 0;
    const p = h.w.pricing, label = h.w.label || `${h.w.from}–${h.w.to}`;
    const occ = h.whole ? local(t, tz).date : String(h.start);
    if (p.type === 'flat') {
      push(t, p.price, label, { i: h.i, occ, cap: h.w.cap });
      if (p.per === 'entry') break;
      t = h.end; seg = null; continue;
    }
    // 全天规则跨零点时连续计时；换时段或进入新的 24 小时周期则重新从第一档开始
    if (!seg || seg.i !== h.i || seg.cyc !== cyc || (!h.whole && seg.start !== h.start)) seg = { i: h.i, cyc, start: h.start, from: t };
    const el = (t - seg.from) / MIN;
    const st = p.steps.find(s => s.upTo == null || el < s.upTo - 1e-6);
    if (!st || st.price == null) return { charges, unknownFrom: t };
    push(t, st.price, label, { i: h.i, occ, cap: h.w.cap });
    let n = t + st.unit * MIN;
    if (st.upTo != null) n = Math.min(n, seg.from + st.upTo * MIN);
    if (rolling) n = Math.min(n, bill + (Math.floor((t - bill) / (DAY * MIN)) + 1) * DAY * MIN);
    if (v.crossing !== 'carry' && !h.whole) n = Math.min(n, h.end);
    t = n;
  }
  return { charges, unknownFrom: null };
}

function specialFor(r, entry, v) { // 入场时间符合的特价及其最晚离场时刻
  const l = local(entry, r.timezone);
  for (const s of r.specials || []) {
    const a = hm(s.entryFrom), b = hm(s.entryTo), hol = v.holidays?.[l.date] ?? v.holidayUnknown;
    if (!(s.days.includes(l.dow) || (hol && s.days.includes('H')))) continue;
    if (!(b >= a ? l.min >= a && l.min <= b : l.min >= a || l.min <= b)) continue;
    let by = Infinity;
    if (s.exitBy) { const early = b < a && l.min <= b; // 跨零点后才入场
      by = instant(l.day + (s.exitNextDay && !early ? DAY * MIN : 0), hm(s.exitBy), r.timezone); if (by <= entry) continue; }
    return { ...s, by };
  }
  return null;
}

function model(r, entry, until, v) {
  const x = expand(r, entry, until, v), sp = specialFor(r, entry, v), freeEnd = entry + r.freeMinutes * MIN;
  const at = t => {
    if (r.freeMinutes > 0 && t <= freeEnd) return { fee: 0, unknown: false, items: [], state: 'free' };
    if (sp && t <= sp.by) return { fee: cents(sp.price), unknown: false, items: [{ at: entry, amount: cents(sp.price), list: cents(sp.price), label: sp.label || '特价', capped: false }], state: 'special' };
    const items = x.charges.filter(c => c.at < t);
    return { fee: items.reduce((s, c) => s + c.amount, 0), items, unknown: x.unknownFrom != null && t > x.unknownFrom, state: items.at(-1)?.capped ? 'capped' : 'normal' };
  };
  const marks = [...(r.freeMinutes > 0 ? [freeEnd] : []), ...(sp && sp.by < Infinity ? [sp.by] : []), ...x.charges.map(c => c.at)];
  return { at, marks, unknownFrom: x.unknownFrom };
}

// 未知条款的所有组合
function variants(r, holidays) {
  let vs = [{ freeMode: r.freeMode, capBasis: r.capBasis, crossing: r.crossing, outside: r.outside, holidays }];
  const split = (cond, k, opts) => { if (cond) vs = vs.flatMap(v => opts.map(o => ({ ...v, [k]: o }))); };
  split(r.freeMinutes > 0 && !r.freeMode, 'freeMode', ['within', 'deduct']);
  split(r.dailyCap != null && !r.capBasis, 'capBasis', ['rolling_24h', 'calendar_day']);
  split(r.windows.length > 1 && !r.crossing, 'crossing', ['split', 'carry']);
  split([...r.windows, ...(r.specials || [])].some(w => w.days.includes('H')), 'holidayUnknown', [false, true]);
  return vs;
}

// 对外主接口。holidays: { 'YYYY-MM-DD': true|false }，用户确认过的日期
// 返回 { min, max, exact, atLeast, items, state, next:{at,min,max}|null, holidayMatters }
export function estimate(r, entry, now, { holidays = {} } = {}) {
  now = Math.max(now, entry);
  const ms = variants(r, holidays).map(v => ({ v, m: model(r, entry, now + 50 * 60 * MIN, v) }));
  const cur = ms.map(({ v, m }) => ({ v, ...m.at(now) }));
  const fees = cur.map(c => c.fee), min = Math.min(...fees), max = Math.max(...fees);
  const range = t => { const f = ms.map(({ m }) => m.at(t).fee); return [Math.min(...f), Math.max(...f)]; };
  let next = null;
  for (const at of [...new Set(ms.flatMap(({ m }) => m.marks))].filter(t => t >= now).sort((a, b) => a - b)) {
    const [a, b] = range(at + 1);
    if (a > min || b > max) { next = { at, min: a, max: b }; break; }
  }
  const pick = h => cur.filter(c => c.v.holidayUnknown === h).map(c => c.fee).join();
  const uk = ms.map(({ m }) => m.unknownFrom).filter(t => t != null);
  return { min, max, exact: min === max && !cur.some(c => c.unknown), atLeast: cur.some(c => c.unknown),
    unknownFrom: uk.length ? Math.min(...uk) : null,
    items: cur[0].items, state: cur[0].state, next, holidayMatters: cur.some(c => c.v.holidayUnknown) && pick(true) !== pick(false) };
}

// 费用阶梯：从入场到 until 的每次变化点，用于画图和预排本地通知
export function staircase(r, entry, until, { holidays = {} } = {}) {
  const ms = variants(r, holidays).map(v => model(r, entry, until + MIN, v));
  const at = t => { const f = ms.map(m => m.at(t).fee); return { min: Math.min(...f), max: Math.max(...f) }; };
  const pts = [{ at: entry, ...at(entry) }];
  for (const t of [...new Set(ms.flatMap(m => m.marks))].filter(t => t >= entry && t <= until).sort((x, y) => x - y)) {
    const p = at(t + 1), l = pts.at(-1);
    if (p.min !== l.min || p.max !== l.max) pts.push({ at: t, ...p });
  }
  return pts;
}

// 结账：离场时刻只知道一个区间时，两端费用不同就给范围
export function settle(r, entry, from, to, opt) {
  const a = estimate(r, entry, from ?? to, opt), b = estimate(r, entry, to, opt);
  return { ...b, min: Math.min(a.min, b.min), max: Math.max(a.max, b.max), exact: a.exact && b.exact && a.min === b.min, next: null };
}

// 挑选值得打扰用户的涨价提醒：首次收费、间隔不短于 30 分钟的涨价、以及明显的大幅跳价
export function planAlerts(pts, now, { lead = 10 * MIN, minGap = 30 * MIN, max = 20 } = {}) {
  const ups = pts.slice(1).map((p, i) => ({ ...p, from: pts[i], gap: p.at - pts[i].at, jump: p.max - pts[i].max })).filter(u => u.at > now);
  const js = ups.map(u => u.jump).sort((a, b) => a - b), mid = js[Math.floor(js.length / 2)] || 0;
  return ups.filter((u, i) => (i === 0 || u.gap >= minGap || u.jump > mid * 2) && u.at - lead > now)
    .slice(0, max).map(u => ({ fireAt: u.at - lead, at: u.at, min: u.min, max: u.max, fromMin: u.from.min, fromMax: u.from.max }));
}

// ---------- 美国联邦节假日 ----------
const iso = d => d.toISOString().slice(0, 10), ud = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const nth = (y, m, dow, n) => { const f = ud(y, m, 1); return ud(y, m, 1 + ((dow - f.getUTCDay() + 7) % 7) + (n - 1) * 7); };
export function usHolidays(y) { // 实际日期与补休日期都列出，因为各停车场采用的标准不同
  const fixed = [[y, 1, 1], [y, 6, 19], [y, 7, 4], [y, 11, 11], [y, 12, 25], [y + 1, 1, 1]].map(a => ud(...a));
  const may31 = ud(y, 5, 31), out = new Set([nth(y, 1, 1, 3), nth(y, 2, 1, 3), ud(y, 5, 31 - (may31.getUTCDay() + 6) % 7), nth(y, 9, 1, 1), nth(y, 10, 1, 2), nth(y, 11, 4, 4)].map(iso));
  for (const d of fixed) { out.add(iso(d)); const w = d.getUTCDay(); if (w === 6) out.add(iso(new Date(+d - 864e5))); if (w === 0) out.add(iso(new Date(+d + 864e5))); }
  return new Set([...out].filter(x => x.startsWith(y + '-')));
}
// 普通日子自动视为非节假日；遇到联邦节假日则保持未知，让用户确认该停车场是否执行
export function holidayDefaults(entry, until, tz, answers = {}) {
  const m = {};
  for (let t = entry - DAY * MIN; t <= until + DAY * MIN; t += DAY * MIN) { const d = local(t, tz).date; if (!usHolidays(+d.slice(0, 4)).has(d)) m[d] = false; }
  return { ...m, ...answers };
}

// ---------- 停车场匹配 ----------
export function meters(a, b) {
  const R = 6371e3, k = Math.PI / 180, dy = (b.lat - a.lat) * k, dx = (b.lng - a.lng) * k;
  const h = Math.sin(dy / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dx / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// 只有唯一且明显更近时才自动匹配；相邻或上下层停车场交给用户选
export function matchLot(pos, lots, radius = 120) {
  const acc = pos.acc ?? 30;
  const near = lots.filter(l => l.lat != null && l.lng != null).map(l => ({ lot: l, d: meters(pos, l) }))
    .filter(x => x.d <= radius + acc).sort((a, b) => a.d - b.d);
  if (!near.length) return { status: 'none', candidates: [] };
  const sure = near.length === 1 || near[1].d - near[0].d > Math.max(60, acc * 2);
  return { status: sure ? 'match' : 'ambiguous', lot: sure ? near[0].lot : null, candidates: near.map(x => x.lot) };
}

// ---------- 可信度 ----------
export function trust(lot, now) {
  const days = Math.floor((now - (lot.confirmedAt || 0)) / 864e5);
  if (lot.disputed) return { level: 'conflict', days, text: '有人反馈实付金额不符，请核对现场收费牌' };
  if (days > 180) return { level: 'stale', days, text: `已 ${days} 天无人确认，请核对现场收费牌` };
  return { level: 'ok', days, text: days < 1 ? '今天确认过' : `${days} 天前确认` };
}
