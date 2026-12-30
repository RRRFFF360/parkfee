// 让设备上的语言模型理解任意版式的收费牌；所有数字、算术和最终规则都由代码核对。
// 流程：layoutSign（文字→带编号价格的清单）→ 模型逐个价格回答一行 → readAnswer（严格解析+核对）→ compile（生成规则）→ decide（与固定规则互查）
import { readPrice, readDays, readDuration, _layout } from './parse.js';
import { estimate, validate } from './engine.js';
import { daysIn, labelSign, norm } from './label.js';
const { flatten, align, splitLine, geo, med, rejoin, tidy, ADDRESS } = _layout;
const H = 60, D = 1440, ALL = [0, 1, 2, 3, 4, 5, 6];

// 价格写在句子里的任何位置都拆出来：“$1.50 first hour”“Maximum $30 per day”“$2/hr”
let uid = 0;
function pull(l) {
  const t = l.text.trim().replace(/^(\d{1,3}\.\d\d)(?=\s+[A-Za-z])/, '$$$1').replace(/(^|\s)(\d{2})\s?[c¢](?=\s|$)/i, '$1$$0.$2').replace(/\$ (?=\d)/g, '$$'), m = [...t.matchAll(/\$\s?\d{1,4}(?:[.,]\d{2})?(?!\d)/g)]; if (!m.length || t.length >= 64) { // “3 hours free parking”
    const f = !m.length && t.length < 48 && /\bfree\b|\bno charge\b/i.exec(t), rest = f && t.replace(f[0], ' ').replace(/\bparking\b/i, ' ').replace(/\s+/g, ' ').trim(), d = rest && readDuration(rest); if (d?.to) { const own = 'in' + ++uid; return [{ ...l, own, text: rest }, { ...l, own, inline: true, text: 'FREE' }]; }
    return splitLine(l); }
  let rest = t; m.forEach(x => { rest = rest.replace(x[0], ' '); }); rest = rest.replace(/^\s*\/\s*|\s\/\s*(?=h|d|m)/i, ' per ').replace(/[.:_\-–—\s]+$/, '').replace(/^[.:_\-–—\s]+/, '').replace(/\s+/g, ' ').trim();
  if (!/[a-z0-9]/i.test(rest)) return m.length === 1 ? [{ ...l, text: m[0][0] }] : splitLine(l);
  const own = 'in' + ++uid; return [{ ...l, own, text: rest }, ...m.map(x => ({ ...l, own, inline: true, text: x[0] }))];
}
// ---------- 0. 并排挂着的几块牌子（工作日/周末、月租/临停）先分开，否则会串行 ----------
// 两栏入场条件有时被读成一行，连分隔处也会多出几个字母。只在上下都有两栏对应的标题、价格时拆开。
const CLOCK = '(?:1[0-2]|0?[1-9])(?::[0-5]\\d)?\\s*[ap]\\.?m';
const ENTRIES = new RegExp('^((?:in|enter|entry|arrive|arrival)\\s+(?:by|before)\\s*' + CLOCK + '\\.?)(?:[\\s|/]+|[a-z]{0,3})((?:enter\\s+)?after\\s*' + CLOCK + '\\b.*)$', 'i');
function splitSpecials(lines, priced) {
  const row = lines.find(l => !l.own && ENTRIES.test(l.text.trim())); if (!row) return null;
  const y = l => l.c[1] - row.c[1] - row.k * (l.c[0] - row.c[0]);
  const prices = priced.filter(p => !p.own && y(p) > 0 && y(p) < row.h * 5 && readPrice(p.text).v > 0).sort((a, b) => a.c[0] - b.c[0]);
  if (prices.length !== 2) return null;
  const [a, b] = prices, mid = (a.c[0] + b.c[0]) / 2;
  if (a.R[0] >= b.L[0] || row.L[0] > a.c[0] || row.R[0] < b.c[0] || Math.abs(y(a) - y(b)) > Math.min(a.h, b.h) * 0.6) return null;
  const sameSide = (l, p) => (l.c[0] < mid) === (p.c[0] < mid);
  const heads = lines.filter(l => y(l) < 0 && y(l) > -row.h * 3 && /\b(special|early bird|morning|evening|night)\b/i.test(l.text));
  if (!prices.every(p => heads.some(h => sameSide(h, p) && h.L[0] <= p.c[0] && h.R[0] >= p.c[0]))) return null;

  // 跨过分栏线的星期说明两边共用。各栏的续行（如 “UNTIL” 下方的 “12 MID”）与对应价格按行内价处理。
  const shared = l => !l.isP && !l.own && l.L[0] < mid && l.R[0] > mid && daysIn(norm(l.text));
  const terms = ENTRIES.exec(row.text.trim());
  return prices.map((p, i) => {
    const col = lines.filter(l => l !== row && l !== p && (sameSide(l, p) || shared(l)));
    const extra = col.filter(l => !l.isP && !l.own && y(l) > 0 && y(l) < y(p) && /[a-z]/i.test(l.text)).sort((a, b) => y(a) - y(b));
    const own = 'in' + ++uid;
    const text = [terms[i + 1], ...extra.map(l => l.text)].join(' ');
    return [...col.filter(l => !extra.includes(l)), { ...row, own, text }, { ...p, own, inline: true }];
  });
}
const LABEL = /\d\s*(h|m(?!onth))|\d\s*(-|to)\s*\d|\b(daily|monthly|enter|early|night|max|lost|car|vans?)\b/i;
function split(L, depth = 0) {
  const lines = L.map(x => Object.assign(x, { isP: !!(x.inline || (readPrice(x.text) && x.text.trim().length < 9)) })), priced = lines.filter(l => l.isP); if (priced.length < 2 || depth > 3) return [L];
  const specials = splitSpecials(lines, priced); if (specials) return specials;
  const core = lines.filter(l => l.isP || LABEL.test(l.text)).sort((a, b) => a.L[0] - b.L[0]), good = q => { const T = q.filter(l => !l.isP); return q.some(p => p.isP && T.some(t => t.L[0] < p.c[0] && Math.abs(t.c[1] - p.c[1]) < p.h * 4)); };
  let right = -Infinity, best = null;
  for (let i = 0; i < core.length; i++) { const x = core[i].L[0]; if (i && x - right > core[i].h * 0.35) { const mid = (x + right) / 2, a = core.filter(l => l.c[0] < mid), b = core.filter(l => l.c[0] >= mid);
      const span = q => q.filter(l => l.isP).map(l => l.c[1]), ya = span(a), yb = span(b), side = ya.length && yb.length && Math.min(...ya) <= Math.max(...yb) + 20 && Math.min(...yb) <= Math.max(...ya) + 20;
      if (side && good(a) && good(b) && (!best || x - right > best.gap)) best = { mid, gap: x - right }; }
    right = Math.max(right, core[i].R[0]); }
  if (!best) return [L];
  return [L.filter(l => l.c[0] < best.mid), L.filter(l => l.c[0] >= best.mid)].flatMap(q => split(q, depth + 1));
}
const prepare = input => flatten(rejoin(input.filter(l => l.text?.trim() && l.conf >= 0.4).flatMap(pull).map(geo)));
// how：价格对应左边的文字（最常见）、下方的文字，还是右边的文字。三种都试，选最说得通的
export function layoutSign(input, how = 'left') {
  const all = prepare(input), parts = (how === 'left' ? split(all) : [all]).map(q => layoutPart(q, how)).filter(Boolean); if (parts.length < 2) return parts[0] ?? null;
  const out = { prices: [], rows: [], cuts: [], text: '', address: null, raw: all.map(l => l.text).join('\n') };
  for (const q of parts) { const dr = out.rows.length, dp = out.prices.length; out.cuts.push(dr); q.prices.forEach(p => out.prices.push({ ...p, id: p.id + dp, row: p.row + dr })); out.rows.push(...q.rows); out.text += (out.text ? '\n--- another sign beside it\n' : '') + q.text.replace(/\[P(\d+)/g, (_, n) => `[P${+n + dp}`); out.address ??= q.address; }
  return out;
}
// ---------- 1. 版面：只靠位置关系把价格挂到左侧文字上，不判断文字含义 ----------
function layoutPart(part, how) {
  const lines = [...part].sort((a, b) => a.c[1] - b.c[1]);
  const decs = lines.filter(l => readPrice(l.text)?.dec).length, isP = l => { const p = readPrice(l.text); return p && (p.sure || p.digits <= 3 || decs > 1) ? p : null; };
  let prices = lines.filter(l => isP(l) && (readPrice(l.text).v !== 0 || /[a-z]|\$ ?0(\.00)?$/i.test(l.text))).map(l => { const p = readPrice(l.text); if (!p.dec && p.digits >= 4 && p.v >= 1000) return { ...l, p: { ...p, v: p.v / 100, small: true } }; if (!p.dec && p.v >= 100 && p.v < 1000 && decs < 2) return { ...l, p: { ...p, small: true } }; return { ...l, p: !p.dec && p.digits >= 3 && decs > 1 ? { ...p, v: p.v / 100 } : p }; }), texts = lines.filter(l => !isP(l) && l.text.length < 70 && (/\d/.test(l.text) || /[a-z]{2}/i.test(l.text)) && !/\d{3}[-. ]\d{4}|www\.|\.com\b/i.test(l.text));
  if (!prices.length) return null;
  const width = Math.max(...lines.map(l => l.R[0])) - Math.min(...lines.map(l => l.L[0])), cols = [], hang = new Map();
  for (const p of prices.filter(p => p.inline)) { const t = texts.find(q => q.own === p.own); if (t) hang.set(t, [...(hang.get(t) || []), p]); }
  for (const p of prices.filter(p => !p.inline).sort((a, b) => a.c[0] - b.c[0])) { const c = cols.find(c => Math.abs(med(c.map(q => q.c[0])) - p.c[0]) < Math.max(p.h * 2, width * 0.06)); c ? c.push(p) : cols.push([p]); }
  if (how !== 'left') { // 每个价格找正下方（或右边同一行）最近的说明，一段说明只用一次
    const used = new Set(); for (const p of prices.filter(p => !p.inline).sort((a, b) => a.c[1] - b.c[1])) { const near = texts.filter(t => !used.has(t) && !hang.has(t) && (how === 'below' ? t.c[1] > p.c[1] + p.h * 0.3 && t.c[1] < p.c[1] + p.h * 2.6 && t.L[0] < p.R[0] && t.R[0] > p.L[0] : t.L[0] > p.c[0] && Math.abs((t.c[1] - t.k * (t.c[0] - p.c[0])) - p.c[1]) < p.h * 0.6)).sort((a, b) => (how === 'below' ? a.c[1] - b.c[1] : a.L[0] - b.L[0]))[0]; if (near) { used.add(near); hang.set(near, [p]); } }
    if (!used.size) return null;
  }
  for (const c of how === 'left' ? cols : []) { c.sort((a, b) => a.c[1] - b.c[1]);
    // 价格和文字原本就在同一段里的，直接对应；其余按倾斜方向对齐
    const free = c.filter(p => { const t = p.own && texts.find(q => q.own === p.own); if (t) hang.set(t, [...(hang.get(t) || []), p]); return !t; });
    const left = texts.filter(t => t.L[0] < c[0].L[0] && t.R[0] < c[0].L[0] + c[0].h * 2 && !(hang.get(t) || []).some(p => c.includes(p)));
    left.forEach(t => { t.plain = !/\d/.test(t.text) && !readDuration(t.text); }); if (free.length && left.length) align(left, free).pairs?.forEach(([i, j]) => hang.set(left[i], [...(hang.get(left[i]) || []), free[j]])); }
  // 多列价格：把每列上方的表头写进标签里
  if (how === 'left' && cols.length > 1 && cols.every(c => c.length > 1)) for (const c of cols) { const x = med(c.map(p => p.c[0])), others = cols.filter(o => o !== c).map(o => med(o.map(p => p.c[0]))); const head = texts.filter(t => t.c[1] < c[0].c[1] - c[0].h * 0.5 && t.c[1] > c[0].c[1] - c[0].h * 6 && Math.abs(t.c[0] - x) < Math.min(...others.map(o => Math.abs(o - x))) * 0.5).map(t => t.text.trim()).join(' '); if (head) c.forEach(p => { p.head = head; }); }
  const X0 = Math.min(...lines.map(l => l.L[0])), fy = l => l.c[1] - l.k * (l.c[0] - X0);
  const placed = new Set([...hang.values()].flat()), items = [...texts.map(t => ({ y: fy(t), x: t.c[0], h: t.h, t, ps: hang.get(t) || [] })), ...prices.filter(p => !placed.has(p)).map(p => ({ y: fy(p), x: p.c[0], h: p.h, t: null, ps: [p] }))].sort((a, b) => a.y - b.y);
  // 同一水平线、没有价格的几块文字合成一行（多列表头）
  const rows = []; for (const it of items) { const l = rows.at(-1); if (l && (!l.ps.length || !it.ps.length) && l.parts.every(q => q.t) && it.t && Math.abs(l.y - it.y) < it.h * 0.5) { l.parts.push(it); l.ps = [...l.ps, ...it.ps]; } else rows.push({ ...it, parts: [it] }); }
  const list = [], out = rows.slice(0, 48).map(r => { const text = r.parts.sort((a, b) => a.x - b.x).map(q => q.t?.text.trim()).filter(Boolean).join(' | '), ps = r.ps.sort((a, b) => a.c[0] - b.c[0]).map(p => { list.push({ id: list.length + 1, ...p.p, text: p.text, head: p.head || '', row: 0 }); return list.at(-1); }); return { text, ps }; });
  out.forEach((r, i) => r.ps.forEach(p => { p.row = i; }));
  // 离价目很远的条款不给模型看，省时间也少干扰
  const first = Math.min(...list.map(p => p.row)), lastRow = Math.max(...list.map(p => p.row)), near = out.filter((_, i) => i >= first - 6 && i <= lastRow + 5);
  const money = p => (p.v === 0 ? 'FREE' : '$' + (p.v % 1 ? p.v.toFixed(2) : p.v));
  return { prices: list, rows: out.map(r => r.text), text: near.map(r => [r.text, ...r.ps.map(p => `[P${p.id} ${money(p)}${p.head ? ` under "${p.head}"` : ''}]`)].filter(Boolean).join('  ')).join('\n'), address: lines.find(l => ADDRESS.test(l.text.trim()))?.text.trim() || null, raw: lines.map(l => l.text).join('\n') };
}

// ---------- 2. 只有代码不认识的价格才问模型，而且只能从固定选项里选 ----------
export const INSTRUCTIONS = `You read parking rate signs. You are asked what one price on the sign is for. Answer with one digit only.
1 = any regular driver pays it once per visit
2 = any regular driver pays it once per day
3 = the most a regular driver pays per day
4 = a regular driver pays it again for every hour
5 = only for certain people, vehicles, events or services, or not a parking price
6 = cannot tell`;
const CHOICE = { 1: { kind: 'VISIT' }, 2: { kind: 'DAY' }, 3: { kind: 'MAX' }, 4: { kind: 'EACH', n: H }, 5: { kind: 'SKIP' } };
export const questionFor = (layout, u) => { const p = layout.prices.find(q => q.id === u.id); return `Sign:\n${layout.text}\n\nWhat is [P${u.id} ${p.v ? '$' + p.v : 'FREE'}] (${u.text}) for? One digit.`; };
export const readChoice = a => { const m = /^\D{0,20}([1-6])\b/.exec(String(a).trim()); return m ? CHOICE[m[1]] || null : null; };

// 能看照片的手机（iPhone 17 Pro 及同级以上）：模型对着照片，为每个价格从选项里选一个用途。
// 选项由代码按牌子上真实出现的时长和日期生成，模型没有机会照抄例子或编数字
export const SIGHT = 'You look at a photo of a parking rate sign. The prices on it are numbered in the list. For each number, find that price in the photo, read the words that belong to it, and choose what it is for.';
const say = m => (m % 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`), NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FIXED = [['the most a driver pays in one day', { kind: 'MAX' }], ['one flat price for the day or visit', { kind: 'DAY' }], ['only for limited hours, like early bird or evening', { kind: 'SPECIAL' }], ['not for regular drivers or not parking: monthly, weekly, lost ticket, disabled, oversize, tax', { kind: 'SKIP' }]];
export function choicesFor(layout) {
  if (!layout || !layout.prices.length || layout.prices.length > 16) return null;
  const times = layout.rows.map(t => { const x = norm(t), n = new Set(), d = readDuration(x); if (d) for (const v of [d.to, d.each, d.from]) if (v > 0) n.add(Math.round(v)); for (const m of x.matchAll(/(\d+(?:\.\d+)?) ?(min|h(?=ou?r|r)|day)/g)) n.add(Math.round(m[1] * (m[2] === 'min' ? 1 : m[2] === 'h' ? H : D))); if (!n.size && /\bhour/.test(x)) n.add(H); return [...n].filter(v => v <= D * 2); });
  const spans = new Map(); layout.rows.forEach(t => { const d = daysIn(norm(t))?.filter(x => x !== 'H'); if (d?.length && d.length < 7) spans.set([...d].sort().join(), [...d].sort()); });
  return layout.prices.flatMap(p => { const near = [...new Set([0, 1, -1, 2, -2].flatMap(k => times[p.row + k] ?? []))].slice(0, 6), opts = [...near.flatMap(n => [[`total for a stay of up to ${say(n)}`, { kind: 'UPTO', n }], [`charged again for every ${say(n)}`, { kind: 'EACH', n }], [`total for a stay longer than ${say(n)}`, { kind: 'OVER', n }]]), ...FIXED];
    return [{ name: `P${p.id}`, id: p.id, opts }, ...(spans.size ? [{ name: `P${p.id}_days`, id: p.id, opts: [['every day', { days: null }], ...[...spans.values()].map(d => [d.map(x => NAMES[x]).join(', '), { days: d }])] }] : [])]; });
}
// 逐个价格比较代码和模型的判断。措辞不同但算出来一样的（全天价/每日封顶）算一致
const KIND = { VISIT: 'DAY', MAX: 'DAY', CAPTO: 'DAY', CLOSE: 'DAY' }, kd = l => KIND[l.kind] ?? l.kind, dayKey = l => (l.days ?? ALL).filter(x => x !== 'H').slice().sort().join();
export function compareLabels(code, seen) {
  return seen.map(s => { const mine = code.filter(l => l.id === s.id), ok = mine.some(l => kd(l) === kd(s) && (kd(s) !== 'UPTO' && kd(s) !== 'EACH' && kd(s) !== 'OVER' || Math.abs(l.n - s.n) <= 1) && (s.kind === 'SKIP' || dayKey(l) === dayKey(s))); return { id: s.id, ok, mine: mine.map(l => l.kind + (l.n ? ' ' + l.n : '')).join('+') || '?', seen: s.kind + (s.n ? ' ' + s.n : '') + (s.days ? ' ' + s.days : '') }; });
}
// ---------- 3. 严格解析并核对 ----------
const UNIT = { MIN: 1, MINS: 1, MINUTE: 1, MINUTES: 1, HOUR: H, HOURS: H, HR: H, HRS: H, DAY: D, DAYS: D }, Q = '(\\d+(?:\\.\\d+)?)\\s*(MIN(?:UTE)?S?|H(?:OU)?RS?|DAYS?)', TT = '(\\d{1,2})(?::(\\d\\d))?\\s*(AM|PM)';
const tm = (h, m, ap) => String(+h % 12 + (ap === 'PM' ? 12 : 0)).padStart(2, '0') + ':' + (m || '00');
// 模型意思说对了、只是没按格式写：“DAILY MAX RATE”“EACH ADD'L HOUR”“LOST TICKET FEE”，换成规定写法再检查
const tidyAnswer = s => { const m = /^(\W*\[?P\d+\]?[:.)\s]*(?:\$[\d.]+\]?\s*)?)(.*)$/.exec(s); if (!m) return s; let x = m[2].replace(/\s*=.*$/, '').replace(/^\W+/, '').trim();
  if (/^(SKIP|SPECIAL|UPTO|OVER|CAPTO)\b/.test(x)) return m[1] + x;
  if (/\b(LOST|WEEKLY|MONTHLY|OVERSIZED?|HANDICAP\w*|DISABLED|VALIDATION|TAX|MOTORCYCLES?)\b/.test(x)) return m[1] + 'SKIP';
  x = x.replace(/^(UP TO|FIRST)\b/, 'UPTO').replace(/^(DAILY |DAY )?MAX(IMUM)?\b( DAILY)?( RATE| FEE| CHARGE)?/, 'MAX').replace(/^((DAILY|ALL[- ]DAY)( FLAT)?( RATE| FEE)?|FLAT DAILY RATE)\b/, 'DAY').replace(/^FLAT( RATE| FEE)?\b/, 'VISIT')
    .replace(/^(EACH|PER|EVERY)( ADD'?T?'?L| ADDITIONAL| EXTRA)?\s+/, 'EACH ').replace(/^EACH HALF[- ]HOUR\b/, 'EACH 30 MIN').replace(/^EACH (HOUR|HR|DAY)\b/, 'EACH 1 $1').replace(/^UPTO (HOUR|HR)\b/, 'UPTO 1 $1');
  return m[1] + x; };
export function readAnswer(answer, layout) {
  const labels = [], problems = [], seen = new Set(), bad = (id, why) => problems.push({ id, why });
  const nums = new Set(), all = tidy(layout.raw).replace(/½/g, ' 0.5 ').replace(/one\b/g, ' 1 ').replace(/two\b/g, ' 2 ').replace(/three\b/g, ' 3 '); for (const m of all.matchAll(/\d+(?:\.\d+)?/g)) nums.add(+m[0]); if (/half/.test(all)) nums.add(0.5);
  // 模型说的时长必须在牌子上找得到（允许 30 分钟=0.5 小时这类换算；1 是“每小时/每天”的默认值）
  const grounded = (n, u) => +n === 1 || nums.has(+n) || nums.has(n * u / H) || nums.has(n * u) || (u === D && nums.has(n * 24)) || (n * u === D);
  for (const raw of String(answer).toUpperCase().replace(/[–—]/g, '-').split(/\n+/)) {
    const m = /^\W*\[?P(\d+)\]?[:.)\s]*(?:\$[\d.]+\]?\s*)?([A-Z]+)\b(.*)$/.exec(tidyAnswer(raw.trim())); if (!m) continue;
    const id = +m[1], kind = m[2], p = layout.prices.find(q => q.id === id); let rest = m[3]; if (!p || seen.has(id)) continue; seen.add(id);
    const l = { id, v: p.v, kind }, on = /\bON\s+(.+)$/.exec(rest); if (on) { rest = rest.slice(0, on.index); const hol = /HOLIDAY/.test(on[1]), d = /EVERY|ALL DAYS|DAILY/.test(on[1]) ? { days: ALL } : readDays(on[1].toLowerCase()) || oneDay(on[1]); if (!d && !hol) { bad(id, 'days'); continue; } l.days = [...(d?.days || []), ...(hol ? ['H'] : [])]; }
    const q = new RegExp('^\\s*' + Q).exec(rest), af = new RegExp('\\bAFTER\\s*' + Q).exec(rest), num = x => { if (!grounded(+x[1], UNIT[x[2]])) { bad(id, `${x[1]} ${x[2]}`); return null; } return Math.round(+x[1] * UNIT[x[2]]); };
    if (kind === 'SKIP') { labels.push(l); continue; }
    if (['UPTO', 'OVER', 'EACH', 'CAPTO'].includes(kind)) { if (!q || !(l.n = num(q))) { if (!q) bad(id, 'length'); continue; } }
    else if (kind === 'SPECIAL') { const a = new RegExp(`IN\\s*${TT}\\s*-\\s*${TT}`).exec(rest), a1 = a || new RegExp(`IN\\s*(?:AFTER\\s*)?${TT}`).exec(rest), o = new RegExp(`OUT\\s*(?:BY\\s*)?(?:${TT}\\s*-\\s*)?${TT}`).exec(rest); if (!a1) { bad(id, 'hours'); continue; }
      const hours = [[a1[1]], ...(a ? [[a[4]]] : []), ...(o ? [[o[4]]] : [])].map(x => +x[0]); if (a && +a[4] === 11 && a[5] === '59') hours.splice(1, 1); if (hours.some(x => x !== 12 && !nums.has(x))) { bad(id, 'hours'); continue; }
      l.from = tm(a1[1], a1[2], a1[3]); l.to = a ? tm(a[4], a[5], a[6]) : '23:59'; l.out = o ? tm(o[4], o[5], o[6]) : null; }
    else if (!['MAX', 'DAY', 'VISIT'].includes(kind)) { bad(id, kind); continue; }
    if (af) { const n = num(af); if (!n) continue; l.after = n; }
    labels.push(l);
  }
  for (const p of layout.prices) if (!labels.some(l => l.id === p.id) && !problems.some(x => x.id === p.id)) bad(p.id, 'missing');
  return { labels, problems };
}
const oneDay = s => { const m = [...s.matchAll(/\b(SUN|MON|TUE|WED|THU|FRI|SAT)/g)].map(x => ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].indexOf(x[1])); return m.length ? { days: [...new Set(m)] } : null; };

// ---------- 4. 标签 → 收费规则（算术全部在这里） ----------
export function compile(labels, tz) {
  const use = labels.filter(l => l.kind !== 'SKIP'), fail = why => ({ ok: false, why }), specials = use.filter(l => l.kind === 'SPECIAL'), base = use.filter(l => l.kind !== 'SPECIAL');
  if (!base.length && !specials.length) return fail('no regular price');
  // 按适用日期分组；没写日期的价格归入所有组
  const keyOf = d => [...d].sort().join(), notes = [], groups = new Map(); for (const l of base) if (l.days && l.days.length < 7) groups.set(keyOf(l.days), l.days);
  const every = base.filter(l => !l.days || l.days.length >= 7); let sets = [...groups.values()].map(days => ({ days, list: base.filter(l => l.days && keyOf(l.days) === keyOf(days)) }));
  if (base.some(l => l.win)) { // 按时段计价：“6 AM–5 PM”“5 PM–6 AM”各算各的
    const kw = l => keyOf(l.days || ALL) + '/' + l.win.from + l.win.to, m = new Map(); for (const l of base) { if (!l.win) return fail('prices without hours'); m.set(kw(l), [...(m.get(kw(l)) || []), l]); } sets = [...m.values()].map(list => ({ days: list[0].days || ALL, win: list[0].win, list }));
    const ds = [...new Set(sets.map(s => keyOf(s.days)))].map(k => k.split(',')); if (ds.some((a, i) => ds.some((b, j) => j > i && a.some(x => b.includes(x))))) return fail('days overlap');
  } else if (!sets.length) sets = [{ days: ALL, list: every }];
  else { const rest = ALL.filter(d => !sets.some(s => s.days.includes(d))), ladder = every.filter(l => l.kind !== 'MAX'); if (ladder.length && rest.length) sets.push({ days: rest, list: every }); else if (ladder.length) return fail('days overlap'); if (every.length) sets.forEach(s => { if (s.list !== every && !s.list.some(l => l.kind === 'MAX')) s.list = [...s.list, ...every.filter(l => l.kind === 'MAX')]; }); }
  const used = sets.flatMap(s => s.days); if (!base.some(l => l.win) && new Set(used).size !== used.length) return fail('days overlap');
  const windows = [], caps = new Set();
  for (const { days, list, win } of sets) {
    if (!list.length) { notes.push({ regular: true }); windows.push({ label: '', days, from: '00:00', to: '24:00', cap: null, pricing: { type: 'steps', steps: [{ upTo: null, unit: 60, price: null, unknown: true }] } }); caps.add(null); continue; }
    for (const c of list.filter(l => l.kind === 'CLOSE')) { const f = list.find(l => l.kind === 'UPTO' && l.n >= D && l.v >= c.v); if (f) notes.push({ close: c.v }); else list.push({ ...c, kind: 'UPTO', n: D }); }
    const of = k => list.filter(l => l.kind === k), w = pricing => windows.push({ label: '', days, from: win?.from ?? '00:00', to: win?.to ?? '24:00', cap: null, pricing }), max = of('MAX');
    if (new Set(max.map(l => l.v)).size > 1) return fail('two maximums'); const flat = [...of('DAY'), ...of('VISIT')], up = of('UPTO').sort((a, b) => a.n - b.n), over = of('OVER').sort((a, b) => a.n - b.n), each = of('EACH');
    if (flat.length) { // “每小时 $5，全天 $20”里的全天价等于封顶
      if (flat.length > 1) return fail('two flat prices'); if (!up.length && !over.length && !each.length) { w({ type: 'flat', price: flat[0].v, per: win || flat[0].kind === 'DAY' ? 'window' : 'entry' }); caps.add(null); continue; }
      if (max.length || flat[0].kind !== 'DAY') return fail('flat and hourly'); max.push({ ...flat[0], after: null }); }
    const steps = []; let t = 0, sum = 0; const to = (end, total) => { if (end <= t || total < sum - 1e-9) return false; steps.push({ upTo: end, unit: end - t, price: +(total - sum).toFixed(2) }); t = end; sum = total; return true; };
    for (const u of up) if (!to(u.n, u.v)) return fail('prices go down');
    const mid = over.filter(o => o.n < D), far = [...over.filter(o => o.n >= D).map(o => ({ v: o.v, n: D, after: o.n })), ...each.filter(e => e.after)], lead = each.filter(e => e.until), near = each.filter(e => !e.after && !e.until); if (lead.length > 1) return fail('two prices for the same stay');
    for (const l of lead) while (t < l.until) if (!to(Math.min(l.until, t + l.n), sum + l.v)) return fail('gap');
    if (mid.length > 1 || near.length > 1 || far.length > 1) return fail('two prices for the same stay');
    if (mid.length) { if (Math.abs(mid[0].n - t) > (t >= H && mid[0].n > t ? H : 1) && !(t === 0 && near.length)) return fail('gap'); if (t && !to(D, mid[0].v)) return fail('prices go down'); if (!t) { const n = near.pop(), k = mid[0].n; while (t < k) if (!to(Math.min(k, t + n.n), sum + n.v)) return fail('gap'); if (!to(D, mid[0].v)) return fail('prices go down'); } }
    if (near[0]?.more && !t) return fail('the first price is missing');
    const cap = max[0]; let tail = near[0] || null;
    for (const c of of('CAPTO').sort((a, b) => a.n - b.n)) { if (!tail) return fail('cap without a rate'); while (t < c.n && sum + tail.v < c.v) if (!to(t + tail.n, sum + tail.v)) return fail('gap'); if (t < c.n && !to(c.n, c.v)) return fail('two caps'); }
    if (of('CAPTO').length && cap && t < D) { if (!to(D, cap.v)) return fail('two caps'); tail = null; }
    if (cap?.after && cap.after < D && tail) { while (t < cap.after) if (!to(Math.min(cap.after, t + tail.n), Math.min(cap.v, sum + tail.v))) return fail('gap'); if (cap.v > sum && !to(D, cap.v)) return fail('gap'); tail = null; }
    if (far.length) { const f = far[0]; if (tail) while (t < f.after) { if (!to(Math.min(f.after, t + tail.n), sum + tail.v) || steps.length > 200) return fail('gap'); } if (Math.abs(f.after - t) > 1) return fail('gap'); tail = f; }
    if (tail) steps.push({ upTo: null, unit: tail.n, price: tail.v }); else if (cap && t >= D) steps.push({ upTo: null, unit: D, price: 0 });
    else if (cap && t < D && cap.v >= sum) { if (cap.v > sum) to(D, cap.v); else to(D, sum); }
    if (!steps.length) { if (cap) { w({ type: 'flat', price: cap.v, per: 'window' }); caps.add(null); continue; } return fail('no steps'); }
    w({ type: 'steps', steps }); caps.add(cap ? cap.v : null);
  }
  // 各组封顶不同：无法放进统一的每日封顶，改为写进每个时段
  let dailyCap = null; if (caps.size === 1 && !base.some(l => l.win)) dailyCap = [...caps][0]; else windows.forEach((x, i) => { const m = sets[i].list.find(l => l.kind === 'MAX'); if (m) x.cap = m.v; });
  const r = { currency: 'USD', timezone: tz, freeMinutes: 0, freeMode: null, windows, crossing: windows.length > 1 ? 'carry' : null, outside: null, dailyCap, capBasis: null,
    specials: specials.map(s => ({ label: +s.from.slice(0, 2) < 12 && (s.to < '13:00') ? 'Early bird' : 'Evening', days: s.days || ALL, entryFrom: s.from, entryTo: s.to, exitBy: s.out, exitNextDay: !!s.out && s.out <= s.from, price: s.v })) };
  return validate(r).length ? fail(validate(r)[0]) : { ok: true, rules: r, notes };
}

// ---------- 5. 两种独立读法互查 ----------
const SAMPLE = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 20, 24];
export function firstDifference(a, b, now = Date.UTC(2026, 5, 3, 18)) { // 周三与周六、上午 11 点入场
  for (const day of [0, 3]) { const t = now + day * D * 6e4; for (const h of SAMPLE) { const x = estimate(a, t, t + h * 36e5), y = estimate(b, t, t + h * 36e5); if (x.min !== y.min || x.max !== y.max || x.atLeast !== y.atLeast) return { hours: h, weekend: day === 3, a: x, b: y }; } }
  return null;
}
export function understand(answer, layout, tz) {
  const { labels, problems } = readAnswer(answer, layout); if (problems.length) return { ok: false, labels, why: problems.map(p => `P${p.id}: ${p.why}`).join('; ') };
  return { labels, ...compile(labels, tz) };
}
// main: 逐价判断的结果；fixed: parseBest() 的整牌读法。两种读法一致、且没有不认识的价格时才算确定
export function decide(main, fixed) {
  const f = fixed?.ok && !fixed.windows.some(w => w.pricing.steps?.some(s => s.price === null)) ? { currency: fixed.currency, timezone: fixed.timezone, freeMinutes: 0, freeMode: null, windows: fixed.windows, crossing: fixed.crossing, outside: fixed.outside, dailyCap: fixed.dailyCap, capBasis: fixed.capBasis, specials: fixed.specials } : null;
  if (main?.ok) { const diff = f ? firstDifference(main.rules, f) : null; return { rules: main.rules, alt: diff && fixed.agree ? f : null, sure: !!f && !diff && !main.doubt && !main.notes?.length && main.rules.specials.length >= f.specials.length, source: f && !diff ? 'both' : 'labels', diff: diff && fixed.agree ? diff : null }; }
  return { rules: f, alt: null, sure: false, source: f ? 'whole' : null, diff: null };
}
// 没有计入的价格，用牌子上的原文告诉用户
export const ignored = (labels, layout) => labels.filter(l => l.kind === 'SKIP').map(l => { const p = layout.prices.find(q => q.id === l.id), a = layout.rows[p.row] || '', b = a.length < 12 && p.row && !layout.prices.some(q => q.row === p.row - 1) ? layout.rows[p.row - 1] + ' ' : ''; return `${(b + a).trim() || '?'} ${p.v ? '$' + (p.v % 1 ? p.v.toFixed(2) : p.v) : 'free'}`; });
// 价目中间有一行写了时长却没有价格：多半漏读了一个价格
const gaps = lay => { const has = lay.rows.map((_, i) => lay.prices.some(p => p.row === i)), a = has.indexOf(true), b = has.lastIndexOf(true); return lay.rows.some((t, i) => i > a && i < b && !has[i] && t.length < 24 && has[i - 1] && has[i + 1] && /^\W*(up to |first |[\d.]+ ?(-|to) ?)?[\d.½]+ ?(min|h(ou)?rs?)/i.test(t)); };
// 完整流程。ask(instructions, prompt) 返回模型的文字回答；没有模型时传 null，其余照常
export async function readSign(passes, tz, { ask, look, parse, lang }) {
  const fixed = parse(passes, tz, { lang }), log = []; let main = null, layout = null, error = '';
  // 两遍都读，挑更完整的一遍
  const tries = passes.flatMap(p => ['left', 'below', 'right'].map(how => [p, how])).map(([lines, how]) => { const lay = layoutSign(lines, how); if (!lay) return null; const got = labelSign(lay), c = compile(got.labels, tz); return { lay, ...got, score: (c.ok ? 100 : 0) - got.unknown.length * 2 - got.labels.filter(l => l.small).length * 2 + got.labels.filter(l => l.kind !== 'SKIP').length * 2 - (how === 'left' ? 0 : 1) - (got.labels.every(l => ['SKIP', 'MAX'].includes(l.kind)) ? 60 : 0) }; }).filter(Boolean).sort((a, b) => b.score - a.score);
  for (const { lay, labels, unknown } of tries) { const left = [], guessed = [];
    if (unknown.length <= 4) for (const u of unknown) {
      let c = null; if (ask && !error) try { const a = await ask(INSTRUCTIONS, questionFor(lay, u)); c = readChoice(a); log.push(`P${u.id}: ${String(a).trim().slice(0, 60)}`); } catch (e) { error = String(e?.message || e); }
      if (c) { const p = lay.prices.find(q => q.id === u.id); labels.push({ id: u.id, v: p.v, ...c }); guessed.push(u); } else left.push(u);
    } else left.push(...unknown);
    const got = { labels, unknown: left, guessed, doubt: left.length + guessed.length > 0 || labels.some(l => l.small) || gaps(lay), ...compile(labels, tz) };
    if (!main || (got.ok && !main.ok)) { main = got; layout = lay; } if (main.ok) break;
  }
  const got = { ...decide(main, fixed), main, fixed, layout, log, error, saw: false }, qs = look && !got.sure ? choicesFor(layout) : null;
  if (qs) try {
    const a = await look(SIGHT, `Prices found on the sign:\n${layout.text}`, qs.map(q => ({ name: q.name, choices: q.opts.map(o => o[0]) }))), seen = [];
    for (const q of qs) { const o = q.opts.find(x => x[0] === a[q.name]); if (!o) continue; let l = seen.find(x => x.id === q.id); if (!l) seen.push(l = { id: q.id, v: layout.prices.find(p => p.id === q.id).v }); Object.assign(l, o[1]); if (l.days === null) delete l.days; }
    const cmp = compareLabels(main?.labels ?? [], seen), same = cmp.filter(x => x.ok).length; got.saw = seen.length > 0; log.push(`photo agrees ${same}/${layout.prices.length}`, ...cmp.map(x => `P${x.id} code ${x.mine} | photo ${x.seen}${x.ok ? '' : '  <-- differs'}`));
    if (main?.ok) { if (same === layout.prices.length && !main.notes.length && !main.unknown.length && !main.guessed.length) { got.sure = true; got.alt = got.diff = null; got.source = 'photo+labels'; } }
    else { const v = compile(seen.filter(l => l.kind !== 'SPECIAL').concat((main?.labels ?? []).filter(l => l.kind === 'SPECIAL')), tz); if (v.ok) { got.diff = got.rules && firstDifference(v.rules, got.rules); got.alt = got.diff ? got.rules : null; got.rules = v.rules; got.source = 'photo'; } else log.push(`photo rejected: ${v.why}`); }
  } catch (e) { got.lookError = String(e?.message || e); }
  return got;
}
