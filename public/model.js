/* Parlay model. Used by the page (window.Model) and by the daily refresh (require('./model.js')).
   1. Remove the sportsbook's cut from each price to get the market's true probability.
   2. Build an independent forecast from season scoring, home field and injury adjustments.
   3. Blend them (market does most of the work), then price every leg and combine legs from different games. */
(function (root) {
  const HOME = 1.5, SD = 13.2, SD_TOTAL = 13.5, SHRINK = 0.75, TRUST = 0.15;
  const dec = a => a > 0 ? 1 + a / 100 : 1 + 100 / -a;
  const amer = d => d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1));
  const fair = (x, y) => { const i = 1 / dec(x), j = 1 / dec(y); return i / (i + j); };
  function cdf(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989422804 * Math.exp(-z * z / 2);
    const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - q : q;
  }
  function inv(p) { let a = -6, b = 6; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; cdf(m) < p ? a = m : b = m; } return (a + b) / 2; }
  const games = t => t.w + t.l + (t.t || 0);
  const rating = t => SHRINK * (t.pf - t.pa) / games(t);

  function forecast(g, teams) {
    const a = teams[g.away], h = teams[g.home], adj = g.adj || {};
    const margin = rating(h) - rating(a) + (g.neutral ? 0 : HOME) + (adj.home || 0) - (adj.away || 0);
    const total = (a.pf / games(a) + h.pa / games(h) + h.pf / games(h) + a.pa / games(a)) / 2 + (adj.total || 0);
    return { margin, total };
  }
  /* All six legs of a game. Spread is the HOME line: -3.5 means home favored by 3.5. */
  function legs(g, teams, trust = TRUST) {
    const f = forecast(g, teams), out = [];
    const add = (type, side, line, price, p, market) => {
      const label = type === 'ml' ? side + ' to win' : type === 'spread' ? side + ' ' + (line > 0 ? '+' : '') + (line || 'PK') : side + ' ' + line;
      out.push({ id: g.id + '|' + type + '|' + side, game: g.id, type, side, line, price, p, market, ev: p * dec(price) - 1, label });
    };
    /* A line that has moved a lot means the market knows something season stats don't: fade our own view to zero at 5 points. */
    const w = (now, open) => trust * Math.max(0, 1 - Math.abs((open == null ? now : open) - now) / 5);
    const mix = (z, own, k) => cdf((1 - k) * z + k * own), ks = w(g.spread, g.openSpread), kt = w(g.total, g.openTotal);
    if (g.ml) {
      const m = fair(g.ml[1], g.ml[0]), p = mix(inv(m), f.margin / SD, ks);
      add('ml', g.away, null, g.ml[0], 1 - p, 1 - m); add('ml', g.home, null, g.ml[1], p, m);
    }
    if (g.spread != null && g.spreadPx) {
      const m = fair(g.spreadPx[1], g.spreadPx[0]), p = mix(inv(m), (f.margin + g.spread) / SD, ks);
      add('spread', g.away, -g.spread, g.spreadPx[0], 1 - p, 1 - m); add('spread', g.home, g.spread, g.spreadPx[1], p, m);
    }
    if (g.total && g.totalPx) {
      const m = fair(g.totalPx[0], g.totalPx[1]), p = mix(inv(m), (f.total - g.total) / SD_TOTAL, kt);
      add('total', 'Over', g.total, g.totalPx[0], p, m); add('total', 'Under', g.total, g.totalPx[1], 1 - p, 1 - m);
    }
    return out;
  }
  function combine(ls) {
    const p = ls.reduce((s, l) => s * l.p, 1), d = ls.reduce((s, l) => s * dec(l.price), 1);
    return { legs: ls, p, dec: d, price: amer(d), fairPrice: amer(1 / p), ev: p * d - 1, sameGame: new Set(ls.map(l => l.game)).size < ls.length };
  }
  /* Best n legs by score. One per game first; only if there aren't enough games, add a second kind of bet
     (or another player) from the same game. Those legs affect each other, so such a ticket is marked sameGame. */
  const slot = l => l.game + '|' + (l.type === 'prop' ? l.player : l.type === 'total' ? 't' : 's');
  function top(ls, n, score) {
    const s = [...ls].sort((a, b) => score(b) - score(a)), out = [], games = new Set(), slots = new Set();
    for (const key of [l => games.has(l.game), l => slots.has(slot(l))]) for (const l of s) { if (out.length === n) break; if (!key(l) && !out.includes(l)) { games.add(l.game); slots.add(slot(l)); out.push(l); } }
    return out.length === n ? combine(out) : null;
  }
  function picks(data, o = {}) {
    const n = o.legs || 3, types = o.types || ['ml', 'spread', 'total'], now = o.now || Date.now(), skip = o.skipUnsettled !== false;
    const all = data.games.filter(g => Date.parse(g.kickoff) > now && !(skip && g.unsettled)).flatMap(g => legs(g, data.teams, o.trust)).filter(l => types.includes(l.type));
    return {
      safest: top(all, n, l => l.p),
      value: top(all.filter(l => l.p >= 0.4), n, l => l.ev),
      longshot: top(all.filter(l => l.price >= 110), n, l => l.ev)
    };
  }
  /* ---- Player props ----
     Yards use a bell curve around the market's middle; catches and passing touchdowns use a Poisson count.
     HOLD is a typical book's cut on a two-way prop; TD_HOLD is larger because only the "yes" side is posted. */
  const HOLD = 1.065, TD_HOLD = 1.12;
  const STAT = { passYds: 'passing yards', passTd: 'passing TDs', rushYds: 'rushing yards', recYds: 'receiving yards', rec: 'catches', td: 'to score a TD' };
  const KIND = { passYds: 'yards', rushYds: 'yards', recYds: 'yards', rec: 'catches', passTd: 'tds', td: 'tds' };
  const spreadOf = (s, c) => s === 'passYds' ? 62 : s === 'rushYds' ? 5 + 0.42 * c : 6 + 0.5 * c;
  const over = (lam, line) => { let t = Math.exp(-lam), s = t; for (let k = 1; k <= Math.floor(line); k++) { t *= lam / k; s += t; } return 1 - s; };
  function lambda(p, line) { let a = 0.01, b = 25; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; over(m, line) < p ? a = m : b = m; } return (a + b) / 2; }
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  /* Market middle from several books' over/under pairs, and the value of one quote against it. */
  function propCenter(stat, mid, pairs) {
    const sd = spreadOf(stat, mid), y = KIND[stat] === 'yards';
    return avg(pairs.map(([o, u]) => { const p = fair(o.price, u.price); return y ? o.line + sd * inv(p) : lambda(p, o.line); }));
  }
  function propEV(stat, mid, c, side, q) { const p = KIND[stat] === 'yards' ? cdf((c - q.line) / spreadOf(stat, mid)) : over(c, q.line); return (side === 'over' ? p : 1 - p) * dec(q.price) - 1; }
  function propLegs(r, trust = TRUST) {
    const out = [], base = { game: r.game, type: 'prop', player: r.player, num: r.num == null ? null : r.num, team: r.team, stat: r.stat, kind: KIND[r.stat], flag: r.flag || null };
    const add = (side, line, q, p) => out.push({ ...base, id: ['p', r.game, r.player, r.stat, side].join('|'), side, line, price: q.price, book: q.book, p, ev: p * dec(q.price) - 1,
      label: r.stat === 'td' ? r.player + ' to score a TD' : r.player + ' ' + side.toLowerCase() + ' ' + line + ' ' + STAT[r.stat] });
    if (r.stat === 'td') { const m = 1 / dec(r.yes.price) / TD_HOLD; add('Yes', null, r.yes, (1 - trust) * m + trust * (r.proj == null ? m : r.proj)); return out; }
    const po = 1 / dec(r.over.price) / HOLD, pu = 1 / dec(r.under.price) / HOLD, yards = KIND[r.stat] === 'yards';
    const sd = spreadOf(r.stat, r.mid);
    const market = r.center != null ? r.center : yards ? avg([r.over.line + sd * inv(po), r.under.line - sd * inv(pu)]) : avg([lambda(po, r.over.line), lambda(1 - pu, r.under.line)]);
    const c = r.proj == null ? market : (1 - trust) * market + trust * r.proj, P = l => yards ? cdf((c - l) / sd) : over(c, l);
    add('Over', r.over.line, r.over, P(r.over.line)); add('Under', r.under.line, r.under, 1 - P(r.under.line));
    return out;
  }
  /* A parlay is placed at one sportsbook, so each ticket only uses legs priced at the same book. */
  function propPicks(props, data, o = {}) {
    const n = o.legs || 3, kinds = o.kinds || ['yards', 'catches', 'tds'], now = o.now || Date.now(), skip = o.skipUnsettled !== false;
    const open = new Set(data.games.filter(g => Date.parse(g.kickoff) > now).map(g => g.id));
    const all = props.rows.filter(r => open.has(r.game) && !(skip && r.flag)).flatMap(r => propLegs(r, o.trust)).filter(l => kinds.includes(l.kind));
    const books = o.book ? [o.book] : [...new Set(all.map(l => l.book))];
    const best = (f, score, by) => books.map(b => { const t = top(all.filter(l => l.book === b && f(l)), n, score); return t && { ...t, book: b }; }).filter(Boolean).sort((a, b) => b[by] - a[by])[0] || null;
    return { safest: best(() => true, l => l.p, 'p'), value: best(l => l.p >= 0.4, l => l.ev, 'ev'), longshot: best(l => l.price >= 110, l => l.ev, 'ev') };
  }
  function checkProps(props, data) {
    const e = [], ids = new Set(data.games.map(g => g.id)), seen = new Set();
    for (const r of props.rows) {
      const k = r.player + ' ' + r.stat; if (seen.has(k)) e.push(k + ': duplicate'); seen.add(k);
      if (!ids.has(r.game) || !r.game.split('@').includes(r.team)) e.push(k + ': wrong game or team');
      const q = r.stat === 'td' ? [r.yes] : [r.over, r.under];
      if (q.some(x => !x || typeof x.price !== 'number' || Math.abs(x.price) < 100 || !x.book)) { e.push(k + ': bad price'); continue; }
      if (r.stat !== 'td') { const h = q.reduce((s, x) => s + 1 / dec(x.price), 0); if (r.over.line === r.under.line && (h < 0.99 || h > 1.13)) e.push(k + ': prices do not fit together (' + h.toFixed(3) + ')'); if (r.over.line > r.under.line) e.push(k + ': over line above under line'); }
    }
    return e;
  }
  /* scores: {gameId:[away,home]}, stats: {'Player|stat': number or 'DNP'} -> 'won' | 'lost' | 'push' | null */
  function gradeLeg(l, g, scores, stats) {
    if (l.type === 'prop') { const v = (stats || {})[l.player + '|' + l.stat]; if (v == null) return null; if (v === 'DNP') return 'push'; if (l.stat === 'td') return v > 0 ? 'won' : 'lost'; const d = (v - l.line) * (l.side === 'Over' ? 1 : -1); return d > 0 ? 'won' : d < 0 ? 'lost' : 'push'; }
    const s = scores[l.game]; if (!s) return null;
    if (s[0] == null) return 'push'; // called off
    const side = l.side === g.home ? s[1] - s[0] : s[0] - s[1];
    const x = l.type === 'total' ? (s[0] + s[1] - l.line) * (l.side === 'Over' ? 1 : -1) : side + (l.type === 'spread' ? l.line : 0);
    return x > 0 ? 'won' : x < 0 || (l.tw && l.type === 'ml') ? 'lost' : 'push'; // tw: three-way price, so a draw loses
  }
  const saved = (l, g) => ({ game: l.game, away: g.away, home: g.home, type: l.type, side: l.side, line: l.line, price: l.price, p: l.p, label: l.label, ...(l.type === 'prop' ? { player: l.player, num: l.num, team: l.team, stat: l.stat, book: l.book } : {}), result: null });
  /* Saves the week's parlays once, before its first game: "most likely to hit" at 2 to 6 legs, and the 3-leg value and long-shot tickets. */
  function lock(data, history, now, props) {
    if (history.some(h => h.season === data.season && h.week === data.week && h.style !== 'pick')) return history;
    const gm = Object.fromEntries(data.games.map(g => [g.id, g])), at = new Date(now || Date.now()).toISOString();
    const add = (style, t) => { if (t && !t.sameGame) history.push({ season: data.season, week: data.week, style, locked: at, p: t.p, price: t.price, result: null, legs: t.legs.map(l => saved(l, gm[l.game])) }); };
    for (const legs of [2, 3, 4, 5, 6]) {
      const t = picks(data, { now, legs }), q = props && props.week === data.week ? propPicks(props, data, { now, legs }) : {};
      add('safest', t.safest); add('p-safest', q.safest);
      if (legs === 3) { add('value', t.value); add('longshot', t.longshot); add('p-value', q.value); add('p-longshot', q.longshot); }
    }
    return history;
  }
  /* One winner pick per game, kept current until kickoff and then frozen. */
  function lockPicks(data, history, now) {
    for (const g of data.games) {
      const left = Date.parse(g.kickoff) - now; if (left <= 0 || left > 864e5 || !g.ml) continue;
      const l = legs(g, data.teams).filter(x => x.type === 'ml').sort((a, b) => b.p - a.p)[0];
      const row = { season: data.season, week: data.week, style: 'pick', locked: new Date(now).toISOString(), p: l.p, price: l.price, result: null, legs: [saved(l, g)] };
      const i = history.findIndex(h => h.style === 'pick' && h.season === data.season && h.week === data.week && h.legs[0].game === g.id);
      if (i < 0) history.push(row); else if (!history[i].result) history[i] = row;
    }
    return history;
  }
  /* Grades saved tickets. A ticket is lost at its first miss, but every leg still gets graded. A push drops the leg. */
  function settle(history, scores, stats) {
    for (const h of history) {
      for (const l of h.legs) if (!l.result) l.result = gradeLeg(l, l, scores, stats);
      if (h.result) continue;
      const r = h.legs.map(l => l.result);
      if (r.includes('lost')) { h.result = 'lost'; h.units = -1; }
      else if (r.every(Boolean)) { const w = h.legs.filter(l => l.result === 'won'); h.result = w.length ? 'won' : 'push'; h.units = w.reduce((s, l) => s * dec(l.price), 1) - 1; }
    }
    return history;
  }
  /* Hit rates. A parlay counts only when all its games are done; otherwise early misses would drag the number down mid-week. */
  function accuracy(history) {
    const done = h => h.legs.every(l => l.result) && h.result !== 'push', rate = a => ({ n: a.length, hit: a.filter(h => h.result === 'won').length, expected: a.reduce((s, h) => s + h.p, 0) });
    const par = history.filter(h => /^(p-)?safest$/.test(h.style) && done(h));
    return { parlays: rate(par), bySize: [2, 3, 4, 5, 6].map(k => ({ legs: k, ...rate(par.filter(h => h.legs.length === k)) })), picks: rate(history.filter(h => h.style === 'pick' && done(h))) };
  }
  /* ---- Every sport, and only parlays above 50% ----
     Outside the NFL there is no forecast of our own: the chance is the market's, with the book's cut removed. */
  const MIN = 0.505; // so every parlay shown rounds to 51% or more
  const line = n => (n > 0 ? '+' : '') + (n || 'PK');
  const dayET = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  function sportLegs(g) {
    const out = [], base = { game: g.id, sport: g.s, k: g.k, away: g.a.c, home: g.h.c, an: g.a.n, hn: g.h.n, ac: g.a.col, hc: g.h.col, ...(g.dr ? { tw: true } : {}) };
    const add = (type, key, side, ln, price, p, label) => out.push({ ...base, id: g.id + '|' + type + '|' + key, type, side, line: ln, price, p, ev: p * dec(price) - 1, label });
    if (g.ml) {
      const i = g.ml.concat(g.dr || []).map(x => 1 / dec(x)), t = i.reduce((a, b) => a + b, 0);
      add('ml', 'a', g.a.c, null, g.ml[0], i[0] / t, g.a.n + ' to win'); add('ml', 'h', g.h.c, null, g.ml[1], i[1] / t, g.h.n + ' to win');
    }
    if (g.spx) { const p = fair(g.spx[1], g.spx[0]); add('spread', 'a', g.a.c, -g.sp, g.spx[0], 1 - p, g.a.n + ' ' + line(-g.sp)); add('spread', 'h', g.h.c, g.sp, g.spx[1], p, g.h.n + ' ' + line(g.sp)); }
    if (g.tpx) { const p = fair(g.tpx[0], g.tpx[1]); add('total', 'o', 'Over', g.t, g.tpx[0], p, 'Over ' + g.t); add('total', 'u', 'Under', g.t, g.tpx[1], 1 - p, 'Under ' + g.t); }
    return out;
  }
  /* All bets on games that haven't started, NFL included, in one shape. */
  function pool(data, sports, o = {}) {
    const now = o.now || Date.now(), nm = (t, l) => l.type === 'total' ? l.label : l.label.replace(l.side, t[l.side].name);
    const nfl = (data ? data.games : []).filter(g => Date.parse(g.kickoff) > now && data.teams[g.away] && data.teams[g.home]).flatMap(g => legs(g, data.teams, o.trust).map(l => ({ ...l, sport: 'nfl', k: g.kickoff, away: g.away, home: g.home, an: data.teams[g.away].name, hn: data.teams[g.home].name, wk: data.season + '|' + data.week, label: nm(data.teams, l), ...(g.unsettled ? { unsettled: true } : {}) })));
    return nfl.concat((sports ? sports.games : []).filter(g => Date.parse(g.k) > now).flatMap(sportLegs));
  }
  /* Best n bets, one per game, that together stay above 50%.
     safe: highest chance. pay: biggest payout. value: least given up to the book.
     For the last two, each bet uses up part of a fixed allowance (the chance can fall no further than 50%), so this
     fills that allowance the best way, game by game, instead of guessing. */
  const BINS = 700;
  function over50(ls, n, goal, min = MIN) {
    const by = {}; for (const l of ls) if (l.p > min) (by[l.game] ??= []).push(l);
    const gs = Object.values(by); if (n < 2 || gs.length < n) return null;
    const safe = combine(gs.map(g => g.reduce((a, b) => b.p > a.p ? b : a)).sort((a, b) => b.p - a.p).slice(0, n));
    if (!(safe.p > min)) return null; if (goal === 'safe') return safe;
    const of = goal === 'value' ? t => t.ev : t => t.dec, room = -Math.log(min), W = BINS + 1;
    const worth = l => Math.log(dec(l.price)) + (goal === 'value' ? Math.log(l.p) : 0), top = new Float64Array((n + 1) * W).fill(-Infinity), pick = [];
    top.fill(0, 0, W);
    for (const g of gs) { const ch = new Uint8Array((n + 1) * W), it = g.map(l => [Math.ceil(-Math.log(l.p) / room * BINS), worth(l)]);
      for (let k = n; k; k--) for (let b = BINS; b >= 0; b--) it.forEach(([c, v], i) => { if (c > b) return; const x = top[(k - 1) * W + b - c] + v; if (x > top[k * W + b]) { top[k * W + b] = x; ch[k * W + b] = i + 1; } });
      pick.push([g, it, ch]); }
    let best = safe;
    if (top[n * W + BINS] > -Infinity) { const got = []; for (let i = gs.length - 1, k = n, b = BINS; i >= 0 && k; i--) { const [g, it, ch] = pick[i], c = ch[k * W + b]; if (c) { got.push(g[c - 1]); b -= it[c - 1][0]; k--; } } const t = combine(got); if (got.length === n && t.p > min && of(t) > of(best)) best = t; }
    // The allowance is measured in small steps, so finish with exact single swaps.
    for (let go = true, i = 0; go && i < 40; i++) { go = false;
      for (const out of best.legs) { const rest = best.legs.filter(l => l !== out), used = new Set(rest.map(l => l.game)), rp = rest.reduce((s, l) => s * l.p, 1);
        for (const l of ls) if (!used.has(l.game) && rp * l.p > min) { const t = combine([...rest, l]); if (of(t) > of(best) + 1e-9) { best = t; go = true; } } if (go) break; } }
    return combine([...best.legs].sort((a, b) => b.p - a.p));
  }
  const same = (a, b) => a && b && a.legs.map(l => l.id).sort().join() === b.legs.map(l => l.id).sort().join();
  function tickets(ls, n, min) {
    const out = { safe: over50(ls, n, 'safe', min), pay: over50(ls, n, 'pay', min), value: over50(ls, n, 'value', min) };
    if (same(out.pay, out.safe)) out.pay = null; if (same(out.value, out.safe) || same(out.value, out.pay)) out.value = null; return out;
  }
  /* The most picks that still leave a better than 50% parlay. */
  function mostPicks(ls, cap = 16) { let n = 0; for (let k = 2; k <= cap && over50(ls, k, 'safe'); k++) n = k; return n; }
  /* Player parlays have to sit at one sportsbook. */
  function propTickets(ls, n, book) {
    const out = {}; for (const b of book ? [book] : [...new Set(ls.map(l => l.book))]) { const t = tickets(ls.filter(l => l.book === b), n); for (const k in t) if (t[k] && (!out[k] || (k === 'safe' ? t[k].p > out[k].p : k === 'pay' ? t[k].dec > out[k].dec : t[k].ev > out[k].ev))) out[k] = { ...t[k], book: b }; }
    return out;
  }
  const slim = l => { const o = {}; for (const k of ['game', 'sport', 'type', 'side', 'line', 'price', 'p', 'label', 'away', 'home', 'an', 'hn', 'ac', 'hc', 'tw', 'wk']) if (l[k] != null) o[k] = k === 'p' ? Math.round(l.p * 1e4) / 1e4 : l[k]; return { ...o, result: null }; };
  /* Saves each day's parlays once, before the games, so the record can't be rewritten afterward. */
  function lockDay(record, ls, now) {
    const d = dayET(now), hour = Number(new Date(now).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' }));
    const today = ls.filter(l => dayET(l.k) === d && !l.unsettled), have = new Set(record.tickets.filter(t => t.d === d).map(t => t.pool));
    for (const s of ['all', ...new Set(today.map(l => l.sport))]) {
      const mine = s === 'all' ? today : today.filter(l => l.sport === s); if (have.has(s) || !mine.length) continue;
      if (hour < 10 && Math.min(...mine.map(l => Date.parse(l.k))) - now > 54e5) continue;
      const add = (kind, t) => { if (t && !record.tickets.some(x => x.d === d && x.legs.length === t.legs.length && x.legs.every(a => t.legs.some(b => a.game === b.game && a.type === b.type && a.side === b.side)))) record.tickets.push({ d, pool: s, kind, at: new Date(now).toISOString(), p: t.p, price: t.price, result: null, legs: t.legs.map(slim) }); };
      for (const n of s === 'all' ? [2, 3, 4, 5, 6] : [3]) add('safe', over50(mine, n, 'safe'));
      add('pay', over50(mine, 3, 'pay')); if (s !== 'all' && !over50(mine, 3, 'safe')) add('safe', over50(mine, 2, 'safe'));
    }
    return record;
  }
  /* results: {games: {id: [away, home]}, 'season|week': {scores, stats}} */
  const gradeAny = (l, results, wk) => l.sport && l.sport !== 'nfl' ? gradeLeg(l, l, results.games || {}, {}) : gradeLeg(l, l, results[l.wk || wk]?.scores || {}, results[l.wk || wk]?.stats || {});
  function gradeDay(record, results) {
    for (const t of record.tickets) { if (t.result && t.legs.every(l => l.result)) continue;
      for (const l of t.legs) if (!l.result) l.result = gradeAny(l, results);
      const r = t.legs.map(l => l.result); t.result = r.includes('lost') ? 'lost' : r.every(Boolean) ? r.includes('won') ? 'won' : 'push' : null; }
    return record;
  }
  /* Keep 45 days of tickets in full; older finished ones become counts. */
  const key = t => [t.pool, t.kind, t.legs.length].join('|');
  function trimRecord(record, now) {
    const cut = dayET(now - 45 * 864e5); record.old ??= {};
    record.tickets = record.tickets.filter(t => { if (t.d >= cut) return true; if (t.legs.every(l => l.result) && t.result !== 'push') { const o = record.old[key(t)] ??= { n: 0, hit: 0, expected: 0 }; o.n++; o.hit += t.result === 'won'; o.expected += t.p; } return false; });
    return record;
  }
  function recordStats(record) {
    const rows = Object.entries(record?.old || {}).map(([k, v]) => ({ k: k.split('|'), ...v })).concat((record?.tickets || []).filter(t => t.legs.every(l => l.result) && t.result !== 'push').map(t => ({ k: key(t).split('|'), n: 1, hit: +(t.result === 'won'), expected: t.p })));
    const sum = f => rows.filter(x => f(...x.k)).reduce((a, x) => ({ n: a.n + x.n, hit: a.hit + x.hit, expected: a.expected + x.expected }), { n: 0, hit: 0, expected: 0 });
    return { total: sum(() => true), sport: s => sum(p => p === s), size: n => sum((p, k, z) => +z === n) };
  }
  /* Problems that should stop a refresh from publishing. */
  function check(data) {
    const e = [];
    if (!data.games.length) e.push('no games');
    for (const g of data.games) {
      for (const t of [g.away, g.home]) if (!data.teams[t]) e.push(g.id + ': no team stats for ' + t);
      if (isNaN(Date.parse(g.kickoff))) e.push(g.id + ': bad kickoff');
      if (!g.ml && g.spread == null) e.push(g.id + ': no odds');
      for (const [k, v] of [['ml', g.ml], ['spreadPx', g.spreadPx], ['totalPx', g.totalPx]]) if (v) {
        if (v.some(x => typeof x !== 'number' || Math.abs(x) < 100)) { e.push(g.id + ': bad ' + k); continue; }
        const hold = 1 / dec(v[0]) + 1 / dec(v[1]); if (hold < 1 || hold > 1.12) e.push(g.id + ': ' + k + ' prices do not fit together (' + hold.toFixed(3) + ')');
      }
      if (g.ml && g.spread != null && Math.abs(inv(fair(g.ml[1], g.ml[0])) * SD + g.spread) > 3) e.push(g.id + ': moneyline and spread disagree');
      const a = g.adj || {}; if (Math.abs(a.home || 0) > 6 || Math.abs(a.away || 0) > 6) e.push(g.id + ': injury adjustment over 6');
    }
    return e;
  }
  const api = { dec, amer, forecast, legs, combine, picks, lock, lockPicks, accuracy, slot, gradeLeg, settle, check, propCenter, propEV, propLegs, propPicks, checkProps, STAT, TRUST, MIN, dayET, sportLegs, pool, over50, tickets, mostPicks, propTickets, lockDay, gradeAny, gradeDay, trimRecord, recordStats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Model = api;
})(typeof window !== 'undefined' ? window : globalThis);
