/* Usernames and saved slips. No passwords: a username only keeps slips apart, it does not keep them private.
   Everything is kept on this device. If CLOUD is set to a Firebase Realtime Database address, the same record is also
   stored there under the username, which makes names unique for everyone and brings slips to other devices. */
(function (root) {
  const CLOUD = '';
  const RULE = /^[a-z0-9_]{3,20}$/i, MAX = 150;
  const str = (x, n = 80) => typeof x === 'string' ? x.slice(0, n) : '', num = x => typeof x === 'number' && Number.isFinite(x) ? x : null;
  const RES = ['won', 'lost', 'push'], TYPES = ['ml', 'spread', 'total', 'prop'];
  /* Records can come from the internet, so rebuild them field by field and drop anything unexpected. */
  function cleanLeg(l) {
    if (!l || !TYPES.includes(l.type) || !/^([A-Z]{2,3}@[A-Z]{2,3}|[a-z]{2,8}-\d{4,12})$/.test(l.game) || num(l.price) == null || Math.abs(l.price) < 100 || num(l.p) == null) return null;
    const own = l.game.includes('@'), [away, home] = own ? l.game.split('@') : [str(l.away, 6), str(l.home, 6)], col = x => Array.isArray(x) && x.length === 2 && x.every(c => /^[0-9a-f]{6}$/.test(c)) ? x : undefined, o = { id: str(l.id, 140), game: l.game, away, home, type: l.type, side: str(l.side, 8), line: num(l.line), price: l.price, p: l.p, label: str(l.label), result: RES.includes(l.result) ? l.result : null };
    if (own ? l.sport === 'nfl' : /^[a-z]{2,8}$/.test(l.sport)) Object.assign(o, { sport: l.sport, an: str(l.an, 30), hn: str(l.hn, 30), k: str(l.k, 30), ac: col(l.ac), hc: col(l.hc) }); else if (!own) return null;
    if (l.tw) o.tw = true; if (/^\d{4}\|[\w ]{1,30}$/.test(l.wk)) o.wk = l.wk;
    if (l.type === 'prop') Object.assign(o, { player: str(l.player, 50), team: str(l.team, 3), num: num(l.num), stat: str(l.stat, 10), book: str(l.book, 30) });
    return o;
  }
  function cleanSlip(s) {
    if (!s || !/^[a-z0-9]{6,24}$/.test(s.id) || !Array.isArray(s.legs)) return null;
    const legs = s.legs.slice(0, 40).map(cleanLeg); if (!legs.length || legs.includes(null) || num(s.price) == null || Math.abs(s.price) < 100) return null;
    return { id: s.id, at: str(s.at, 30), season: num(s.season), week: num(s.week) ?? str(s.week, 30), price: s.price, own: !!s.own, stake: Math.min(1e6, Math.max(0, num(s.stake) || 0)), p: num(s.p) || 0, legs };
  }
  function clean(r) {
    r = r && typeof r === 'object' ? r : {};
    const del = (Array.isArray(r.del) ? r.del : []).filter(x => /^[a-z0-9]{6,24}$/.test(x)).slice(-300);
    return { slips: (Array.isArray(r.slips) ? r.slips : []).map(cleanSlip).filter(s => s && !del.includes(s.id)).slice(-MAX), del, draft: r.draft && typeof r.draft === 'object' && !Array.isArray(r.draft) ? r.draft : null, draftAt: num(r.draftAt) || 0 };
  }
  /* Two devices may both have changes: keep every slip from both, except deleted ones, and the newer settings. */
  function merge(a, b) {
    const by = {}; for (const s of [...a.slips, ...b.slips]) { const o = by[s.id]; by[s.id] = !o ? s : { ...o, legs: o.legs.map((l, i) => l.result ? l : { ...l, result: s.legs[i]?.result || null }) }; }
    const n = b.draftAt > a.draftAt ? b : a;
    return clean({ slips: Object.values(by).sort((x, y) => x.at < y.at ? -1 : 1), del: [...new Set([...a.del, ...b.del])], draft: n.draft, draftAt: n.draftAt });
  }
  function make({ storage, fetch, cloud = CLOUD }) {
    const read = k => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } }, write = (k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
    const key = n => 'pp:user:' + n.toLowerCase(), url = n => cloud.replace(/\/+$/, '') + '/users/' + n.toLowerCase() + '.json';
    let me = read('pp:me'), rec = null, claimed = false;
    const load = n => { const r = read(key(n)); claimed = !!r?.claimed; rec = clean(r); };
    if (typeof me === 'string' && RULE.test(me)) load(me); else me = null;
    const keep = () => write(key(me), { name: me, claimed, ...rec });
    async function pull(n) {
      const r = await fetch(url(n), { headers: { 'X-Firebase-ETag': 'true' }, cache: 'no-store' }); if (!r.ok) throw Error('storage ' + r.status);
      const body = await r.json(); let v = null; if (typeof body === 'string') try { v = JSON.parse(body); } catch { v = {}; }
      return { exists: body !== null, rec: clean(v), tag: r.headers.get('ETag') };
    }
    const push = (n, tag) => fetch(url(n), { method: 'PUT', headers: { 'Content-Type': 'application/json', 'if-match': tag }, body: JSON.stringify(JSON.stringify(rec)) });
    /* 'ok' | 'device' (no cloud) | 'taken' (someone already has this name) | throws when offline */
    async function sync() {
      if (!me) return 'none'; if (!cloud) return 'device';
      const n = me;
      for (let i = 0; i < 4; i++) {
        const far = await pull(n); if (me !== n) return 'none';
        if (far.exists && !claimed) return 'taken';
        const before = JSON.stringify(far.rec); if (far.exists) rec = merge(rec, far.rec);
        if (!far.exists || JSON.stringify(rec) !== before) { const r = await push(n, far.exists ? far.tag : 'null_etag'); if (r.status === 412) continue; if (!r.ok) throw Error('storage ' + r.status); }
        if (me !== n) return 'none'; claimed = true; keep(); return 'ok';
      }
      throw Error('storage busy');
    }
    /* mine: the person says the name is already theirs. */
    async function open(name, mine) {
      name = String(name).trim(); if (!RULE.test(name)) return 'invalid';
      const here = read(key(name));
      if (!cloud) { if (here && !mine) return 'taken'; if (!here && mine) return 'missing'; }
      else { const far = await pull(name); if (far.exists && !mine) return 'taken'; if (!far.exists && mine && !here) return 'missing'; }
      me = here?.name && RULE.test(here.name) ? here.name : name; load(me); if (mine) claimed = true; write('pp:me', me); keep(); return cloud ? sync() : 'device';
    }
    return {
      cloud: !!cloud, open, sync, get name() { return me; }, get slips() { return rec ? rec.slips : []; }, get draft() { return rec && rec.draft; }, get draftAt() { return rec ? rec.draftAt : 0; },
      add(s) { const c = cleanSlip(s); if (!c) return false; rec.slips = [...rec.slips, c].slice(-MAX); return keep(); },
      remove(id) { rec.slips = rec.slips.filter(s => s.id !== id); rec.del = [...rec.del, id].slice(-300); return keep(); },
      setDraft(d, now = Date.now()) { if (!me || JSON.stringify(d) === JSON.stringify(rec.draft)) return false; rec.draft = d; rec.draftAt = now; keep(); return true; },
      saveResults() { return me ? keep() : false; },
      leave() { me = null; rec = null; claimed = false; try { storage.removeItem('pp:me'); } catch {} }
    };
  }
  const api = { make, clean, cleanSlip, merge, RULE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Accounts = api;
})(typeof window !== 'undefined' ? window : globalThis);
