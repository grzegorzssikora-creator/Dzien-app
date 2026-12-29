// Wersja pokazowa: zamiast bazy na serwerze pamięć tej przeglądarki.
const KEY = 'grafik-demo-3'; let snap;
export const store = { rec: new Map(), teams: [], joined: [], at: null };
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...store, rec: [...store.rec] })); } catch { } };
export const restore = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); if (!x) return false; Object.assign(store, x, { rec: new Map(x.rec) }); return true; } catch { return false; } };
export const wipe = () => { try { localStorage.removeItem(KEY); } catch { } Object.assign(store, { rec: new Map(), teams: [], joined: [], inv: {}, at: null }); };
export const db = { exec(s) { if (s.startsWith('BEGIN')) snap = new Map(store.rec); else if (s === 'ROLLBACK') store.rec = snap; } };
const k = (t, tab, id) => `${t}|${tab}|${id}`;
export const all = (s, t, tab) => [...store.rec].filter(([x]) => x.startsWith(`${t}|${tab}|`)).map(([, json]) => ({ json }));
export const run = (s, t, tab, id, json) => { s.startsWith('DELETE') ? store.rec.delete(k(t, tab, id)) : store.rec.set(k(t, tab, id), json); };
export const one = (s, t) => { if (s.includes('RETURNING')) { const n = +(store.rec.get(k(t, 'meta', 'seq')) || 0) + 1; store.rec.set(k(t, 'meta', 'seq'), String(n)); return { n }; } return store.teams.find(x => x.id === t); };
