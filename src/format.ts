import { local } from '../core/engine';
import { t, zh } from './i18n';
import type { Fee, Rules, Win } from './types';
const SYM: Record<string, string> = { USD: '$', CAD: 'CA$', CNY: '¥', EUR: '€', GBP: '£' };
export const money = (c: number, cur: string) => { const n = c % 100 ? (c / 100).toFixed(2) : String(c / 100); return (SYM[cur] ?? cur + ' ') + n; };
export const range = (e: Pick<Fee, 'min' | 'max'> & { atLeast?: boolean }, cur: string) => { if (e.atLeast && !e.min && (!e.max || e.max === Infinity)) return '—'; const s = e.min === e.max ? money(e.min, cur) : `${money(e.min, cur)}–${money(e.max, cur)}`; return e.atLeast ? t('atLeast', s) : s; };
export const dur = (ms: number) => { const m = Math.max(0, Math.floor(ms / 6e4)), h = Math.floor(m / 60), d = Math.floor(h / 24); return zh ? (d ? `${d} 天 ${h % 24} 小时` : h ? `${h} 小时 ${m % 60} 分` : `${m} 分钟`) : d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m} min`; };
export const left = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), p = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };
export const clock = (ms: number, tz: string, day = false) => { const l = local(ms, tz), m = Math.floor(l.min), h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0'); const time = zh ? `${String(h).padStart(2, '0')}:${mm}` : `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`; return day ? `${+l.date.slice(5, 7)}/${+l.date.slice(8)} ${time}` : time; };
const D = zh ? ['日', '一', '二', '三', '四', '五', '六'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayName = (d: number) => D[d];
const days = (w: Win) => { const n = w.days.filter(d => d !== 'H').sort().join(''), h = w.days.includes('H'); const base = n === '0123456' ? t('daily') : n === '12345' ? t('weekdays') : n === '06' ? t('weekends') : n ? w.days.filter((d): d is number => d !== 'H').map(dayName).join(zh ? '、' : ', ') : ''; return base + (h ? (base ? ' + ' : '') + t('holidays') : ''); };
export function describe(r: Rules): string {
  const m = (n: number | null) => money(Math.round((n ?? 0) * 100), r.currency), u = (n: number | null) => (n === 60 ? (zh ? '小时' : 'hr') : (n ?? 0) % 60 ? `${n} ${zh ? '分钟' : 'min'}` : `${(n ?? 0) / 60} ${zh ? '小时' : 'hr'}`);
  const out = r.windows.map(w => {
    const all = w.from === '00:00' && (w.to === '24:00' || w.to === '00:00');
    const p = w.pricing.type === 'flat' ? m(w.pricing.price) + (w.pricing.per === 'entry' ? ` ${t('once')}` : '') : w.pricing.steps.map((s, i) => s.price == null ? t('noPrice') : `${m(s.price)}/${u(s.unit)}${s.upTo ? (zh ? `（至 ${u(s.upTo).replace(/^小时$/, '1 小时')}）` : ` (first ${u(s.upTo).replace(/^hr$/, '1 hr')})`) : ''}`).join(', ');
    return `${days(w)}${all ? '' : ` ${w.from}–${w.to}`} ${p}${w.cap ? ` (≤${m(w.cap)})` : ''}`;
  });
  return [r.freeMinutes ? t('freeN', r.freeMinutes) : '', ...out, ...r.specials.map(s => `${s.label || t('special', '')} ${m(s.price)}`), r.dailyCap ? t('maxDay', m(r.dailyCap)) : ''].filter(Boolean).join(zh ? '；' : '; ');
}
