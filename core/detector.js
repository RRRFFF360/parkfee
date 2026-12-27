// 驶离判断：输入系统事件，输出是否“车开走了”。纯状态机，便于用真实轨迹回放测试。
// 事件：{t, type:'geo', lat, lng, acc} | {t, type:'activity', value:'vehicle'|'walking'|'still'} | {t, type:'car', connected}
// 原则：车辆移动必须从停车位置附近开始，并且随后离开停车场，两者缺一不可。
import { meters } from './engine.js';
const MIN = 60e3;

export function createDetector({ spot, radius = 150, usesCarLink = false, outside = false }) {
  let pos = { ...spot, t: 0 }, drive = null, car = false, walkedOut = outside, done = null, log = [];
  const say = (t, text) => log.push({ t, text });
  const dist = p => meters(spot, p);
  return {
    get result() { return done; },
    get log() { return log; },
    feed(e) {
      if (done) return done;
      if (e.type === 'car') { car = e.connected; say(e.t, car ? '车载蓝牙已连接' : '车载蓝牙断开'); }
      if (e.type === 'activity') {
        if (e.value === 'vehicle' && !drive) {
          // 用最近一次可信位置判断上车点；在外面打车、坐公交不算
          const near = !walkedOut && dist(pos) - (pos.acc || 0) <= radius;
          drive = { t: e.t, near };
          say(e.t, near ? '在停车位置附近开始乘车移动' : '在别处开始乘车，不是停车位置，忽略');
        } else if (e.value !== 'vehicle' && drive) {
          // 场内挪车或误判：一直没离开停车场
          say(e.t, '停止移动，仍未离开停车场，继续计费'); drive = null;
        }
      }
      if (e.type === 'geo') {
        if ((e.acc || 0) > 200) return null; // 精度太差（地下、室内），不采用
        const lastInside = dist(pos) <= radius ? pos.t : null;
        pos = e;
        const out = dist(e) - (e.acc || 0) > radius;
        if (!out && dist(e) <= radius && walkedOut) { walkedOut = false; say(e.t, '回到停车场'); if (drive && !drive.near) drive = null; }
        if (out && !drive && !walkedOut) { walkedOut = true; say(e.t, '步行离开停车场，继续计费'); }
        if (out && drive?.near) {
          const confidence = car ? 'high' : usesCarLink ? 'ask' : 'medium';
          say(e.t, '乘车离开停车场范围');
          // 真实离场时刻在开始移动与首次出界之间，两端都给出，费用不同时显示区间
          done = { departed: confidence !== 'ask', confidence, earliest: Math.max(drive.t, lastInside || 0), latest: e.t };
          say(e.t, confidence === 'ask' ? '未连上车载蓝牙，可能搭了别人的车，询问用户' : '判定车辆驶离，停止计时（可撤销）');
        }
      }
      return done;
    }
  };
}

// 演示与测试共用的场景。坐标为虚构停车场。
export const SPOT = { lat: 34.05, lng: -118.25 };
const at = m => ({ lat: SPOT.lat + m / 111195, lng: SPOT.lng });
const g = (min, m, acc = 15) => ({ t: min * MIN, type: 'geo', ...at(m), acc });
const a = (min, value) => ({ t: min * MIN, type: 'activity', value });
const c = (min, connected) => ({ t: min * MIN, type: 'car', connected });
export const SCENARIOS = [
  { id: 'normal', name: '取车后直接开走', expect: 'end', events: [g(0, 0), a(1, 'walking'), g(6, 320), g(70, 300), g(76, 20), a(78, 'vehicle'), g(80, 90), g(82, 600)] },
  { id: 'walk', name: '步行去吃饭，车没动', expect: 'keep', events: [g(0, 0), a(1, 'walking'), g(5, 260), g(12, 900), a(13, 'still'), g(60, 900)] },
  { id: 'taxi', name: '走出去后打车', expect: 'keep', events: [g(0, 0), a(1, 'walking'), g(6, 400), a(9, 'vehicle'), g(12, 2500), g(20, 8000)] },
  { id: 'repark', name: '在场内挪车位', expect: 'keep', events: [g(0, 0), a(3, 'vehicle'), g(4, 80), a(6, 'still'), a(7, 'walking'), g(12, 300)] },
  { id: 'under', name: '地下车库，开出后才有定位', expect: 'end', events: [g(0, 0, 40), a(1, 'walking'), g(30, 0, 900), a(88, 'vehicle'), g(90, 0, 1200), g(93, 700, 20)] },
  { id: 'friend', name: '在车场搭朋友的车离开', expect: 'ask', usesCarLink: true, events: [g(0, 0), c(0.5, false), g(20, 10), a(22, 'vehicle'), g(25, 900)] },
  { id: 'bt', name: '连上车载蓝牙后开走', expect: 'end', usesCarLink: true, events: [g(0, 0), c(0.5, false), g(40, 15), c(41, true), a(42, 'vehicle'), g(45, 700)] },
];
export function replay(s) {
  const d = createDetector({ spot: SPOT, usesCarLink: s.usesCarLink });
  for (const e of s.events) d.feed(e);
  const r = d.result;
  return { outcome: !r ? 'keep' : r.departed ? 'end' : 'ask', result: r, log: d.log };
}
