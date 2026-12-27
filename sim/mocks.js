// Fake iPhone: only the calls ParkFee uses.
export const M = { now: 0, pos: null, acts: [], route: null, perms: true, tasks: {}, fence: null, watch: false, notes: [], sched: [], card: null, files: {} };
globalThis.__M = M; const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(M.now); } static now() { return M.now; } };
