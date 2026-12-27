import { getCalendars } from 'expo-localization';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActivityIndicator, Alert, AppState, Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { estimate, holidayDefaults, local, matchLot, questions, staircase, trust, validate } from '../core/engine';
import { sanitize } from '../core/scan';
import { autoStatus, begin, placeAt, carRoute, changed, enableAuto, feeAt, feeFinal, finish, holidaysOf, onResponse, resume, setupNotifications, wake, whereAmI, type AutoStatus } from './background';
import { clock, dayName, describe, dur, left, money, range } from './format';
import { t, zh, type Key } from './i18n';
import { modelStatus, scanReady, scanSign, selfTest, VERSION, type Scanned } from './scan';
import { active, get, patchSession, set, subscribe } from './store';
import type { Day, Draft, Fee, Lot, Place, Pos, Rules, Session, Win } from './types';

const BLUE = '#0057b8', HOT = '#ff5a3c', H = 36e5, MIN = 6e4;
const TZ = getCalendars()[0]?.timeZone ?? 'America/Los_Angeles';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8), copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const say = (m: string) => Alert.alert(m);
type View_ = { name: 'park' | 'garages' | 'history' | 'settings' | 'edit' } | { name: 'receipt'; id: string };

function useTheme() {
  const d = useColorScheme() === 'dark';
  return { bg: d ? '#0d1420' : '#fff', ink: d ? '#eef3fb' : '#0b1b33', soft: d ? '#a9b6cc' : '#53617a', line: d ? '#2b3850' : '#d5dbe6', field: d ? '#162033' : '#fff', blue: d ? '#00458f' : BLUE, link: d ? '#7db8ff' : BLUE, warn: d ? '#3a1d18' : '#fff0ec', warnInk: d ? '#ffb5a5' : '#a02a12' };
}
function Btn({ title, onPress, kind = 'line', disabled }: { title: string; onPress: () => void; kind?: 'main' | 'line' | 'white' | 'ghost' | 'text'; disabled?: boolean }) {
  const c = useTheme();
  const bg = { main: c.blue, line: c.field, white: '#fff', ghost: 'transparent', text: 'transparent' }[kind], fg = { main: '#fff', line: c.ink, white: '#00407f', ghost: '#fff', text: c.link }[kind], bd = { main: c.blue, line: c.line, white: '#fff', ghost: '#9cc3ee', text: 'transparent' }[kind];
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [st.btn, { backgroundColor: bg, borderColor: bd, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }, kind === 'text' && { paddingHorizontal: 0 }]}><Text style={{ color: fg, fontSize: 16, fontWeight: kind === 'line' || kind === 'text' ? '500' : '700' }}>{title}</Text></Pressable>;
}
const Row = ({ children }: { children: ReactNode }) => <View style={st.row}>{children}</View>;
function P({ children, soft, bold, size = 16, color }: { children: ReactNode; soft?: boolean; bold?: boolean; size?: number; color?: string }) {
  const c = useTheme(); return <Text style={{ color: color ?? (soft ? c.soft : c.ink), fontSize: soft ? 14 : size, lineHeight: (soft ? 14 : size) * 1.4, fontWeight: bold ? '700' : '400' }}>{children}</Text>;
}
const Warn = ({ children }: { children: ReactNode }) => { const c = useTheme(); return <View style={[st.box, { backgroundColor: c.warn }]}><P color={c.warnInk}>{children}</P></View>; };
function Ask({ q, options, onPick }: { q: string; options: [string, string][]; onPick: (v: string) => void }) {
  const c = useTheme(); return <View style={[st.box, { backgroundColor: c.warn, gap: 10 }]}><P bold>{q}</P><Row>{options.map(([v, n]) => <Btn key={v} title={n} onPress={() => onPick(v)} />)}</Row></View>;
}
type Q = { field: 'freeMode' | 'capBasis' | 'crossing' | 'outside' | null };
const OPTS: Record<string, [string, Key][]> = { freeMode: [['within', 'within'], ['deduct', 'deduct']], capBasis: [['rolling_24h', 'rolling_24h'], ['calendar_day', 'calendar_day']], crossing: [['split', 'split'], ['carry', 'carry']], outside: [['free', 'freeOpt'], ['unknown', 'unknown']] };
function Questions({ rules, ack, onAnswer }: { rules: Rules; ack: boolean; onAnswer: (field: string, v: string) => void }) {
  return <>{(questions(rules) as Q[]).filter(q => !(q.field === 'outside' && ack)).map(q => q.field ? <Ask key={q.field} q={t(`q_${q.field}` as Key, rules.freeMinutes)} options={OPTS[q.field].map(([v, k]) => [v, t(k)])} onPick={v => onAnswer(q.field!, v)} /> : <Warn key="overlap">{t('overlap')}</Warn>)}</>;
}

export default function App() { return <SafeAreaProvider><Main /></SafeAreaProvider>; }
function Main() {
  const c = useTheme(), inset = useSafeAreaInsets(), s = useSyncExternalStore(subscribe, get, get);
  const [view, go] = useState<View_>({ name: 'park' }), [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false), [pos, setPos] = useState<Pos | null>(null);
  const abort = useRef<AbortController | null>(null), live = s.sessions.find(x => x.exit == null);
  useEffect(() => {
    setupNotifications(); wake(); const open_ = active(); if (open_?.check === 'reading' && open_.photo) read(open_.id, open_.photo); const off = onResponse(() => go({ name: 'park' }));
    const look = () => { whereAmI().then(p => p && setPos(p)); }; look();
    const sub = AppState.addEventListener('change', a => { if (a === 'active') { wake(); look(); } }); return () => { off(); sub.remove(); };
  }, []);

  const open = (d: Partial<Draft> & { rules: Rules }) => { setDraft({ name: '', address: '', text: '', unclear: [], lotId: null, photo: null, pos, ackOutside: false, scanned: false, ...d }); go({ name: 'edit' }); };
  const manual = (o: Partial<Draft> = {}) => open({ ...o, rules: { ...(sanitize({ currency: 'USD' }, TZ) as { rules: Rules }).rules, windows: [blank()] } });
  // The clock starts at the shutter. Reading the sign and finding the garage happen while you walk away.
  const nameOf = (x: Session) => x.place?.name || x.signName || x.place?.address || t('garageOn', `${new Date(x.entry).getMonth() + 1}/${new Date(x.entry).getDate()}`);
  const update = (id: string, p: Partial<Session>) => {
    const old = get().sessions.find(x => x.id === id); if (!old) return; const n = { ...old, ...p }; if (n.autoName) n.lotName = nameOf(n); patchSession(id, n);
    if (n.lotId) set({ lots: get().lots.map(l => (l.id !== n.lotId ? l : { ...l, ...(n.autoName ? { name: n.lotName, address: l.address || n.place?.address || '' } : {}), ...(l.lat == null && n.spot ? { lat: n.spot.lat, lng: n.spot.lng } : {}) })) });
  };
  const read = async (id: string, uri: string) => {
    let x: Scanned | null = null; try { x = await scanSign(uri, TZ); } catch { /* shown as unreadable below */ }
    const cur = get().sessions.find(q => q.id === id); if (!cur || cur.exit != null || cur.check !== 'reading' || cur.photo !== uri) return;
    const info = { text: x?.text ?? '', unclear: x?.unclear ?? [], report: x?.report ?? '', choice: x?.choice ?? null };
    if (!x?.ok) return update(id, { check: 'failed', read: info });
    const now = Date.now(), had = get().lots.find(l => l.id === cur.lotId), lot: Lot = { ...(had ?? { id: uid(), name: '', version: 0, lat: undefined, lng: undefined }), address: x.address || had?.address || '', rules: copy(x.rules), confirmedAt: now, updatedAt: now, disputed: false, version: (had?.version ?? 0) + 1 };
    set({ lots: [...get().lots.filter(l => l.id !== lot.id), lot] }); update(id, { lotId: lot.id, rules: copy(x.rules), signName: x.name, check: x.sure ? 'sure' : 'check', read: info }); known(id); changed();
  };
  // Same place, same rates as a garage you already confirmed: use that one and skip the check.
  const known = (id: string) => {
    const x = get().sessions.find(q => q.id === id); if (!x?.spot || !x.lotId || !x.check || !x.autoName) return;
    const same = (matchLot(x.spot, get().lots.filter(l => l.id !== x.lotId)) as { candidates: Lot[] }).candidates.find(l => !l.disputed && JSON.stringify(l.rules) === JSON.stringify(x.rules)); if (!same) return;
    set({ lots: get().lots.filter(l => l.id !== x.lotId).map(l => (l.id === same.id ? { ...l, confirmedAt: Date.now() } : l)) }); patchSession(id, { lotId: same.id, lotName: same.name, check: undefined, autoName: false });
  };
  const shoot = (uri: string) => {
    const now = Date.now(), old = active(); if (old) { update(old.id, { check: 'reading', photo: uri }); return void read(old.id, uri); }
    const rules = { ...(sanitize({ currency: 'USD' }, TZ) as { rules: Rules }).rules, windows: [{ ...blank(), days: [0, 1, 2, 3, 4, 5, 6, 'H'] as Day[], from: '00:00', to: '24:00', pricing: { type: 'steps' as const, steps: [{ upTo: null, unit: 60, price: null, unknown: true }] } }] };
    const n: Session = { id: uid(), lotId: '', lotName: t('finding'), rules, entry: now, exit: null, exitFrom: null, auto: false, paid: null, holidays: {}, ackOutside: false, spot: null, fixes: [], since: now, startOutside: false, ask: null, check: 'reading', autoName: true, photo: uri };
    set({ sessions: [...get().sessions, n] }); go({ name: 'park' }); read(n.id, uri);
    begin(n).then(async () => { const spot = get().sessions.find(x => x.id === n.id)?.spot; update(n.id, { place: spot ? await placeAt(spot).catch(() => null) : null }); known(n.id); changed(); });
  };
  const liveEdit = (x: Session) => { const l = get().lots.find(q => q.id === x.lotId); open({ sid: x.id, name: x.lotName, address: l?.address || x.place?.address || '', rules: l ? copy(x.rules) : { ...copy(x.rules), windows: [blank()] }, lotId: x.lotId || null, photo: x.photo ?? null, ...(x.read ? { text: x.read.text, unclear: x.read.unclear, report: x.read.report } : {}) }); };
  const accept = (x: Session) => { patchSession(x.id, { check: undefined, autoName: false }); set({ lots: get().lots.map(l => (l.id === x.lotId ? { ...l, confirmedAt: Date.now() } : l)) }); };
  const choose = (x: Session, b: boolean) => { const rules = b ? x.read!.choice!.other : x.rules; patchSession(x.id, { rules: copy(rules), read: { ...x.read!, choice: null } }); set({ lots: get().lots.map(l => (l.id === x.lotId ? { ...l, rules: copy(rules) } : l)) }); changed(); };
  const drop = async (x: Session) => { await finish(x.id, Date.now(), null, false); set({ sessions: get().sessions.filter(q => q.id !== x.id), lots: x.check ? get().lots.filter(l => l.id !== x.lotId) : get().lots }); };
  const photo = async (camera: boolean) => {
    if (camera && active() && !active()!.check) return say(t('endFirst'));
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return Linking.openSettings();
    const o: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
    const r = camera ? await ImagePicker.launchCameraAsync(o) : await ImagePicker.launchImageLibraryAsync(o); if (r.canceled) return;
    const a = r.assets[0]; if (camera && scanReady) return shoot(a.uri); if (!scanReady) { say(t('scanOff')); return manual({ photo: a.uri }); }
    const ctl = abort.current = new AbortController(), timer = setTimeout(() => ctl.abort(), 90e3); setBusy(true);
    try {
      const x = await Promise.race([scanSign(a.uri, TZ), new Promise<never>((_, no) => ctl.signal.addEventListener('abort', () => no(new Error('stopped'))))]); if (ctl.signal.aborted) return;
      if (!x.isSign) return say(t('notSign'));
      if (!x.ok && !x.unclear.length) x.unclear = [t('scanFail')];
      if (!x.rules.windows.length) x.rules = { ...x.rules, currency: 'USD', windows: [blank()] };
      const { isSign: _, ok, ...d } = x, now = new Date(); open({ ...d, name: d.name || t('garageOn', `${now.getMonth() + 1}/${now.getDate()}`), photo: a.uri, scanned: ok });
    } catch { if (abort.current === ctl) { say(t('scanFail')); manual({ photo: a.uri }); } }
    finally { clearTimeout(timer); setBusy(false); }
  };
  const park = async (lot: Lot, ackOutside = false) => {
    if (active()) return say(t('endFirst'));
    const now = Date.now(), n: Session = { id: uid(), lotId: lot.id, lotName: lot.name, rules: copy(lot.rules), entry: now, exit: null, exitFrom: null, auto: false, paid: null, holidays: {}, ackOutside, spot: lot.lat != null ? { lat: lot.lat, lng: lot.lng! } : null, fixes: [], since: now, startOutside: false, ask: null };
    set({ sessions: [...get().sessions, n] }); setDraft(null); go({ name: 'park' }); await begin(n);
    const at = get().sessions.find(x => x.id === n.id)?.spot, l = get().lots.find(x => x.id === lot.id); if (at && l && l.lat == null) set({ lots: get().lots.map(x => (x.id === l.id ? { ...x, lat: at.lat, lng: at.lng } : x)) });
  };
  const save = (d: Draft, start: boolean) => {
    const now = Date.now(), old = get().lots.find(l => l.id === d.lotId), diff = !old || JSON.stringify(old.rules) !== JSON.stringify(d.rules);
    const lot: Lot = { ...(old ?? { id: uid(), version: 0, updatedAt: now }), name: d.name.trim(), address: d.address.trim(), rules: copy(d.rules), confirmedAt: now, disputed: false, version: (old?.version ?? 0) + (diff ? 1 : 0), updatedAt: diff ? now : old!.updatedAt };
    set({ lots: [...get().lots.filter(l => l.id !== lot.id), lot] }); if (d.sid) { patchSession(d.sid, { lotId: lot.id, lotName: lot.name, rules: copy(d.rules), check: undefined, autoName: false, ackOutside: d.ackOutside }); changed(); setDraft(null); return go({ name: 'park' }); } if (start) park(lot, d.ackOutside); else { setDraft(null); go({ name: 'garages' }); }
  };
  const edit = (l: Lot) => open({ name: l.name, address: l.address, rules: copy(l.rules), lotId: l.id });
  const tabs: ['park' | 'garages' | 'history' | 'settings', string][] = [['park', t('park')], ['garages', t('garages')], ['history', t('history')], ['settings', t('settings')]];
  const heroTop = view.name === 'park' || view.name === 'receipt';
  return <View style={{ flex: 1, backgroundColor: c.bg }}>
    <StatusBar style={heroTop ? 'light' : 'auto'} /><View style={{ height: inset.top, backgroundColor: heroTop ? c.blue : c.bg }} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding"><ScrollView key={view.name} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
      {view.name === 'park' && (live ? <LiveView key={live.id} s={live} act={{ retake: () => photo(true), edit: () => liveEdit(live), accept: () => accept(live), choose: b => choose(live, b), drop: () => drop(live) }} onEnd={(to, from) => { finish(live.id, to, from, false); go({ name: 'receipt', id: live.id }); }} /> : <Home lots={s.lots} pos={pos} busy={busy} onScan={photo} onCancel={() => { const a = abort.current; abort.current = null; a?.abort(); }} onManual={() => manual()} onPark={park} onEdit={edit} />)}
      {view.name === 'garages' && <View style={st.pad}><P bold size={24}>{t('garages')}</P><Lots lots={s.lots} pos={pos} onPark={park} onEdit={edit} /><Row><Btn kind="main" title={t('scan')} onPress={() => { go({ name: 'park' }); photo(true); }} /><Btn title={t('manual')} onPress={() => manual()} /></Row></View>}
      {view.name === 'history' && <History list={s.sessions} onOpen={id => go({ name: 'receipt', id })} />}
      {view.name === 'settings' && <Settings />}
      {view.name === 'edit' && draft && <Edit d={draft} setD={setDraft} onSave={save} onDiscard={() => { setDraft(null); go({ name: 'park' }); }} canStart={!live} old={s.lots.find(l => l.id === draft.lotId)} lots={s.lots} />}
      {view.name === 'receipt' && <Receipt s={s.sessions.find(x => x.id === view.id)!} onDone={() => go({ name: 'park' })} onResume={async id => { if (active()) return say(t('endFirst')); go({ name: 'park' }); await resume(id); }} />}
    </ScrollView></KeyboardAvoidingView>
    <View style={[st.tabs, { borderColor: c.line, paddingBottom: Math.max(8, inset.bottom), backgroundColor: c.bg }]}>{tabs.map(([k, n]) => { const on = view.name === k; return <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => go({ name: k })} style={st.tab}><Text style={{ color: on ? c.link : c.soft, fontWeight: on ? '700' : '500', fontSize: 14 }}>{n}</Text></Pressable>; })}</View>
  </View>;
}

function Home({ lots, pos, busy, onScan, onCancel, onManual, onPark, onEdit }: { lots: Lot[]; pos: Pos | null; busy: boolean; onScan: (camera: boolean) => void; onCancel: () => void; onManual: () => void; onPark: (l: Lot) => void; onEdit: (l: Lot) => void }) {
  const c = useTheme();
  return <><View style={[st.hero, { backgroundColor: c.blue }]}><Text style={st.h1}>{t('hero')}</Text>
    <Svg width="100%" height={130} viewBox="0 0 340 130"><Path d="M4,118H60V88H130V88H130V60H205V34H336" stroke="#9cc3ee" strokeWidth={4} fill="none" /><Path d="M4,118H60V88H130V60H168" stroke="#fff" strokeWidth={6} fill="none" /><Circle cx={168} cy={60} r={10} fill={HOT} stroke="#fff" strokeWidth={4} /></Svg>
    {busy ? <Row><ActivityIndicator color="#fff" /><P color="#fff">{t('scanning')}</P><Btn kind="ghost" title={t('cancel')} onPress={onCancel} /></Row> : <Row><Btn kind="white" title={t('scan')} onPress={() => onScan(true)} /><Btn kind="ghost" title={t('pick')} onPress={() => onScan(false)} /></Row>}</View>
    <View style={st.pad}><P bold size={22}>{t('known')}</P><Lots lots={lots} pos={pos} onPark={onPark} onEdit={onEdit} /><Btn kind="text" title={t('manual')} onPress={onManual} /></View></>;
}
function Lots({ lots, pos, onPark, onEdit }: { lots: Lot[]; pos: Pos | null; onPark: (l: Lot) => void; onEdit: (l: Lot) => void }) {
  const c = useTheme(), near = useMemo(() => (pos ? (matchLot(pos, lots) as { candidates: Lot[] }).candidates.map(l => l.id) : []), [pos, lots]);
  const list = [...lots].sort((a, b) => (near.includes(b.id) ? 1 : 0) - (near.includes(a.id) ? 1 : 0) || near.indexOf(a.id) - near.indexOf(b.id) || b.confirmedAt - a.confirmedAt);
  if (!list.length) return <P soft>{t('noLots')}</P>;
  return <>{list.map(l => { const x = trust(l, Date.now()) as { level: string; days: number }; return <View key={l.id} style={[st.item, { borderColor: c.line }]}>
    {near.includes(l.id) && <P bold size={14} color={c.link}>{t('nearby')}</P>}<P bold size={18}>{l.name}</P><P soft>{describe(l.rules)}</P>
    <Text style={{ fontSize: 14, color: x.level === 'ok' ? c.soft : c.warnInk }}>{x.level === 'conflict' ? t('conflict') : x.level === 'stale' ? t('stale', x.days) : x.days < 1 ? t('today') : t('fresh', x.days)}</Text>
    <Row><Btn kind="main" title={t('parkHere')} onPress={() => onPark(l)} /><Btn title={t('view')} onPress={() => onEdit(l)} /></Row></View>; })}</>;
}

// Totals per length of stay: the same way signs write them, so they are easy to compare.
function Totals({ r, at: now }: { r: Rules; at: number }) {
  const c = useTheme(), at = now + (720 - Math.floor(local(now, r.timezone).min)) * MIN, // noon that day, so midnight resets don't blur the comparison
    list = useMemo(() => [0.5, 1, 2, 3, 4, 8, 24].map(h => ({ h, e: estimate(r, at, at + h * H, { holidays: holidayDefaults(at, at + 60 * H, r.timezone) }) as Fee })), [r, at]);
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{list.map(({ h, e }) => <View key={h} style={[st.cell, { borderColor: c.line, minWidth: '22%', padding: 8 }]}><P soft>{h < 1 ? (zh ? '30 分钟' : '30 min') : zh ? `${h} 小时` : `${h} hr`}</P><P bold size={17}>{range(e, r.currency)}</P></View>)}{r.specials.map((x, i) => <View key={`s${i}`} style={[st.cell, { borderColor: c.line, minWidth: '46%', padding: 8 }]}><P soft>{`${x.label} · ${x.entryFrom}–${x.entryTo}${x.exitBy ? ` → ${x.exitBy}` : ''}`}</P><P bold size={17}>{money(Math.round((x.price ?? 0) * 100), r.currency)}</P></View>)}</View>;
}
type Act = { retake: () => void; edit: () => void; accept: () => void; choose: (b: boolean) => void; drop: () => void };
function LiveCheck({ s, act }: { s: Session; act: Act }) {
  const c = useTheme(), x = s.read; if (!s.check) return null;
  if (s.check === 'reading') return <View style={[st.box, { backgroundColor: c.blue, gap: 4 }]}><Row><ActivityIndicator color="#fff" /><P bold color="#fff">{t('timing')}</P></Row><P color="#fff">{t('timingWhy')}</P></View>;
  if (s.check === 'failed') return <View style={[st.box, { backgroundColor: c.warn, gap: 10 }]}><P bold>{t('failTitle')}</P><Row><Btn kind="main" title={t('retake')} onPress={act.retake} /><Btn title={t('manual')} onPress={act.edit} /></Row>{!!x?.report && <Btn kind="text" title={t('share')} onPress={() => { Share.share({ message: x.report }).catch(() => {}); }} />}<Btn kind="text" title={t('undo')} onPress={act.drop} /></View>;
  if (x?.choice) return <Ask q={t('differ', x.choice.hours, x.choice.weekend ? t('onWeekend') : '')} options={[['a', range(x.choice.a, s.rules.currency)], ['b', range(x.choice.b, s.rules.currency)]]} onPick={v => act.choose(v === 'b')} />;
  return <View style={[st.box, { backgroundColor: s.check === 'sure' ? c.field : c.warn, borderWidth: 1.5, borderColor: s.check === 'sure' ? c.line : 'transparent', gap: 10 }]}><P bold>{s.check === 'sure' ? t('sureTitle') : t('checkLive')}</P><Totals r={s.rules} at={s.entry} />
    {!!s.photo && <Image source={{ uri: s.photo }} style={{ width: '100%', height: 220, borderRadius: 10, backgroundColor: '#0b1b33' }} resizeMode="contain" accessibilityLabel={t('signText')} />}{!!x?.unclear.length && <P soft>{x.unclear.join('\n')}</P>}
    <Row><Btn kind="main" title={t('looksRight')} onPress={act.accept} /><Btn title={t('fix')} onPress={act.edit} /><Btn title={t('retake')} onPress={act.retake} /></Row><Btn kind="text" title={t('undo')} onPress={act.drop} /></View>;
}
function LiveView({ s, act, onEnd }: { s: Session; act: Act; onEnd: (to: number, from: number | null) => void }) {
  const c = useTheme(), [now, setNow] = useState(Date.now()), [auto, setAuto] = useState<AutoStatus | null>(null), [entryOpen, setEntry] = useState(false), cur = s.rules.currency, tz = s.rules.timezone;
  const cache = useRef<{ key: string; from: number; until: number; e: Fee } | null>(null);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { let on = true; const f = () => autoStatus().then(a => on && setAuto(a)).catch(() => {}); f(); const i = setInterval(f, 5000); return () => { on = false; clearInterval(i); }; }, [s.id]);
  // The fee only changes at known moments, so recompute only when one passes.
  const key = JSON.stringify([s.id, s.entry, s.rules, s.holidays]); let k = cache.current;
  if (!k || k.key !== key || now > k.until || now < k.from) { const e = feeAt(s, now); k = cache.current = { key, from: now, e, until: Math.min(e.next?.at ?? Infinity, e.unknownFrom && e.unknownFrom > now ? e.unknownFrom : Infinity, now + 6 * H) }; }
  const e = k.e, soon = !!e.next && e.next.at - now < 10 * MIN;
  const why = e.atLeast ? t('whyAtLeast') : e.min !== e.max ? t('whyRange') : e.state === 'free' ? t('free') : e.state === 'capped' ? t('capped') : '';
  const change = (p: Partial<Session>) => { patchSession(s.id, p); changed(); };
  const answer = (f: string, v: string) => {
    if (v === 'unknown') return change({ ackOutside: true });
    change({ rules: { ...s.rules, [f]: v } }); set({ lots: get().lots.map(l => (l.id === s.lotId && l.rules[f as 'outside'] == null ? { ...l, rules: { ...l.rules, [f]: v } } : l)) });
  };
  const holiday = (v: string) => { const h = { ...s.holidays }, base = holidaysOf(s, now); for (let d = s.entry - 24 * H; d <= now + 24 * H; d += 12 * H) { const k2 = local(d, tz).date; if (!(k2 in base)) h[k2] = v === '1'; } change({ holidays: h }); };
  const move = (d: number) => { const n = Math.min(Date.now(), s.entry + d); change({ entry: n }); };
  return <><View style={[st.hero, { backgroundColor: c.blue }]}><Text style={st.lot}>{s.lotName}</Text><Text style={st.heroSoft}>{t('parkedFor', dur(now - s.entry), clock(s.entry, tz, now - s.entry > 12 * H))}</Text>
    <Text style={[st.fee, range(e, cur).length > 6 && st.feeLong]} adjustsFontSizeToFit numberOfLines={1} accessibilityLiveRegion="polite">{range(e, cur)}</Text>
    {e.next ? <View style={{ flexDirection: 'row', gap: 28 }}><View><Text style={st.heroSoft}>{t('nextIn')}</Text><Text style={[st.next, soon && { backgroundColor: HOT, color: '#1c0500' }]}>{left(e.next.at - now)}</Text></View><View><Text style={st.heroSoft}>{t('then', clock(e.next.at, tz, e.next.at - now > 12 * H))}</Text><Text style={st.next}>{range(e.next, cur)}</Text></View></View> : !s.lotId || e.atLeast ? null : <Text style={st.next}>{t('noMore')}</Text>}
    {s.check === 'check' && <Text style={[st.heroSoft, { fontWeight: '700' }]}>{t('notChecked')}</Text>}{!!why && s.check !== 'reading' && s.check !== 'failed' && <Text style={st.heroSoft}>{why}</Text>}<Stairs s={s} now={Math.floor(now / MIN) * MIN} />
    <Row><Btn kind="white" title={t('end')} onPress={() => onEnd(Date.now(), null)} /><Btn kind="ghost" title={t('editEntry')} onPress={() => setEntry(!entryOpen)} /></Row>
    {entryOpen && <Row><Btn kind="ghost" title={t('earlier')} onPress={() => move(-5 * MIN)} /><Btn kind="ghost" title={t('later')} onPress={() => move(5 * MIN)} /></Row>}</View>
    <View style={st.pad}><LiveCheck s={s} act={act} />
      {s.ask && <Ask q={t('askLeft')} options={[['y', t('yesLeft')], ['n', t('stillParked')]]} onPick={v => (v === 'y' ? onEnd(s.ask!.to, s.ask!.from) : resume(s.id))} />}
      {auto && <View style={[st.item, { borderColor: 'transparent', paddingTop: 0 }]}><P bold size={18}>{t('autoTitle')}</P>
        <P soft>{{ on: t('autoOn'), off: t('autoWhy'), denied: t('autoDenied'), nospot: t('autoNoSpot') }[auto]}</P>
        {auto === 'off' && <Row><Btn kind="main" title={t('turnOn')} onPress={() => enableAuto().then(setAuto)} /></Row>}{auto === 'nospot' && <Row><Btn title={t('retry')} onPress={() => enableAuto().then(setAuto)} /></Row>}{auto === 'denied' && <Row><Btn title={t('openSettings')} onPress={() => Linking.openSettings()} /></Row>}</View>}
      {e.holidayMatters && <Ask q={t('q_holiday')} options={[['1', t('yes')], ['0', t('no')]]} onPick={holiday} />}
      {(questions(s.rules) as Q[]).some(q => q.field && !(q.field === 'outside' && s.ackOutside)) && <P bold size={20}>{t('sharpen')}</P>}
      <Questions rules={s.rules} ack={s.ackOutside} onAnswer={answer} />
      {!s.check && <><P bold size={18}>{t('rates')}</P><P>{describe(s.rules)}</P></>}<P soft>{t('disclaimer')}</P></View></>;
}
function Stairs({ s, now }: { s: Session; now: number }) {
  const [W, setW] = useState(0), HH = 170, top = 24, base = HH - 24, cur = s.rules.currency, key = JSON.stringify([s.rules, s.holidays]);
  const n = Math.max(now, s.entry), until = Math.max(n + 3 * H, s.entry + 5 * H);
  const pts = useMemo(() => staircase(s.rules, s.entry, until, { holidays: holidayDefaults(s.entry, until, s.rules.timezone, s.holidays) }) as { at: number; min: number; max: number }[], [key, s.entry, until]);
  const max = Math.max(1, pts[pts.length - 1].max), x = (v: number) => 4 + (W - 40) * (v - s.entry) / (until - s.entry), y = (v: number) => base - (base - top) * v / max;
  const path = (k: 'min' | 'max', to: number) => { let d = `M${x(s.entry)},${y(pts[0][k])}`; pts.forEach((p, i) => { if (p.at > to) return; if (i) d += `V${y(p[k])}`; d += `H${x(Math.min(to, pts[i + 1]?.at ?? until))}`; }); return d; };
  const here = pts.filter(p => p.at < n || p.at === s.entry).pop()!, hours = Math.floor((until - s.entry) / H - 0.01), step = Math.ceil(hours / 7); let last = -99;
  return <View style={{ height: HH }} onLayout={ev => setW(ev.nativeEvent.layout.width)}>{W > 0 && <Svg width={W} height={HH}>
    <Path d={`${path('max', n)}V${base}H${x(s.entry)}Z`} fill="#fff" opacity={0.2} /><Path d={path('max', until)} fill="none" stroke="#9cc3ee" strokeWidth={2.5} />
    {pts.some(p => p.min !== p.max) && <Path d={path('min', until)} fill="none" stroke="#9cc3ee" strokeWidth={2} strokeDasharray="4 4" />}
    <Path d={path('max', n)} fill="none" stroke="#fff" strokeWidth={4} /><Line x1={0} x2={W} y1={base} y2={base} stroke="#9cc3ee" /><Circle cx={x(n)} cy={y(here.max)} r={8} fill={HOT} stroke="#fff" strokeWidth={3} />
    {pts.filter(p => p.at >= n).map(p => { const X = x(p.at) + 2; if (X - last < 58 || X < x(n) + 48) return null; last = X; return <SvgText key={p.at} x={X} y={y(p.max) - 8} textAnchor="end" fill="#fff" fontSize={13} fontWeight="600">{money(p.max, cur)}</SvgText>; })}
    {Array.from({ length: hours }, (_, i) => i + 1).filter(h => h % step === 0).map(h => <SvgText key={'h' + h} x={x(s.entry + h * H)} y={HH - 6} textAnchor="middle" fill="#dbe9fb" fontSize={13}>{`${h}h`}</SvgText>)}</Svg>}</View>;
}

function Receipt({ s, onDone, onResume }: { s: Session; onDone: () => void; onResume: (id: string) => void }) {
  const c = useTheme(), [v, setV] = useState(s?.paid != null ? String(s.paid / 100) : ''); if (!s?.exit) return null;
  const e = feeFinal(s), cur = s.rules.currency, tz = s.rules.timezone, rows: { at: number; amount: number; label: string; n: number }[] = [];
  for (const i of e.items) { const l = rows[rows.length - 1]; if (l && l.label === i.label && l.amount === i.amount) l.n++; else rows.push({ ...i, n: 1 }); }
  const paid = () => { const n = Math.round(parseFloat(v.replace(',', '.')) * 100); if (!(n >= 0)) return; patchSession(s.id, { paid: n }); const ok = n >= e.min && n <= e.max; set({ lots: get().lots.map(l => (l.id === s.lotId && JSON.stringify(l.rules) === JSON.stringify(s.rules) ? { ...l, disputed: !ok, confirmedAt: ok ? Date.now() : l.confirmedAt } : l)) }); };
  const ok = s.paid != null && s.paid >= e.min && s.paid <= e.max;
  return <><View style={[st.hero, { backgroundColor: c.blue }]}><Text style={st.lot}>{s.lotName}</Text><Text style={st.heroSoft}>{clock(s.entry, tz, true)} – {clock(s.exit, tz, true)}</Text><Text style={[st.fee, range(e, cur).length > 6 && st.feeLong]} adjustsFontSizeToFit numberOfLines={1}>{range(e, cur)}</Text><Text style={{ color: '#fff', fontSize: 16 }}>{t('estimated', dur(s.exit - s.entry))}</Text>{s.auto && <Text style={st.heroSoft}>{t('autoEnded')}</Text>}
    <Row><Btn kind="white" title={t('done')} onPress={onDone} /><Btn kind="ghost" title={t('resume')} onPress={() => onResume(s.id)} /></Row></View>
    <View style={st.pad}><P bold size={20}>{t('how')}</P>{rows.length ? rows.map(r => <View key={r.at} style={[st.line, { borderColor: c.line }]}><P>{`${clock(r.at, tz)}${/^\d\d:/.test(r.label) ? '' : ' ' + r.label}${r.n > 1 ? ` × ${r.n}` : ''}`}</P><P bold>{money(r.amount * r.n, cur)}</P></View>) : <P>{t('freeUsed')}</P>}
      <P bold size={20}>{t('paidQ')}</P><P soft>{t('paidWhy')}</P><Row><TextInput accessibilityLabel={t('paidQ')} value={v} onChangeText={setV} keyboardType="decimal-pad" style={[st.input, { width: 140, color: c.ink, borderColor: c.line, backgroundColor: c.field }]} /><Btn kind="main" title={t('save')} onPress={paid} /></Row>
      {s.paid != null && (ok ? <P>{t('paidOk')}</P> : <Warn>{t('paidBad')}</Warn>)}</View></>;
}
function History({ list, onOpen }: { list: Session[]; onOpen: (id: string) => void }) {
  const c = useTheme(), l = list.filter(s => s.exit != null).sort((a, b) => b.exit! - a.exit!);
  return <View style={st.pad}><P bold size={24}>{t('history')}</P>{l.length ? l.map(s => <Pressable key={s.id} accessibilityRole="button" onPress={() => onOpen(s.id)} style={[st.line, { borderColor: c.line }]}><View style={{ flex: 1 }}><P bold>{s.lotName}</P><P soft>{clock(s.entry, s.rules.timezone, true)} · {dur(s.exit! - s.entry)}</P></View><P>{s.paid != null ? t('paid', money(s.paid, s.rules.currency)) : t('est', range(feeFinal(s), s.rules.currency))}</P></Pressable>) : <P soft>{t('noHistory')}</P>}</View>;
}
function Settings() {
  const s = useSyncExternalStore(subscribe, get, get);
  const link = () => { const r = carRoute(); if (r) set({ car: { id: r.id, name: r.name } }); else say(t('carNone')); };
  const [test, setTest] = useState<{ busy: string; out: string }>({ busy: '', out: '' }), status = modelStatus();
  const run = async () => { setTest({ busy: ' ', out: '' }); try { const out = await selfTest((i, n) => setTest({ busy: t('testing', i, n), out: '' })); setTest({ busy: '', out }); } catch (e) { setTest({ busy: '', out: String(e) }); } };
  return <View style={st.pad}><P bold size={24}>{t('settings')}</P>
    <P bold size={18}>{t('testTitle')}</P><P soft>{`ParkFee ${VERSION}`}</P><P soft>{status === 'ready' ? t('testOn') : t('testOff', status)}</P><Row><Btn kind="main" disabled={!!test.busy} title={test.busy.trim() || t('testRun')} onPress={run} />{!!test.out && <Btn title={t('shareResult')} onPress={() => { Share.share({ message: test.out }).catch(() => {}); }} />}</Row>
    {!!test.out && <P>{test.out.split('\n').slice(0, 4).join('\n')}</P>}<P bold size={18}>{t('carTitle')}</P><P soft>{s.car ? t('linked', s.car.name) : t('carWhy')}</P><Row>{s.car ? <Btn title={t('unlink')} onPress={() => set({ car: null })} /> : <Btn kind="main" title={t('carLink')} onPress={link} />}</Row>
    <P bold size={18}>{t('dataTitle')}</P><P soft>{t('dataWhy')}</P><Row><Btn title={t('openSettings')} onPress={() => Linking.openSettings()} /></Row></View>;
}

// ---------- confirm or edit rates ----------
const blank = (): Win => ({ label: '', days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '24:00', cap: null, pricing: { type: 'steps', steps: [{ upTo: null, unit: 60, price: null }] } });
function Field({ label, value, onChange, num, hint, w = '47%' }: { label: string; value: string | number | null; onChange: (v: string | number | null) => void; num?: boolean; hint?: string; w?: '47%' | '100%' | '30%' }) {
  const c = useTheme(), [txt, setTxt] = useState(value == null ? '' : String(value)), seen = useRef(value);
  useEffect(() => { if (value !== seen.current) { seen.current = value; setTxt(value == null ? '' : String(value)); } }, [value]);
  const put = (v: string) => { setTxt(v); const n = parseFloat(v.replace(',', '.')); const out = num ? (Number.isFinite(n) && n >= 0 ? n : null) : v.replace('：', ':').replace(/^(\d):(\d\d)$/, '0$1:$2'); seen.current = out; onChange(out); };
  return <View style={{ width: w, flexGrow: 1, gap: 4 }}><P soft>{label}</P><TextInput accessibilityLabel={label} value={txt} onChangeText={put} placeholder={hint} placeholderTextColor={c.soft} keyboardType={num ? 'decimal-pad' : hint?.includes(':') ? 'numbers-and-punctuation' : 'default'} autoCorrect={false} style={[st.input, { color: c.ink, borderColor: c.line, backgroundColor: c.field }]} /></View>;
}
function Chips<T extends string | number>({ all, on, label, onPick }: { all: T[]; on: (v: T) => boolean; label: (v: T) => string; onPick: (v: T) => void }) {
  const c = useTheme(); return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{all.map(v => { const y = on(v); return <Pressable key={String(v)} accessibilityRole="button" accessibilityState={{ selected: y }} onPress={() => onPick(v)} style={[st.chip, { borderColor: y ? c.blue : c.line, backgroundColor: y ? c.blue : c.field }]}><Text style={{ color: y ? '#fff' : c.ink, fontSize: 15 }}>{label(v)}</Text></Pressable>; })}</View>;
}
const Days = ({ v, set: put }: { v: Day[]; set: (d: Day[]) => void }) => <Chips<Day> all={[1, 2, 3, 4, 5, 6, 0, 'H']} on={d => v.includes(d)} label={d => (d === 'H' ? t('holiday') : dayName(d))} onPick={d => put(v.includes(d) ? v.filter(x => x !== d) : [...v, d])} />;
function Edit({ d, setD, onSave, onDiscard, canStart, old, lots }: { d: Draft; setD: (d: Draft) => void; onSave: (d: Draft, start: boolean) => void; onDiscard: () => void; canStart: boolean; old?: Lot; lots: Lot[] }) {
  const c = useTheme(), r = d.rules, rules = (p: Partial<Rules>) => setD({ ...d, rules: { ...r, ...p } });
  const win = (i: number, p: Partial<Win>) => rules({ windows: r.windows.map((w, j) => (j === i ? { ...w, ...p } : w)) }), sp = (i: number, p: Partial<Rules['specials'][0]>) => rules({ specials: r.specials.map((w, j) => (j === i ? { ...w, ...p } : w)) });
  const bad = (validate(r) as string[]).length > 0, noName = !d.name.trim(), [now] = useState(Date.now());
  const fees = useMemo(() => { const f = (x: Rules) => [0.5, 1, 2, 4, 8, 24].map(h => ({ h, e: estimate(x, now, now + h * H, { holidays: holidayDefaults(now, now + 60 * H, x.timezone) }) as Fee })); return bad ? null : { a: f(r), b: old && JSON.stringify(old.rules) !== JSON.stringify(r) ? f(old.rules) : null }; }, [r, old, bad, now]);
  const same = !d.lotId && d.scanned && d.pos ? (matchLot(d.pos, lots) as { candidates: Lot[] }).candidates : [];
  const S = 'steps' as const, [raw, setRaw] = useState(false);
  return <View style={st.pad}><P bold size={24}>{t('check')}</P><P soft>{t('checkWhy')}</P>
    {d.photo && <Image source={{ uri: d.photo }} style={{ width: '100%', height: 260, borderRadius: 10, backgroundColor: '#0b1b33' }} resizeMode="contain" accessibilityLabel={t('signText')} />}
    {d.scanned && !d.choice && <View style={[st.box, { backgroundColor: d.sure ? c.blue : c.warn, gap: 4 }]}><P bold color={d.sure ? '#fff' : c.warnInk}>{d.sure ? t('sureTitle') : t('checkOnce')}</P>{d.sure && <P color="#fff">{t('sureWhy')}</P>}</View>}
    {d.choice && <Ask q={t('differ', d.choice.hours, d.choice.weekend ? t('onWeekend') : '')} options={[['a', range(d.choice.a, r.currency)], ['b', range(d.choice.b, r.currency)]]} onPick={v => setD({ ...d, choice: null, rules: v === 'b' ? d.choice!.other : r })} />}
    {!!d.text && <><Btn kind="text" title={`${t('signText')} ${raw ? '−' : '+'}`} onPress={() => setRaw(!raw)} />{raw && !!d.report && <Btn kind="text" title={t('share')} onPress={() => { Share.share({ message: d.report! }).catch(() => {}); }} />}{raw && <Text selectable style={{ color: c.soft, fontSize: 14, lineHeight: 20 }}>{d.text}</Text>}</>}
    {same.map(l => <Ask key={l.id} q={`${l.name}: ${describe(l.rules)}`} options={[['u', zh ? '更新这个停车场' : 'Update this garage']]} onPick={() => setD({ ...d, lotId: l.id, name: l.name })} />)}
    {d.unclear.length > 0 && <Warn>{t('unsure')}{'\n'}{d.unclear.join('\n')}</Warn>}
    {!bad && (questions(r) as Q[]).some(q => !(q.field === 'outside' && d.ackOutside)) && <><P bold size={18}>{t('unclear')}</P><P soft>{t('skipOk')}</P><Questions rules={r} ack={d.ackOutside} onAnswer={(f, v) => (v === 'unknown' ? setD({ ...d, ackOutside: true }) : rules({ [f]: v } as Partial<Rules>))} /></>}
    <P bold size={18}>{t('ifNow')}</P>{fees ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{fees.a.map(({ h, e }, i) => <View key={h} style={[st.cell, { borderColor: c.line }]}><P soft>{h < 1 ? (zh ? '30 分钟' : '30 min') : zh ? `${h} 小时` : `${h} hr`}</P><P bold size={17}>{range(e, r.currency)}</P>{fees.b && <P soft>{`← ${range(fees.b[i].e, old!.rules.currency)}`}</P>}</View>)}</View> : <P soft>{t('fillFirst')}</P>}
    {d.scanned && canStart && !d.choice && !bad && !noName && <Btn kind="main" title={t('start')} onPress={() => onSave(d, true)} />}
    <View style={[st.card, { borderColor: c.line }]}><Field w="100%" label={t('name')} value={d.name} onChange={v => setD({ ...d, name: String(v ?? '') })} /><Field w="100%" label={t('address')} value={d.address} onChange={v => setD({ ...d, address: String(v ?? '') })} />
      <Row><Field num label={t('freeMin')} value={r.freeMinutes} onChange={v => rules({ freeMinutes: Number(v ?? 0) })} /><Field num label={t('cap')} value={r.dailyCap} onChange={v => rules({ dailyCap: v as number | null })} /></Row>
      <Chips all={['USD', 'CAD', 'CNY']} on={x => r.currency === x} label={x => x} onPick={x => rules({ currency: x })} /></View>
    {r.windows.map((w, i) => { const p = w.pricing, kind = p.type === 'steps' ? S : p.per, step = (j: number, x: object) => p.type === 'steps' && win(i, { pricing: { ...p, steps: p.steps.map((q, k) => (k === j ? { ...q, ...x } : q)) } }); return <View key={`${i}/${r.windows.length}`} style={[st.card, { borderColor: c.line }]}>
      <View style={st.between}><P bold size={18}>{t('period', i + 1)}</P>{r.windows.length > 1 && <Btn kind="text" title={t('remove')} onPress={() => rules({ windows: r.windows.filter((_, j) => j !== i) })} />}</View>
      <Days v={w.days} set={x => win(i, { days: x })} /><Row><Field label={t('from')} hint="08:00" value={w.from} onChange={v => win(i, { from: String(v ?? '') })} /><Field label={t('to')} hint="20:00" value={w.to} onChange={v => win(i, { to: String(v ?? '') })} /></Row>
      <Chips all={[S, 'window' as const, 'entry' as const]} on={x => x === kind} label={x => t(({ steps: 'byTime', window: 'flat', entry: 'once' } as const)[x])} onPick={x => x !== kind && win(i, { pricing: x === S ? { type: S, steps: [{ upTo: null, unit: 60, price: null }] } : { type: 'flat', per: x, price: p.type === 'flat' ? p.price : null } })} />
      {p.type === 'flat' ? <Field num label={t('price')} value={p.price} onChange={v => win(i, { pricing: { ...p, price: v as number | null } })} /> : <>{p.steps.map((q, j) => <View key={`${j}/${p.steps.length}`} style={{ gap: 4 }}><Row><Field w="30%" num hint={t('noLimit')} label={t('upTo')} value={q.upTo} onChange={v => step(j, { upTo: v })} /><Field w="30%" num label={t('every')} value={q.unit} onChange={v => step(j, { unit: v })} /><Field w="30%" num label={t('price')} value={q.price} onChange={v => step(j, { price: v })} /></Row>{p.steps.length > 1 && <Btn kind="text" title={t('remove')} onPress={() => win(i, { pricing: { ...p, steps: p.steps.filter((_, k) => k !== j) } })} />}</View>)}
        <Btn kind="text" title={t('addStep')} onPress={() => { const q = copy(p.steps), l = q[q.length - 1]; if (l.upTo == null) l.upTo = (q[q.length - 2]?.upTo ?? 0) + 60; win(i, { pricing: { ...p, steps: [...q, { upTo: null, unit: 60, price: null }] } }); }} /></>}
      </View>; })}
    {r.specials.map((x, i) => <View key={`s${i}/${r.specials.length}`} style={[st.card, { borderColor: c.line }]}><View style={st.between}><P bold size={18}>{x.label || t('special', i + 1)}</P><Btn kind="text" title={t('remove')} onPress={() => rules({ specials: r.specials.filter((_, j) => j !== i) })} /></View><Days v={x.days} set={v => sp(i, { days: v })} />
      <Row><Field num label={t('price')} value={x.price} onChange={v => sp(i, { price: v as number | null })} /><Field label={t('exitBy')} hint="18:00" value={x.exitBy} onChange={v => sp(i, { exitBy: String(v ?? '') || null })} /></Row><Row><Field label={t('entryFrom')} hint="06:00" value={x.entryFrom} onChange={v => sp(i, { entryFrom: String(v ?? '') })} /><Field label={t('entryTo')} hint="09:00" value={x.entryTo} onChange={v => sp(i, { entryTo: String(v ?? '') })} /></Row>
      <Chips all={['n']} on={() => x.exitNextDay} label={() => t('nextDay')} onPick={() => sp(i, { exitNextDay: !x.exitNextDay })} /></View>)}
    <Row><Btn title={t('addPeriod')} onPress={() => rules({ windows: [...r.windows, blank()] })} /><Btn title={t('addSpecial')} onPress={() => rules({ specials: [...r.specials, { label: zh ? '早鸟' : 'Early bird', days: [1, 2, 3, 4, 5], entryFrom: '', entryTo: '', exitBy: null, exitNextDay: false, price: null }] })} /></Row>
    {(noName || bad) && <Warn>{[noName && t('needName'), bad && t('fixFields')].filter(Boolean).join('\n')}</Warn>}
    <Row>{canStart && <Btn kind="main" disabled={bad || noName} title={t('start')} onPress={() => onSave(d, true)} />}<Btn disabled={bad || noName} title={t('saveOnly')} onPress={() => onSave(d, false)} /><Btn kind="text" title={t('discard')} onPress={onDiscard} /></Row></View>;
}

const st = StyleSheet.create({
  btn: { minHeight: 46, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 9, borderWidth: 1.5, justifyContent: 'center' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }, between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hero: { padding: 20, paddingBottom: 26, gap: 10 }, h1: { color: '#fff', fontSize: 34, lineHeight: 40, fontWeight: '800' }, lot: { color: '#fff', fontSize: 22, fontWeight: '700' }, heroSoft: { color: '#dbe9fb', fontSize: 15 }, fee: { color: '#fff', fontSize: 80, lineHeight: 88, fontWeight: '800', fontVariant: ['tabular-nums'] }, feeLong: { fontSize: 48, lineHeight: 58 }, next: { color: '#fff', fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'], borderRadius: 4, overflow: 'hidden', paddingHorizontal: 2 },
  pad: { padding: 20, gap: 14 }, item: { gap: 6, paddingVertical: 14, borderTopWidth: 1 }, line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1 }, box: { padding: 14, borderRadius: 10 }, card: { borderWidth: 1.5, borderRadius: 12, padding: 16, gap: 12 }, cell: { borderWidth: 1, borderRadius: 8, padding: 10, flexGrow: 1, minWidth: '30%' },
  input: { minHeight: 46, borderWidth: 1.5, borderRadius: 9, paddingHorizontal: 12, fontSize: 17 }, chip: { minWidth: 44, minHeight: 44, borderWidth: 1.5, borderRadius: 9, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 4 }, tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }
});
