import Sense from '../modules/parking-sense';
import { BENCH, grade, linesOf } from '../core/bench';
import { HOLDOUT } from '../core/bench2';
import { FINAL } from '../core/bench3';
import { estimate } from '../core/engine';
import { parseBest, remarks } from '../core/parse';
import { sanitize } from '../core/scan';
import { ignored, readSign } from '../core/understand';
import { t, zh } from './i18n';
import type { Fee, Rules } from './types';

export const VERSION = 'Dec 30 A'; // shown in Settings and in every report, so an old build is easy to spot
export const scanReady = !!Sense;
export type Choice = { hours: number; weekend: boolean; a: Fee; b: Fee; other: Rules };
export type Scanned = { ok: boolean; isSign: boolean; name: string; address: string; text: string; unclear: string[]; rules: Rules; sure: boolean; choice: Choice | null; report: string };
type Label = { id: number; v: number; kind: string; small?: boolean };
type Unknown = { id: number; text: string };
type Read = { rules: Rules | null; alt: Rules | null; sure: boolean; source: string | null; diff: { hours: number; weekend: boolean; a: Fee; b: Fee } | null; log: string[]; error: string; saw: boolean; lookError?: string; main: { ok: boolean; why?: string; labels: Label[]; unknown: Unknown[]; guessed: Unknown[]; notes?: { close?: number; regular?: boolean }[] } | null; fixed: { ok: boolean; isSign: boolean; unclear: string[]; text: string }; layout: { text: string; address: string | null; raw: string } | null };

export const modelStatus = () => Sense?.modelStatus?.() ?? 'unsupported';
const limit = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);
const ask = () => (modelStatus() === 'ready' ? (i: string, p: string) => limit(Sense!.askModel!(i, p), 8000) : null);
let blind = false; // set once this iPhone's model turns out not to see photos
const look = (uri: string) => (Sense?.askAboutPhoto && !blind && modelStatus() === 'ready' ? async (i: string, p: string, q: { name: string; choices: string[] }[]) => { try { return await limit(Sense!.askAboutPhoto!(i, p, uri, q.map(x => x.name), q.map(x => x.choices)), 25000); } catch (e) { if (/can't look|vision|capabilit|unsupported/i.test(String(e))) blind = true; throw e; } } : null);
const read = (passes: unknown[], tz: string, uri?: string) => readSign(passes, tz, { ask: ask(), look: uri ? look(uri) : null, parse: parseBest, lang: zh ? 'zh' : 'en' }) as Promise<Read>;

const span = (f: Fee) => `${f.min === f.max ? f.min : `${f.min}-${f.max}`}${f.atLeast ? '+' : ''}`;
// Runs entirely on the phone: text recognition, a price-by-price reading, and Apple's on-device model only for prices the code can't place.
export async function scanSign(uri: string, tz: string): Promise<Scanned> {
  const started = Date.now(), passes = await Sense!.recognizeText(uri), seen = Date.now(), r = await read(passes, tz, uri), text = r.layout?.raw || r.fixed.text || '';
  let unclear = r.fixed.unclear;
  if (r.main?.ok) { // the whole-sign reader's complaints no longer matter; keep only what changes the price
    unclear = []; const sep = zh ? '；' : '; ', add = (s: string) => { if (!unclear.includes(s)) unclear.push(s); };
    if (r.main.unknown.length) add(t('unknownPrice', r.main.unknown.map(u => u.text).join(sep))); if (r.main.guessed.length) add(t('guessed', r.main.guessed.map(u => u.text).join(sep)));
    const skip = ignored(r.main.labels, r.layout) as string[]; if (skip.length) add(t('notIncluded', skip.join(sep)));
    for (const n of r.main.notes ?? []) add(n.close != null ? t('closePrice', `$${n.close}`) : t('onlySpecial'));
    remarks(text.toLowerCase(), (en: string, cn: string) => add(zh ? cn : en));
  }
  const base = sanitize({ ...(r.rules ?? {}), name: r.layout?.address, address: r.layout?.address, text }, tz) as unknown as { name: string; address: string; rules: Rules };
  const report = [`app version: ${VERSION}`, `model: ${modelStatus()} · result: ${r.source ?? 'none'} · sure: ${r.sure}`, `text ${seen - started} ms · understanding ${Date.now() - seen} ms`, r.error && `error: ${r.error}`, `photo model: ${r.saw ? 'used' : r.lookError ?? 'not needed or not used'}`, r.main && !r.main.ok && `rejected: ${r.main.why}`, r.diff && `differs at ${r.diff.hours} h: ${span(r.diff.a)} / ${span(r.diff.b)}`, '--- layout', r.layout?.text, '--- labels', r.main?.labels.map(l => JSON.stringify(l)).join('\n'), r.main?.unknown.map(u => `? P${u.id} ${u.text}`).join('\n'), r.log.join('\n'), '--- text', JSON.stringify((passes as { text: string; conf: number; box: number[][] }[][])[0]?.map(l => [l.text, ...l.box.flat().map(Math.round)]))].filter(Boolean).join('\n');
  return { ok: !!r.rules, isSign: r.fixed.isSign || !!r.rules, name: base.name, address: base.address, text, unclear, rules: r.rules ?? base.rules, sure: r.sure, choice: r.diff && r.alt ? { ...r.diff, other: r.alt } : null, report };
}

// Reads every practice sign and scores the result, so changes are judged on the whole set instead of one photo.
export async function selfTest(progress: (done: number, total: number) => void): Promise<string> {
  const tz = 'America/Los_Angeles', out: string[] = [], n = { sure: 0, right: 0, asked: 0, silent: 0, none: 0 }, all = [...BENCH, ...HOLDOUT, ...FINAL];
  for (let i = 0; i < all.length; i++) {
    progress(i, all.length); await new Promise(r => setTimeout(r, 0)); const q = all[i], L = linesOf(q.rows, 0.05), r = await read([L, L], tz), g = r.rules ? (grade(r.rules, q, estimate) as string) : 'none';
    if (g === 'right') { n.right++; if (r.sure) n.sure++; } else if (g === 'none') n.none++; else if (r.sure) n.silent++; else n.asked++;
    if (g !== 'right' || r.log.length || r.error) out.push(`\n## ${q.n}: ${g}${r.error ? ` error ${r.error}` : ''}\n${r.layout?.text}\n> ${r.log.join('\n> ')}`);
  }
  progress(all.length, all.length);
  return [`ParkFee sign test · ${VERSION} · model ${modelStatus()}`, `${n.right}/${all.length} right (${n.sure} need no check)`, `${n.asked} wrong but asks you to check, ${n.none} no answer`, `${n.silent} wrong without warning`, ...out].join('\n');
}
