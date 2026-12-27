// Browser preview only: no native code here unless a test supplies a stand-in.
export default ((globalThis as { __sense?: unknown }).__sense ?? null) as typeof import('./index').default;
