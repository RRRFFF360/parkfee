// 不用 AI：把文字识别得到的文字行和位置，用固定规则解析成收费标准。
// 输入 lines: [{text, conf, box:[左上,右上,右下,左下]}]，坐标为像素（或任意等比坐标）
// 原则与 AI 版相同：读不准的不猜，写进 unclear 让用户核对；完全对不上就返回 ok:false
const H = 60, D = 1440, ALL = [0, 1, 2, 3, 4, 5, 6];
const L = (lang, en, zh) => (lang === 'zh' ? zh : en);

// ---------- 文字整理 ----------
const tidy = s => s.replace(/[–—−~]/g, '-').replace(/[’‘`]/g, "'").replace(/(\d)[oO](?=\d|\b)/g, '$10').replace(/\b[oO](?=\s*-\s*\d)/g, '0').replace(/([a-z])(\d)/gi, '$1 $2').replace(/(\d)([a-z])/gi, '$1 $2').replace(/([a-z)])(\()/gi, '$1 $2')
  .replace(/\s+/g, ' ').trim().toLowerCase()
  .replace(/\bo[vyuw][a-z]{0,2}r?\b(?=\s*\d)/g, 'over').replace(/\bh[a-z]urs?\b/g, 'hours').replace(/\bmin[a-z]t?[ae]s\b/g, 'minutes').replace(/(\d) t[e0n] (?=\d)/g, '$1 to ').replace(/\b0[. ](?=\d\d ?min)/g, '0-').replace(/\b1 ?\/ ?2(?= ?h)/g, '½').replace(/(\d) [.] ?(?=\d)/g, '$1 - ').replace(/(\d)\s*\.{2,}.*$/, '$1');
const UN = { min: 1, mins: 1, minute: 1, minutes: 1, m: 1, h: H, hr: H, hrs: H, hour: H, hours: H, day: D, days: D };
const U = '(minutes?|mins?|hours?|hrs?|days?)\\b\\.?', N = '(\\d+(?:\\.\\d+)?|½)';
const val = (n, u) => Math.round((n === '½' ? 0.5 : +n) * UN[u]);

// 从一行文字里读出时长：{from,to} 累计区间 | {each} 每单位 | {max} 封顶
export function readDuration(raw) {
  const s = tidy(raw).replace(/\bto(?=\d)/g, 'to ').replace(/\bover(?=\d)/g, 'over '), each = /\b(each|every|per|add'?l|additional)\b|fraction/.test(s); let m;
  if (/\b(daily|24 ?h(ou)?rs?|day)\s*(max|maximum)\b|\b(max|maximum)\b.*\b(daily|day|24)\b|^max(imum)?\b/.test(s)) return { max: true };
  if ((m = new RegExp(`${N}\\s*(?:${U})?\\s*(?:-|to)\\s*${N}\\s*${U}`).exec(s))) { const u = m[4]; return { from: val(m[1], m[2] || u), to: val(m[3], u) }; }
  if ((m = new RegExp(`(?:over|after|more than)\\s*${N}\\s*${U}`).exec(s)) || (m = new RegExp(`${N}\\s*${U}\\s*(?:\\+|or more|and over|and up)`).exec(s)) || (m = new RegExp(`${N}\\s*\\+\\s*${U}`).exec(s))) return { from: val(m[1], m[2]), to: null, each };
  if ((m = new RegExp(`(?:up ?to|first|less than|under)\\s*(?:${N}\\s*)?${U}`).exec(s))) return { from: 0, to: val(m[1] || 1, m[2]) };
  if ((m = new RegExp(`${N}\\s*${U}\\s*(?:or less|or under|and under)`).exec(s))) return { from: 0, to: val(m[1], m[2]) };
  if (each && (m = new RegExp(`(?:${N}\\s*)?${U}`).exec(s))) return { each: val(m[1] || 1, m[2]), more: /add'?l|additional|thereafter/.test(s) };
  if (!each && (m = new RegExp(`^${N}\\s*${U}\\W*$`).exec(s))) return { from: null, to: val(m[1], m[2]) }; // 只写“2 Hours”，按累计时长理解
  if (/\bhourly\b/.test(s)) return { each: H, more: false };
  if (/\ball day\b/.test(s)) return { from: 0, to: D };
  return null;
}
// 一段文字里的价格：{v 金额, sure} ；3500 这类漏掉小数点的先标记，稍后与同列比对
export function readPrice(raw) {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (/^(free|no charge|complimentary)$/i.test(s)) return { v: 0, sure: true };
  const m = /^([$S]?)\s*(\d{1,4})(?:[.,]\s?(\d{2}))?$/.exec(s.replace(/[oO](?=\d|$)/g, '0')); if (!m) return null;
  const v = +(m[2] + (m[3] ? '.' + m[3] : '')); return { v, sure: !!m[1] || !!m[3], dec: !!m[3], digits: m[2].length, alt: !m[1] && !m[3] && /^[58]\d{1,2}$/.test(m[2]) ? +m[2].slice(1) : null };
}
const DAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
export function readDays(raw) {
  const s = raw.toLowerCase().replace(/[–—]/g, '-'), m = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?\s*(?:-|to|thru|through)\s*(sun|mon|tue|wed|thu|fri|sat)/.exec(s);
  if (m) { const out = []; for (let d = DAY[m[1]]; ; d = (d + 1) % 7) { out.push(d); if (d === DAY[m[2]]) break; } return { days: out, exact: true }; }
  if (/\bweekdays?\b/.test(s)) return { days: [1, 2, 3, 4, 5], exact: false }; if (/\bweekends?\b/.test(s)) return { days: [0, 6], exact: false };
  return null;
}
function clockTime(h, m, ap) { h = +h % 12 + (/^p/i.test(ap) ? 12 : 0); return String(h).padStart(2, '0') + ':' + (m || '00'); }

// ---------- 版面 ----------
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const geo = l => { const [a, b, c, d] = l.box, L0 = mid(a, d), R0 = mid(b, c); return { ...l, L: L0, R: R0, c: mid(L0, R0), h: Math.hypot(a[0] - d[0], a[1] - d[1]), w: R0[0] - L0[0], k: (R0[1] - L0[1]) / Math.max(1, R0[0] - L0[0]) }; };
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

// 价格与文字印在同一行、被识别成一段时，拆成左右两段
let sid = 0;
function splitLine(l) {
  // “$3 per 20 minutes”：价格写在前面，换成左边时长、右边价格的统一形式
  const f0 = /^(\$\s?\d{1,3}(?:[.,]\d{2})?)(?:\s*\/\s*|\s+(?:for\s+)?)((?:per|each|every|daily|max|all day|hour|hr|\d).*)$/i.exec(l.text.trim());
  if (f0) { const own = ++sid, [a, b, c, d] = l.box, m1 = mid(a, b), m2 = mid(d, c), t = /^(hour|hr)/i.test(f0[2]) || /^\s*\$\s?[\d.]+\s*\//.test(l.text) ? 'per ' + f0[2] : f0[2]; return [{ ...l, own, text: t, box: [a, m1, m2, d] }, { ...l, own, text: f0[1], box: [m1, b, c, m2] }]; }
  const m = /^(.*?[a-z)\]:.])[\s.:]*(\$\s?\d{1,4}(?:[.,]\d{2})?|(?<![\d$])\d{1,3}\.\d{2}|(?<=(?:hours?|hrs?|minutes?|mins?|days?|less|more|max|maximum)\.?\s*)[S58]?\d{1,3}|free|no charge)\s*$/i.exec(l.text.trim()); if (!m || !m[1].trim() || (/^[S58]?\d{1,3}$/.test(m[2].trim()) && !/\d|max|each|every|per|first|daily/i.test(m[1]))) return [l];
  const f = m[1].length / l.text.length, [a, b, c, d] = l.box, at = (p, q) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  const own = ++sid; return [{ ...l, own, text: m[1], box: [a, at(a, b), at(d, c), d] }, { ...l, own, text: m[2], box: [at(a, b), b, c, at(d, c)] }];
}
// 透视：同一块牌子上的文字行都指向同一个消失点，所以“倾斜度”与“在参考竖线处的高度”严格成线性关系。
// 用所有文字一起拟合（越长的行越可信），比逐行估计倾斜稳得多
function flatten(lines) {
  let use = lines.filter(l => l.w > l.h * 2 && Math.abs(l.k) < 0.7); if (use.length < 3) return lines;
  const X = med(use.map(l => l.c[0])), top = Math.max(...use.map(l => l.w)); let a = 0, b = 0;
  const kOf = l => { const d = 1 + b * (l.c[0] - X); return d > 0.3 ? (a + b * l.c[1]) / d : l.k; };
  const wt = l => Math.min(l.w, top * 0.6) ** 2;
  for (let pass = 0; pass < 12; pass++) {
    const at = l => l.c[1] - (pass ? kOf(l) : l.k) * (l.c[0] - X), S = use.map(at); let W = 0, Y = 0, K = 0; use.forEach((l, i) => { const w = wt(l); W += w; Y += w * S[i]; K += w * l.k; }); Y /= W; K /= W;
    let n = 0, d = 0; use.forEach((l, i) => { const w = wt(l); n += w * (S[i] - Y) * (l.k - K); d += w * (S[i] - Y) ** 2; }); b = d > 0 ? n / d : 0; a = K - b * Y;
    if (pass % 4 === 3) { const res = use.map(l => Math.abs(l.k - kOf(l))), lim = Math.max(0.03, med(res) * 3), keep = use.filter((_, i) => res[i] <= lim); if (keep.length >= 3) use = keep; }
  }
  return lines.map(l => ({ ...l, k: kOf(l) }));
}
// 按顺序把价格配给左侧的时长；沿文字自身的倾斜方向延伸，允许某些行缺失
function align(rows, prices) {
  const pred = (r, p) => r.R[1] + r.k * (p.L[0] - r.R[0]), gap = prices.length > 1 ? med(prices.slice(1).map((p, i) => p.c[1] - prices[i].c[1])) : prices[0].h * 1.5;
  let best = { cost: Infinity };
  const run = shift => {
    const n = rows.length, m = prices.length, skip = gap * 0.75, rs = r => (r.plain ? gap * 0.25 : skip), ps = p => (p.p?.v > 200 ? gap * 0.25 : skip), C = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => rows.slice(0, i).reduce((s, r) => s + rs(r), 0) + prices.slice(0, j).reduce((s, p) => s + ps(p), 0))), B = C.map(r => r.map(() => 0));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const e = Math.abs(pred(rows[i - 1], prices[j - 1]) + shift - prices[j - 1].c[1]) + (rows[i - 1].plain ? gap * 0.5 : 0), o = [C[i - 1][j - 1] + (e < gap * 0.8 ? e : 1e6), C[i - 1][j] + rs(rows[i - 1]), C[i][j - 1] + ps(prices[j - 1])], k = o.indexOf(Math.min(...o)); C[i][j] = o[k]; B[i][j] = k; }
    const pairs = []; let i = n, j = m; while (i && j) { const k = B[i][j]; if (k === 0) { pairs.unshift([i - 1, j - 1]); i--; j--; } else if (k === 1) i--; else j--; }
    const cost = C[n][m] + Math.abs(shift) * 1.2; if (cost < best.cost - 1e-6) best = { cost, pairs, shift };
  };
  for (let s = -8; s <= 8; s++) run(s * gap * 0.1);
  return { ...best, gap };
}

// 封顶、每增加一段这类行没有配到价格
const left0 = (rows, table) => rows.some(r => (r.d.max || r.d.each) && !/fraction|thereof/i.test(r.text) && !table.some(c => c.got.some(g => g.row === r || g.row.box === r.box)));
const GROUP = /\b(lost|resident|local|hotel|lodger|guest|member|reward|employee|staff|student|validat|valet|motorcycle|oversize|bus|monthly|permit|electric|ev charg)/i;
function parseTable(lines, tz, lang) {
  const full = lines.map(l => l.text).join('\n'), flat = tidy(full), unclear = [], note = (en, zh) => { const s = L(lang, en, zh); if (!unclear.includes(s)) unclear.push(s); };
  const fail = () => ({ ok: false, isSign: /park|rate|hour|min/i.test(flat) && /\d/.test(flat), text: full, unclear, windows: [], specials: [], freeMinutes: 0 });

  // 1. 时长行（排除特定人群）与价格
  const rows = [], groups = []; let maxRow = null;
  for (const l of lines) {
    const p = readPrice(l.text); if (p) continue;
    if (/subject|receive|recelve|liab|contract/i.test(l.text)) continue; // 条款说明，不是价目
    const isGroup = GROUP.test(l.text), d = l.text.length < 48 ? readDuration(l.text) : null;
    if (d && !isGroup) { const r = { ...l, d }; if (d.max) maxRow = r; rows.push(r); } else if (isGroup && l.text.length < 32) groups.push({ ...l, d: { group: true } });
  }
  let prices = lines.map(l => ({ ...l, p: readPrice(l.text) })).filter(l => l.p);
  // 只按星期给一口价：“Mon-Fri $8 / Sat-Sun $15”
  if (prices.length && rows.every(q => q.d.from === 0 && q.d.to === D)) {
    const hs = lines.map(l => ({ ...l, dy: l.text.length < 24 ? readDays(l.text) : null })).filter(l => l.dy), wins = hs.map(h => { const c = prices.filter(p => p.L[0] > h.L[0]).map(p => ({ p, e: Math.abs(h.R[1] + h.k * (p.L[0] - h.R[0]) - p.c[1]) })).sort((x, y) => x.e - y.e)[0]; return c && c.e < h.h && c.p.p.sure ? { label: '', days: h.dy.days, from: '00:00', to: '24:00', cap: null, pricing: { type: 'flat', price: c.p.p.v, per: 'window' } } : null; });
    if (wins.length && wins.every(Boolean) && new Set(wins.flatMap(w => w.days)).size === wins.flatMap(w => w.days).length) { note('Treated as a flat price per calendar day', '按每个自然日一口价处理，请确认'); return { ok: true, isSign: true, name: null, address: null, text: full, currency: 'USD', timezone: tz, freeMinutes: 0, freeMode: null, windows: wins, crossing: null, outside: null, dailyCap: null, capBasis: null, specials: [], unclear, complete: prices.length === wins.length }; }
  }
  if (!rows.length || !prices.length) return fail();
  // 漏掉小数点：同列其他价格都带两位小数，且四位数以 00/50 之类结尾
  const decs = prices.filter(p => p.p.dec).length;
  prices.forEach(p => { if (!p.p.dec && p.p.digits >= 3 && decs >= 2) { const v = p.p.v / 100; note(`Read “${p.text}” as $${v.toFixed(2)}`, `“${p.text}”按 $${v.toFixed(2)} 处理，小数点没读到`); p.p = { ...p.p, v, sure: true, fixed: true }; } });
  // 与价格印在同一行的文字读不懂时，这个价格不能配给别的行，否则会把“免费”配错地方
  const orphan = prices.filter(p => p.own && ![...rows, ...groups].some(q => q.own === p.own));
  orphan.forEach(p => note(`Couldn’t read what “${p.text}” applies to`, `“${p.text}”对应的时长没读清，没有采用`)); prices = prices.filter(p => !orphan.includes(p));
  const dollar = prices.some(p => /\$/.test(p.text)), odd = prices.filter(p => (p.p.v > 200 || (!p.p.sure && p.p.v >= 100)) && !(dollar && p.p.alt != null)); odd.forEach(p => note(`Couldn’t trust the price “${p.text}”`, `价格“${p.text}”可能读错，没有采用`));
  prices = prices.filter(p => !odd.includes(p));
  if (!prices.length) return fail();

  // 2. 价格分列：平日 / 周末等
  const cols = [], width = Math.max(...lines.map(l => l.R[0])) - Math.min(...lines.map(l => l.L[0]));
  for (const p of [...prices].sort((a, b) => a.c[0] - b.c[0])) { const c = cols.find(c => Math.abs(med(c.map(q => q.c[0])) - p.c[0]) < Math.max(p.h * 2, width * 0.06)); c ? c.push(p) : cols.push([p]); }
  cols.forEach(c => c.sort((a, b) => a.c[1] - b.c[1]));
  const labels = [...rows, ...groups].sort((a, b) => a.c[1] - b.c[1]), heads = lines.map(l => ({ ...l, days: l.text.length < 24 ? readDays(l.text) : null })).filter(l => l.days);
  const used = cols.filter(c => c.length > 1 || cols.length === 1 || cols.every(x => x.length === 1));

  const table = used.map(c => {
    const a = align(labels.filter(r => r.L[0] < c[0].L[0]), c), left = labels.filter(r => r.L[0] < c[0].L[0]), got = [];
    a.pairs?.forEach(([i, j]) => got.push({ row: left[i], price: c[j].p, i }));
    // “$”常被误读成 5 或 8：同列其他价格都带 $，而这个数字放不进递增的价目，去掉首位却正好放得下
    if (dollar) { const t = got.filter(g => g.row.d.to != null && !g.row.d.group).sort((x, y) => x.row.d.to - y.row.d.to); for (const g of got) if (g.price.alt != null) { const q = t.indexOf(g), lo = q > 0 ? t[q - 1].price.v : 0, hi = q >= 0 ? t.slice(q + 1).find(z => z.price.sure)?.price.v ?? Infinity : Infinity, fits = v => v >= lo && v <= hi; if (g.price.v >= 100 || (!fits(g.price.v) && fits(g.price.alt))) { note(`Read “${c.find(p => p.p === g.price).text}” as $${g.price.alt}`, `“${c.find(p => p.p === g.price).text}”按 $${g.price.alt} 处理，“$”可能被读成了数字`); g.price = { ...g.price, v: g.price.alt, sure: true, fixed: true }; } } }
    const x = med(c.map(p => p.c[0])), over = heads.filter(h => h.c[1] < c[0].c[1] && Math.abs(h.c[0] - x) < width * 0.12), days = (over.find(h => h.days.exact) || over[0])?.days.days || null;
    // 没有配上时长的价格：可能是牌子被裁掉的行
    const lost = c.filter((_, j) => !a.pairs?.some(p => p[1] === j)); lost.forEach(p => note(`Price ${p.text} has no matching time`, `价格 ${p.text} 没有找到对应的时长，可能被遮挡或裁掉`));
    const bare = left.filter((r, i) => r.d.to != null && !r.d.group && !a.pairs?.some(p => p[0] === i)); if (got.length > 1 || bare.length === 1) bare.forEach(row => got.push({ row, price: { v: null } }));
    left.filter((r, i) => !r.d.group && !(/fraction|thereof/i.test(r.text) && !/\d/.test(r.text)) && !a.pairs?.some(p => p[0] === i)).forEach(r => note(`No price found for “${r.text}”`, `“${r.text}”没有找到对应的价格`));
    return { got: got.filter(g => !g.row.d.group), days, lost: lost.length, bare: bare.length };
  });

  // 表格范围内还有带数字的短行读不懂，同时又有时长或价格落空：说明照片太模糊，已配上的也可能错位，整张放弃
  const known = new Set([...rows, ...groups, ...prices, ...orphan, ...odd, ...heads].map(q => q.box)), top = Math.min(...rows.map(q => q.c[1])) - rows[0].h, bottom = Math.max(...rows.map(q => q.c[1])) + rows[0].h * 0.5;
  const garbled = lines.filter(l => /\d/.test(l.text) && l.text.length < 24 && l.c[1] > top && l.c[1] < bottom && !known.has(l.box) && !/day only|lost|height|clearance|early|before|after|\bin\b|\bout\b|:\d\d|\d\s*[ap]\.?m/i.test(l.text));
  const missing = table.some(c => c.bare || c.lost) || left0(rows, table);
  const holes = orphan.length + odd.length + table.reduce((n, c) => n + c.lost, 0);
  if ((garbled.length && (holes || garbled.length > 1)) || (orphan.length && holes > 1)) { unclear.length = 0; note('Some prices and times couldn’t be matched. Move closer, face the sign and retake, or fill them in.', '有些价格和时长对不上。请靠近、正对收费牌重拍，或手动填写'); return fail(); }

  // 3. 生成阶梯
  const build = got => {
    let max = null; const cum = [], each = [];
    for (const { row: { d, text }, price } of got) { if (d.max) max = price.v; else if (d.to === null && !d.each && d.from < D) cum.push({ from: d.from, to: D, v: price.v, text }); else if (d.to === null) each.push({ each: d.from >= D ? D : H, more: true, after: d.from, v: price.v, said: d.each, text }); else if (d.each) each.push({ ...d, v: price.v }); else cum.push({ ...d, v: price.v, text }); }
    // “每小时 $5，全天 $20”：全天价就是封顶
    if (each.length && each.every(x => !x.more) && cum.length === 1 && cum[0].to === D && max == null) max = cum.pop().v;
    cum.sort((a, b) => a.to - b.to); const steps = []; let t = 0, sum = 0;
    for (const c of cum) {
      if (c.to <= t) { note(`Skipped a second price for “${c.text}”`, `“${c.text}”的时长与前面重复，没有采用`); continue; }
      if (c.from != null && c.from > t + 1) note(`No price was read for ${t}–${c.from} min`, `${t}–${c.from} 分钟之间没有读到价格，请核对`), t > 0 || steps.length ? 0 : 0;
      if (c.from != null && c.from > t + 1) steps.push({ upTo: c.from, unit: c.from - t, price: null }), t = c.from;
      if (c.to > 12 * H && c.to % (12 * H)) note(`Check “${c.text}”. That length is unusual.`, `请核对“${c.text}”，这个时长不常见`);
      if (c.v === null) { steps.push({ upTo: c.to, unit: c.to - t, price: null }); t = c.to; continue; }
      if (c.v < sum) { note(`“${c.text}” costs less than a shorter stay. Check it.`, `“${c.text}”比更短的停车还便宜，请核对`); steps.push({ upTo: c.to, unit: c.to - t, price: null }); t = c.to; continue; }
      steps.push({ upTo: c.to, unit: c.to - t, price: +(c.v - sum).toFixed(2) }); t = c.to; sum = c.v;
    }
    const e = each.find(x => x.after != null) || each.find(x => x.more) || each[0];
    if (e) {
      if (e.after != null && e.after > t + 1) note(`No price was read for ${t}–${e.after} min`, `${t}–${e.after} 分钟之间没有读到价格，请核对`), steps.push({ upTo: e.after, unit: e.after - t, price: null });
      if (e.after != null && !e.said && !/each addition|each day|or fraction/.test(flat)) note(`“${e.text}” is treated as charged for each extra ${e.each / H} hours`, `“${e.text}”按每增加 ${e.each / H} 小时收一次处理，请确认`);
      steps.push({ upTo: null, unit: e.each, price: e.v });
    }
    if (steps.length && steps.at(-1).upTo && max != null && sum === max) steps.push({ upTo: null, unit: D, price: 0 });
    return { steps, max };
  };
  const built = table.map(x => ({ ...x, ...build(x.got) })).filter(b => b.steps.length); if (!built.length) return fail();
  if (built.some(b => b.lost && b.steps.length < 2)) return fail(); // 只读出一档，却还有价格没着落：信息太少
  if (built.length > 1 && built.some(b => !b.days)) { note('This sign has several price columns. Only the first is used.', '牌子有多列价格，只采用了第一列，请核对'); built.length = 1; }
  const windows = built.map(b => ({ label: '', days: b.days || ALL, from: '00:00', to: '24:00', cap: null, pricing: { type: 'steps', steps: b.steps } }));

  if (windows.length > 1) note('Each 24-hour block is charged at the rate of the day it starts', '跨平日和周末时，每 24 小时按开始那天的价格计算，牌子没有写明');
  // “每 24 小时”计价的多列价目：跨日时用完当前 24 小时，再按当天价格
  return { ok: true, isSign: true, name: null, address: null, text: full, currency: /£/.test(full) ? 'GBP' : /€/.test(full) ? 'EUR' : 'USD', timezone: tz, freeMinutes: 0, freeMode: null, windows, crossing: windows.length > 1 ? 'carry' : null, outside: null, dailyCap: built[0].max, capBasis: null, specials: [], unclear, complete: !missing };
}

// 多次读取互相核对。agree 为 true 表示至少两次独立读出同样的价目表
export function parseBest(passes, tz, o = {}) {
  const all = passes.map(p => parseSign(p, tz, o)), key = p => JSON.stringify([p.windows, p.dailyCap, p.specials]), full = p => p.ok && !p.windows.some(w => w.pricing.steps?.some(s => s.price === null));
  const good = all.filter(full); if (!good.length) return { ...(all.find(p => p.ok) || all.find(p => p.isSign) || all[0]), agree: false };
  // 先看哪种结果出现次数多，再看哪次提醒少
  const votes = p => good.filter(q => key(q) === key(p)).length, best = [...good].sort((a, b) => votes(b) - votes(a) || steps(b) - steps(a) || a.unclear.length - b.unclear.length)[0], agree = votes(best) > 1 && good.filter(q => key(q) === key(best)).every(q => q.complete);
  return { ...best, agree, unclear: votes(best) > 1 || passes.length < 2 ? best.unclear : [L(o.lang, 'Two readings of this photo didn’t match. Check every price.', '两次读取的结果不完全一致，请逐项核对价格'), ...best.unclear] };
}
const steps = p => p.windows.reduce((n, w) => n + (w.pricing.steps?.length || 1), 0);

// ---------- 整块牌子：先分段，再逐段解析 ----------
// 同一行被拆开的文字先拼回去，例如 “3+” 和 “hours”
function rejoin(lines) {
  const out = [...lines].sort((a, b) => a.L[0] - b.L[0]);
  for (let again = true; again;) { again = false;
    for (const a of out) { if (!/^[\d.\s+\-–—½/]+$/.test(a.text)) continue;
      const b = out.filter(q => q !== a && q.L[0] >= a.R[0] - a.h && q.L[0] - a.R[0] < a.h * 4 && Math.abs(q.c[1] - a.c[1]) < Math.max(a.h, q.h) * 0.6 && /^[+\-–—\d.\s]*\s*(hours?|hrs?|minutes?|mins?|days?)\b/i.test(q.text)).sort((x, y) => x.L[0] - y.L[0])[0];
      if (b) { const m = geo({ ...a, text: a.text + ' ' + b.text, conf: Math.min(a.conf, b.conf), box: [a.box[0], b.box[1], b.box[2], a.box[3]] }); out.splice(out.indexOf(a), 1); out.splice(out.indexOf(b), 1, m); again = true; break; } } }
  return out;
}
const SPECIAL = /early\s*bird|\b(night|evening|overnight)\b|\bafter\s*\d{1,2}(:\d\d)?\s*[ap]\.?m/i, TM = '(\\d{1,2})(?:[:.](\\d\\d))?\\s*([ap])\\.?m';
function readSpecial(head, body, price, days, lang) {
  const x = [head.text, ...body.map(l => l.text)].join(' ').replace(/\s+/g, ' '), g = p => new RegExp(p.replace(/T/g, TM), 'i').exec(x), c = (m, i = 1) => clockTime(m[i], m[i + 1], m[i + 2]);
  const inB = g('(?:enter|entry|in|arrive)\\s*(?:between|from)?\\s*T\\s*(?:-|–|to|and|&)\\s*T'), inBy = g('(?:enter|entry|in|arrive)\\s*(?:by|before)\\s*T'), after = g('after\\s*T'), outB = g('(?:exit|out|leave|depart)\\s*(?:between|from)?\\s*T\\s*(?:-|–|to|and|&)\\s*T'), outBy = g('(?:exit|out|leave|depart)\\s*(?:by|before)\\s*T');
  const early = /early/i.test(head.text), label = early ? L(lang, 'Early bird', '早鸟') : L(lang, 'Evening', '夜场');
  if (!inB && !inBy && !after) return { label };
  const out = outBy ? c(outBy) : outB ? c(outB, 4) : null, from = inB ? c(inB) : inBy ? '00:00' : c(after);
  return { label, from: outB && c(outB), ok: { label, days, entryFrom: from, entryTo: inB ? c(inB, 4) : inBy ? c(inBy) : '23:59', exitBy: out, exitNextDay: !!out && (/following day|next day|next morning/i.test(x) || out <= from), price } };
}
const ADDRESS = /^\d{1,5}\s+[A-Za-z0-9 .']{3,40}\b(street|st|avenue|ave|boulevard|blvd|road|rd|drive|dr|lane|ln|way|place|pl|plaza|parkway|pkwy|court|ct|square)\b\.?$/i;

export function parseSign(input, tz, { lang = 'en' } = {}) {
  let lines = flatten(rejoin(input.filter(l => l.text?.trim() && l.conf >= 0.5).flatMap(splitLine).map(geo))).sort((a, b) => a.c[1] - b.c[1]);
  const full = lines.map(l => l.text).join('\n'), flat = tidy(full), unclear = [], note = (en, zh) => { const s = L(lang, en, zh); if (!unclear.includes(s)) unclear.push(s); };
  const isPrice = l => !!readPrice(l.text), isRow = l => !isPrice(l) && !GROUP.test(l.text) && !!readDuration(l.text), rows = lines.filter(isRow), prices = lines.filter(isPrice);
  const slope = rows.length ? med(rows.map(q => q.k)) : 0, Y = l => l.c[1] - slope * l.c[0], left = rows.length ? med(rows.map(q => q.L[0])) : 0, h = rows.length ? med(rows.map(q => q.h)) : 1;
  // 段标题：靠左、独占一行的“Monday to Friday”“Weekend Rate”“Early Bird”
  const special = l => SPECIAL.test(l.text) && !/^\W*(enter|entry|exit|in|out|leav|arriv|depart|further)/i.test(l.text) && !/\b(max|maximum|lost)\b/i.test(l.text), cand = lines.filter(l => !isPrice(l) && !isRow(l) && l.text.length < 60 && (special(l) || readDays(l.text)));
  const heads = cand.filter(l => special(l) || (rows.length > 1 && Math.abs(l.L[0] - left) < h * 7 && !cand.some(q => q !== l && Math.abs(Y(q) - Y(l)) < h * 0.8))).sort((a, b) => Y(a) - Y(b));
  const inside = (l, a, b) => Y(l) > Y(a) - h * 0.7 && l !== a && (!b || Y(l) < Y(b) - h * 0.7), cut = heads.map((a, i) => ({ a, special: special(a), days: readDays(a.text)?.days || null, body: lines.filter(l => inside(l, a, heads[i + 1])) }));
  const tables = cut.filter(c => !c.special && c.body.some(isRow)), specials = []; let now = null; const taken = new Set();
  for (const c of cut) {
    if (!c.special) { now = c.days; continue; }
    const stop = c.body.filter(isRow).map(Y).sort((a, b) => a - b)[0] ?? Infinity, body = c.body.filter(l => Y(l) < stop - h * 0.7), pr = body.filter(isPrice).sort((a, b) => Math.abs(Y(a) - Y(c.a)) - Math.abs(Y(b) - Y(c.a)))[0];
    if (!pr || Math.abs(Y(pr) - Y(c.a)) > h * 4) continue;
    [c.a, ...body].forEach(l => taken.add(l)); const v = readPrice(pr.text).v, sp = readSpecial(c.a, body.filter(l => l !== pr), v, tables.length > 1 && now ? now : ALL, lang);
    if (sp.ok) { specials.push(sp.ok); note(`Check the hours for ${sp.label} $${v}${sp.from ? `. Exit allowed from ${sp.from}` : ''}`, `请核对${sp.label}价 $${v} 的适用时间${sp.from ? `；最早 ${sp.from} 才能离场` : ''}`); }
    else note(`${sp.label} $${v} is not included. Its small print couldn’t be read.`, `${sp.label}价 $${v} 没有计入：适用时间的小字没读清`);
  }
  lines = lines.filter(l => !taken.has(l)); let out;
  if (tables.length > 1) {
    const got = tables.map(t => { const x = parseTable(t.body.filter(l => !taken.has(l)), tz, lang); return { t, x }; }); got.forEach(g => g.x.unclear.forEach(u => unclear.includes(u) || unclear.push(u)));
    const ok = got.every(g => g.x.ok), days = got.flatMap(g => g.t.days); if (/public holiday|\bholidays\b/.test(flat)) got.forEach(g => { if (/weekend|sat|sun/i.test(g.t.a.text)) g.t.days = [...g.t.days, 'H']; });
    if (ok && new Set(days).size === days.length) out = { ...got[0].x, windows: got.map(g => ({ ...g.x.windows[0], days: g.t.days })), crossing: 'carry', dailyCap: got.every(g => g.x.dailyCap === got[0].x.dailyCap) ? got[0].x.dailyCap : null, complete: got.every(g => g.x.complete) };
    else out = { ...got.find(g => !g.x.ok)?.x ?? got[0].x, ok: false, windows: [] };
  } else { out = parseTable(lines, tz, lang); out.unclear.forEach(u => unclear.includes(u) || unclear.push(u)); }
  remarks(flat, note);
  const addr = lines.find(l => ADDRESS.test(l.text.trim()))?.text.trim() || null;
  return { ...out, name: addr, address: addr, text: full, isSign: out.isSign || /park|rate|fee/.test(flat), specials: out.ok ? specials : [], unclear };
}

// 会影响金额、但不擅自套用的说明
export function remarks(flat, note) {
  if (/event/.test(flat)) /event\s*rates?/.test(flat) ? note('These are event rates. Normal days may cost less.', '这是活动日价格，平日可能更便宜') : note('Prices may be higher during special events', '有活动时价格可能更高');
  if (/resident|local/.test(flat)) note('Residents or locals may pay a different price', '本地居民可能有优惠，未计入');
  if (/hotel|lodger|guest|member|reward|validat/.test(flat)) note('Hotel guests, members or validated tickets may pay a different price', '酒店住客、会员或消费抵扣可能有优惠，未计入');
  if (/(1 ?st|first|ist) ?day ?only/.test(flat)) note('The free period applies on the first day only', '免费时段只限第一天');
  if (/plus tax|\+ ?tax|tax(es)? (not included|extra)/.test(flat)) note('Tax is extra', '税费另计，未计入');
  if (/lost ticket/.test(flat)) note('Lost tickets are charged separately', '丢票另外收费，未计入');
}
export const _layout = { flatten, align, splitLine, geo, med, rejoin, tidy, clockTime, ADDRESS };
