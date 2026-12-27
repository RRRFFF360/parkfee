const M = () => globalThis.__M;
const loc = () => { const p = M().pos; if (!p) throw new Error('no fix'); return { timestamp: M().now, coords: { latitude: p.lat, longitude: p.lng, accuracy: p.acc ?? 15, speed: p.speed ?? 0 } }; };
const perm = async () => ({ granted: M().perms, canAskAgain: false, status: M().perms ? 'granted' : 'denied' });
// expo-location
export const Accuracy = { High: 4 }, ActivityType = { AutomotiveNavigation: 2 }, GeofencingEventType = { Enter: 1, Exit: 2 };
export const getBackgroundPermissionsAsync = perm, getForegroundPermissionsAsync = perm, requestForegroundPermissionsAsync = perm, requestBackgroundPermissionsAsync = perm;
export const getCurrentPositionAsync = async () => loc(), getLastKnownPositionAsync = async () => loc(), reverseGeocodeAsync = async () => M().geo ?? [];
export const hasStartedGeofencingAsync = async () => !!M().fence, startGeofencingAsync = async (_, r) => { M().fence = r[0]; }, stopGeofencingAsync = async () => { M().fence = null; };
export const hasStartedLocationUpdatesAsync = async () => M().watch, startLocationUpdatesAsync = async () => { M().watch = true; }, stopLocationUpdatesAsync = async () => { M().watch = false; };
// expo-task-manager
export const defineTask = (n, f) => { M().tasks[n] = f; };
// expo-notifications
export const SchedulableTriggerInputTypes = { DATE: 'date' }, setNotificationHandler = () => {}, setNotificationCategoryAsync = async () => {}, getPermissionsAsync = perm, requestPermissionsAsync = perm;
export const scheduleNotificationAsync = async n => { (n.trigger ? M().sched : M().notes).push(n); }, cancelAllScheduledNotificationsAsync = async () => { M().sched = []; };
export const getLastNotificationResponse = () => null, clearLastNotificationResponse = () => {}, addNotificationResponseReceivedListener = f => { M().respond = f; return { remove() {} }; };
// expo-file-system
export const Paths = { document: '' }; export class File { constructor(d, n) { this.n = n; } get exists() { return this.n in M().files; } textSync() { return M().files[this.n]; } write(s) { M().files[this.n] = s; } }
// expo-widgets
const inst = { update: async p => { M().card = p; }, end: async () => { M().card = null; } };
export const createLiveActivity = () => ({ getInstances: () => (M().card ? [inst] : []), start: p => { M().card = p; return inst; } });
export const getLocales = () => [{ languageCode: 'en' }];
// @expo/ui
export const HStack = 0, VStack = 0, Text = 0, Image = 0, Spacer = 0, bold = () => {}, font = bold, foregroundStyle = bold, monospacedDigit = bold, padding = bold, jsx = bold, jsxs = bold, Fragment = 0;
// expo
export const requireOptionalNativeModule = () => ({ carRoute: () => M().route, recognizeText: async () => M().lines, modelStatus: () => M().model?.status ?? 'unsupported', askModel: async (i, p) => M().model.ask(p), motionStatus: () => 'granted', nearbyParking: async () => M().near ?? [], queryActivities: async (a, b) => M().acts.filter(x => x.t >= a && x.t <= b), utcOffset: () => -28800 });
