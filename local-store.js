// Saves recipes on this device (browser storage) when the app runs outside Claude.
// It offers the same small interface the app already uses, so a cloud database
// (Supabase) can replace it later without touching the rest of the app.
(function () {
  if (window.claude && window.claude.use) return; // inside Claude: use Claude's storage

  const KEY = 'recipe-box:recipes';
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const listeners = new Set();
  const snapshot = () => {
    const all = read();
    return {
      docs: Object.keys(all).map(id => ({ id, data: () => all[id] })),
      metadata: { fromCache: false },
    };
  };
  const write = all => {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch (e) {
      const err = new Error('Storage is full');
      err.code = 'quota_exceeded';
      throw err;
    }
    const snap = snapshot();
    listeners.forEach(fn => fn(snap));
  };

  // Another tab or window changed the recipes: refresh this one too.
  addEventListener('storage', e => {
    if (e.key === KEY) { const snap = snapshot(); listeners.forEach(fn => fn(snap)); }
  });

  // First visit on a device: bring in the recipes saved in the Claude version
  // (seed/recipes.json). Recipes already on this device are kept as they are,
  // and this runs only once, so deleted recipes don't come back.
  const SEED_KEY = 'recipe-box:seeded';
  const SEED_VERSION = '1';
  const seeded = (async () => {
    if (localStorage.getItem(SEED_KEY) === SEED_VERSION) return;
    try {
      const res = await fetch('seed/recipes.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const seed = await res.json();
      const all = read();
      for (const id in seed) if (!(id in all)) all[id] = seed[id];
      localStorage.setItem(KEY, JSON.stringify(all));
      localStorage.setItem(SEED_KEY, SEED_VERSION);
    } catch { /* offline or storage full: try again next visit */ }
  })();

  const db = {
    collection(name) {
      if (name !== 'recipes') throw new Error('Unknown collection ' + name);
      return {
        doc(id) {
          return {
            async set(data) { const all = read(); all[id] = data; write(all); },
            async delete() { const all = read(); delete all[id]; write(all); },
          };
        },
        onSnapshot(onNext) {
          listeners.add(onNext);
          seeded.then(() => onNext(snapshot()));
          return () => listeners.delete(onNext);
        },
      };
    },
  };

  // Recipe import with AI and photo uploads are Claude-only for now, so they
  // report as unavailable and the app falls back to its manual forms.
  window.claude = { use: async what => (what === 'db' ? db : null) };
})();
