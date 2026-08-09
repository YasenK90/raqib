import '@testing-library/jest-dom/vitest';

// Node 26 ships a native `localStorage` global that is disabled unless the
// runtime is started with --localstorage-file. Being *defined but disabled*,
// it shadows the implementation jsdom would otherwise install, so tests see
// `localStorage === undefined` and any access throws.
//
// LocaleContext reads and writes localStorage on mount and on every locale
// change (all wrapped in try/catch, so the app degrades rather than breaks).
// Without a working stub those paths would be silently untested — passing
// only because the catch swallows the failure.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => void store.set(String(k), String(v)),
    removeItem: (k) => void store.delete(String(k)),
    clear: () => store.clear(),
    key: (i) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
}
