// 把 iPhone 的真实信号整理成驶离结论。每次被系统唤醒都从头重放，因此可以重复调用。
// activities：系统运动记录 [{t, value:'vehicle'|'walking'|'still'|'unknown', confidence:0|1|2}]
// fixes：[{t, lat, lng, acc, speed}]，speed 单位米/秒，未知为 null 或负数
// 返回 status：parked 仍在场内 | walking 人离开车没动 | pending 刚出界，继续观察 | ask 询问 | departed 已驶离
import { createDetector } from './detector.js';
import { meters } from './engine.js';
const MIN = 60e3, CAR_SPEED = 5.5;

export function decide({ spot, radius = 150, activities = [], fixes = [], car = null, usesCarLink = false, startOutside = false, now, watch = 10 * MIN }) {
  const acts = activities.filter(a => a.value !== 'unknown' && (a.value !== 'vehicle' || a.confidence !== 0)).sort((a, b) => a.t - b.t);
  const good = fixes.filter(f => (f.acc || 0) <= 200).sort((a, b) => a.t - b.t);
  const isOut = f => meters(spot, f) - (f.acc || 0) > radius;
  const stateAt = t => acts.filter(a => a.t <= t).at(-1);
  const extra = []; let wasOut = startOutside, crossing = null;
  for (const f of good) {
    const out = isOut(f);
    if (out && !wasOut) {
      crossing = f; const st = stateAt(f.t);
      if (st?.value !== 'vehicle') {
        // 车已在动，但系统还没标为乘车：用车速，或随后几分钟内补上的乘车标记来确认
        const later = acts.find(a => a.value === 'vehicle' && a.t > f.t && a.t <= f.t + 4 * MIN);
        if (f.speed > CAR_SPEED || (later && st?.value !== 'walking')) extra.push({ t: Math.max(good.filter(g => !isOut(g) && g.t < f.t).at(-1)?.t ?? 0, st?.t ?? 0, f.t - 3 * MIN), type: 'activity', value: 'vehicle' });
      }
    }
    if (!out) crossing = null;
    wasOut = out;
  }
  const d = createDetector({ spot, radius, usesCarLink, outside: startOutside });
  const ev = [...acts.map(a => ({ t: a.t, type: 'activity', value: a.value })), ...extra, ...good.map(f => ({ ...f, type: 'geo' })), ...(car ? [{ t: 0, type: 'car', connected: true }] : [])]
    .sort((a, b) => a.t - b.t || (a.type === 'geo') - (b.type === 'geo'));
  for (const e of ev) d.feed(e);
  const r = d.result;
  if (r) return { status: r.departed ? 'departed' : 'ask', confidence: r.confidence, earliest: r.earliest, latest: r.latest };
  if (!wasOut) return { status: 'parked' };
  if (crossing && now - crossing.t < watch) {
    const st = stateAt(now), slow = good.filter(f => f.t >= crossing.t).every(f => !(f.speed > 3));
    if (!(st?.value === 'walking' && slow && now - crossing.t >= 2 * MIN)) return { status: 'pending' };
  }
  return { status: 'walking' };
}
