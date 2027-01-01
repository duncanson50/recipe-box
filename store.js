// Where recipes are saved when the app runs outside Claude.
//
// With Supabase set up (CONFIG below), recipes live in one shared online
// recipe box that syncs across every phone and computer signed in to it.
// A copy is also kept on the device so the app still opens with no signal.
// It offers the same small interface the app already uses
// (collection('recipes').doc(id).set/delete, onSnapshot).
(function () {
  if (window.claude && window.claude.use) return; // inside Claude: use Claude's storage

  const CONFIG = {
    url: 'https://qjdujjakrulhsjqxqxfl.supabase.co',
    // The publishable key is meant to be public. The database rules only let
    // signed-in members of the recipe box read or change recipes.
    key: 'sb_publishable_zLKJbov0tGw4O-kKAwBiuQ_ECk4AnVm',
  };

  const LOCAL_KEY = 'recipe-box:recipes';      // recipes saved on this device
  const SEED_KEY = 'recipe-box:seeded';        // seed loaded on this device
  const MOVED_KEY = 'recipe-box:moved-to-cloud';
  const SEED_VERSION = '1';

  const readLocal = () => {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; }
  };
  const writeLocal = all => {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(all)); return true; } catch { return false; }
  };

  // First visit on a device: bring in the recipes saved in the Claude version.
  // Recipes already on this device are kept, and it runs only once.
  let seedIds = [];
  const seeded = (async () => {
    try {
      const res = await fetch('seed/recipes.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const seed = await res.json();
      seedIds = Object.keys(seed);
      if (localStorage.getItem(SEED_KEY) === SEED_VERSION) return;
      const all = readLocal();
      for (const id in seed) if (!(id in all)) all[id] = seed[id];
      writeLocal(all);
      localStorage.setItem(SEED_KEY, SEED_VERSION);
    } catch { /* offline: try again next visit */ }
  })();

  const listeners = new Set();
  let current = {};
  const emit = () => {
    const snap = {
      docs: Object.keys(current).map(id => ({ id, data: () => current[id] })),
      metadata: { fromCache: false },
    };
    listeners.forEach(fn => fn(snap));
  };

  const cloud = window.supabase && CONFIG.url && CONFIG.key
    ? window.supabase.createClient(CONFIG.url, CONFIG.key)
    : null;

  // ---------- Monthly "New to try" picks ----------
  // A monthly task adds new recipe ideas to picks/picks.json in the repo.
  // Each device adds any pick it hasn't seen yet to the box, so it shows up
  // on the "New to try" shelf (and, when signed in, for everyone sharing it).
  // A pick that was kept, skipped or deleted is never added again here.
  const PICKS_KEY = 'recipe-box:picks-seen';
  async function addPicks(have, set) {
    try {
      const res = await fetch('picks/picks.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const picks = await res.json();
      let seen; try { seen = new Set(JSON.parse(localStorage.getItem(PICKS_KEY)) || []); } catch { seen = new Set(); }
      for (const [id, data] of Object.entries(picks || {})) {
        if (seen.has(id) || !data || !data.title) { seen.add(id); continue; }
        if (!(id in have())) {
          try { await set(id, { ...data, totry: true, created: data.created || Date.now() }); } catch { continue; }
        }
        seen.add(id);
      }
      localStorage.setItem(PICKS_KEY, JSON.stringify([...seen]));
    } catch (e) { console.warn('Could not load new picks', e); }
  }

  // ---------- Device-only storage (no Supabase) ----------
  function localDb() {
    addEventListener('storage', e => {
      if (e.key === LOCAL_KEY) { current = readLocal(); emit(); }
    });
    const save = all => {
      if (!writeLocal(all)) { const err = new Error('Storage is full'); err.code = 'quota_exceeded'; throw err; }
      current = all; emit();
    };
    const api = {
      set: async (id, data) => { const all = readLocal(); all[id] = data; save(all); },
      del: async id => { const all = readLocal(); delete all[id]; save(all); },
      start: async () => { await seeded; current = readLocal(); emit(); addPicks(readLocal, api.set); },
    };
    return api;
  }

  // ---------- Shared online recipe box (Supabase) ----------
  function cloudDb() {
    const CACHE_KEY = 'recipe-box:cloud-copy';
    let user = null, started = false, refreshing = null;

    async function fetchAll() {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await cloud.from('recipes').select('id,data').range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      const all = {};
      for (const r of rows) all[r.id] = r.data;
      return all;
    }

    async function refresh() {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        try {
          current = await fetchAll();
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(current)); } catch {}
          emit();
        } catch (e) {
          if (e && (e.code === '42501' || /permission|row-level/i.test(e.message || ''))) showNotMember();
          else console.warn('Could not reach the recipe box', e);
        } finally { refreshing = null; }
      })();
      return refreshing;
    }

    // Move what this device has into the online box, once per device:
    // everything if the online box is still empty, otherwise only recipes
    // added by hand on this device (not the starter recipes, so ones deleted
    // online don't come back).
    async function moveLocalUp() {
      if (localStorage.getItem(MOVED_KEY) === user.id) return;
      await seeded;
      const local = readLocal();
      const cloudIds = new Set(Object.keys(current));
      const seedSet = new Set(seedIds);
      const ids = Object.keys(local).filter(id =>
        !cloudIds.has(id) && (cloudIds.size === 0 || !seedSet.has(id)));
      for (let i = 0; i < ids.length; i += 200) {
        const rows = ids.slice(i, i + 200).map(id => ({ id, data: local[id] }));
        const { error } = await cloud.from('recipes').upsert(rows);
        if (error) { console.warn('Could not move recipes up', error); return; }
      }
      localStorage.setItem(MOVED_KEY, user.id);
      if (ids.length) await refresh();
    }

    async function begin() {
      if (started) return;
      started = true;
      // Only people on the member list can open the shared box.
      const m = await cloud.from('members').select('email').limit(1);
      if (!m.error && !m.data.length) { showNotMember(); return; }
      hideSignIn();
      showAccount(user.email);
      try { current = JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; if (Object.keys(current).length) emit(); } catch {}
      await refresh();
      await moveLocalUp();
      if (Object.keys(current).length) addPicks(() => current, api.set);
      // Live updates: when the other person changes a recipe, show it here.
      cloud.channel('recipes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes' }, p => {
          if (p.eventType === 'DELETE') delete current[p.old.id];
          else current[p.new.id] = p.new.data;
          emit();
        })
        .subscribe();
      // Phones pause apps in the background: catch up when it comes back.
      document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
      addEventListener('online', refresh);
    }

    const check = r => { if (r.error) { const e = new Error(r.error.message); e.code = r.error.code; throw e; } };
    const api = {
      set: async (id, data) => {
        const before = current[id];
        current = { ...current, [id]: data }; emit();
        try { check(await cloud.from('recipes').upsert({ id, data })); }
        catch (e) { if (before === undefined) delete current[id]; else current[id] = before; emit(); throw e; }
      },
      del: async id => {
        const before = current[id];
        const next = { ...current }; delete next[id]; current = next; emit();
        try { check(await cloud.from('recipes').delete().eq('id', id)); }
        catch (e) { current = { ...current, [id]: before }; emit(); throw e; }
      },
      start: async () => {
        const { data } = await cloud.auth.getSession();
        user = data.session?.user || null;
        cloud.auth.onAuthStateChange((event, session) => {
          if (session?.user && !started) { user = session.user; begin(); }
          if (event === 'SIGNED_OUT') location.reload();
        });
        if (user) begin(); else showSignIn();
      },
    };
    return api;
  }

  // ---------- Sign-in screen ----------
  let box;
  function ui() {
    if (box) return box;
    const css = document.createElement('style');
    css.textContent = `
      #rb-auth{position:fixed;inset:0;z-index:1000;background:var(--top,#d9432b);color:var(--topink,#fff8f2);display:flex;align-items:center;justify-content:center;padding:24px}
      #rb-auth[hidden]{display:none}
      #rb-auth form{width:100%;max-width:360px;display:grid;gap:12px}
      #rb-auth h1{font:400 34px/1.1 'Young Serif',Georgia,serif;margin:0}
      #rb-auth p{margin:0}
      #rb-auth input{font:inherit;padding:12px 14px;border-radius:12px;border:0;color:#22160f;background:#fff8f2}
      #rb-auth button{font:inherit;font-weight:600;padding:12px;border-radius:12px;border:0;cursor:pointer}
      #rb-auth .go{background:var(--sun,#f6b93b);color:var(--sunink,#2a1a08)}
      #rb-auth .alt{background:transparent;color:inherit;border:1px solid #fff8;}
      #rb-auth .msg{min-height:1.5em;font-weight:600}
      #rb-acct{text-align:center;padding:24px 16px 32px;color:var(--mute,#6b5a4e);font-size:14px}
      #rb-acct button{font:inherit;background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer}`;
    document.head.appendChild(css);
    box = document.createElement('div');
    box.id = 'rb-auth';
    box.hidden = true;
    box.innerHTML = `
      <form>
        <h1>Recipe box</h1>
        <p class="lead">Sign in to your shared recipe box.</p>
        <input type="email" name="email" autocomplete="username" placeholder="Email" required>
        <input type="password" name="password" autocomplete="current-password" placeholder="Password (at least 8 characters)" minlength="8" required>
        <button class="go" type="submit">Sign in</button>
        <button class="alt" type="button" data-new>First time here? Create your account</button>
        <p class="msg" role="status"></p>
      </form>`;
    document.body.appendChild(box);
    const form = box.querySelector('form');
    const msg = box.querySelector('.msg');
    let creating = false;
    box.querySelector('[data-new]').addEventListener('click', () => {
      creating = !creating;
      form.querySelector('.go').textContent = creating ? 'Create account' : 'Sign in';
      form.querySelector('[data-new]').textContent = creating ? 'Already have an account? Sign in' : 'First time here? Create your account';
      form.password.autocomplete = creating ? 'new-password' : 'current-password';
      msg.textContent = '';
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const email = form.email.value.trim(), password = form.password.value;
      msg.textContent = creating ? 'Creating your account…' : 'Signing in…';
      if (creating) {
        const { data, error } = await cloud.auth.signUp({
          email, password, options: { emailRedirectTo: location.origin + location.pathname },
        });
        if (error) { msg.textContent = friendly(error); return; }
        if (!data.session) {
          msg.textContent = 'Check your email and tap the link to confirm, then come back here and sign in.';
          creating = false;
          form.querySelector('.go').textContent = 'Sign in';
          form.querySelector('[data-new]').textContent = 'First time here? Create your account';
        }
      } else {
        const { error } = await cloud.auth.signInWithPassword({ email, password });
        if (error) msg.textContent = friendly(error);
      }
    });
    return box;
  }
  const friendly = e => {
    const m = (e && e.message) || '';
    if (/invalid login/i.test(m)) return 'That email and password don\'t match. Try again, or create your account first.';
    if (/not confirmed/i.test(m)) return 'Please confirm your email first. Look for the email from Supabase and tap its link.';
    if (/already registered/i.test(m)) return 'There\'s already an account with that email. Tap "Already have an account? Sign in".';
    if (/rate limit/i.test(m)) return 'Too many tries for now. Please wait a few minutes and try again.';
    if (/fetch|network/i.test(m)) return 'Couldn\'t reach the recipe box. Check your connection and try again.';
    return m || 'Something went wrong. Please try again.';
  };
  const whenReady = fn => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', fn) : fn();
  function showSignIn() { whenReady(() => { ui().hidden = false; }); }
  function hideSignIn() { whenReady(() => { if (box) box.hidden = true; }); }
  function showNotMember() {
    whenReady(() => {
      ui().hidden = false;
      box.querySelector('.lead').textContent = 'You\'re signed in, but this email isn\'t on the recipe box\'s member list yet. Ask the owner to add it.';
      box.querySelector('.msg').innerHTML = '';
      const out = document.createElement('button');
      out.className = 'alt'; out.type = 'button'; out.textContent = 'Sign out';
      out.addEventListener('click', () => cloud.auth.signOut());
      box.querySelector('.msg').appendChild(out);
    });
  }
  function showAccount(email) {
    whenReady(() => {
      if (document.getElementById('rb-acct')) return;
      ui();
      const el = document.createElement('div');
      el.id = 'rb-acct';
      const who = document.createElement('span');
      who.textContent = 'Signed in as ' + email + ' · ';
      const out = document.createElement('button');
      out.type = 'button'; out.textContent = 'Sign out';
      out.addEventListener('click', () => cloud.auth.signOut());
      el.append(who, out);
      document.body.appendChild(el);
    });
  }

  // Reads a recipe from a website link through the fetch-recipe helper in Supabase.
  if (cloud) {
    window.recipeBoxCloud = {
      async fetchRecipe(url) {
        const { data, error } = await cloud.functions.invoke('fetch-recipe', { body: { url } });
        if (error || !data || (!data.recipe && !data.caption)) return null;
        return data; // { recipe } from a website, or { caption } from a social post
      },
    };
  }

  const store = cloud ? cloudDb() : localDb();
  let startedOnce = null;
  const db = {
    collection(name) {
      if (name !== 'recipes') throw new Error('Unknown collection ' + name);
      return {
        doc(id) {
          return { set: data => store.set(id, data), delete: () => store.del(id) };
        },
        onSnapshot(onNext) {
          listeners.add(onNext);
          startedOnce = startedOnce || store.start();
          if (Object.keys(current).length) setTimeout(emit, 0);
          return () => listeners.delete(onNext);
        },
      };
    },
  };

  // Recipe import with AI and photo uploads are Claude-only for now, so they
  // report as unavailable and the app falls back to its manual forms.
  window.claude = { use: async what => (what === 'db' ? db : null) };
})();
