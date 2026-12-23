// Pure functions: turn feed responses into the page's data files. No network or storage here, so they can be tested.
import M from './model.cjs';
export const code = a => ({ WSH: 'WAS', LA: 'LAR', JAC: 'JAX', ARZ: 'ARI', BLT: 'BAL', CLV: 'CLE', HST: 'HOU' })[a] || a;
const num = x => { if (x == null || x === '') return null; if (/^even$/i.test(x)) return 100; const n = Number(String(x).replace(/^[ou]/i, '')); return Number.isFinite(n) ? n : null; };
const pair = (a, b) => a != null && b != null && Math.abs(a) >= 100 && Math.abs(b) >= 100 ? [a, b] : null;
export const norm = s => String(s).toLowerCase().replace(/[.'’]/g, '').replace(/\s+(jr|sr|ii|iii|iv|v)$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ROUNDS = ['Wild Card', 'Divisional', 'Conference Championship', 'Pro Bowl', 'Super Bowl'];
const stampET = d => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).replace(' AM', ' am').replace(' PM', ' pm') + ' ET';

/* ESPN scoreboard -> games (with ESPN's own listed odds as a fallback), scores */
export function parseBoard(b) {
  const type = b.season?.type ?? b.leagues?.[0]?.season?.type?.type, wk = b.week?.number;
  const games = [], scores = {}, events = {};
  for (const e of b.events || []) {
    const c = e.competitions?.[0], h = c?.competitors?.find(x => x.homeAway === 'home'), a = c?.competitors?.find(x => x.homeAway === 'away');
    if (!h?.team?.abbreviation || !a?.team?.abbreviation) continue;
    const g = { id: code(a.team.abbreviation) + '@' + code(h.team.abbreviation), away: code(a.team.abbreviation), home: code(h.team.abbreviation), kickoff: e.date };
    if (!/^[A-Z]{2,3}$/.test(g.away) || !/^[A-Z]{2,3}$/.test(g.home)) continue;
    if (c.neutralSite && type === 3 && wk >= 4) g.neutral = true;
    const o = c.odds?.[0];
    if (o) {
      const ps = o.pointSpread, t = o.total, m = o.moneyline, pick = (x, s) => x?.[s]?.close || x?.[s]?.open;
      g.spread = num(pick(ps, 'home')?.line) ?? null;
      g.spreadPx = pair(num(pick(ps, 'away')?.odds), num(pick(ps, 'home')?.odds)); if (!g.spreadPx) g.spread = null;
      g.total = num(pick(t, 'over')?.line) ?? num(o.overUnder); g.totalPx = pair(num(pick(t, 'over')?.odds), num(pick(t, 'under')?.odds));
      g.ml = pair(num(pick(m, 'away')?.odds) ?? num(o.awayTeamOdds?.moneyLine), num(pick(m, 'home')?.odds) ?? num(o.homeTeamOdds?.moneyLine));
      g.book = o.provider?.name;
    }
    const lead = {}; for (const [side, x] of [['away', a], ['home', h]]) for (const l of [...(x.leaders || [])]) { const n = l.leaders?.[0]?.athlete?.displayName; if (n) lead[side + ':' + l.name] = n; }
    g.lead = lead;
    if (c.status?.type?.completed ?? e.status?.type?.completed) scores[g.id] = [Number(a.score), Number(h.score)];
    events[g.id] = e.id; games.push(g);
  }
  return { season: b.season?.year, week: type === 3 ? ROUNDS[wk - 1] || 'Playoff' : wk, type, games, scores, events };
}
/* ESPN standings -> teams */
export function parseStandings(s) {
  const out = {}, walk = n => { for (const x of n.standings?.entries || []) { const v = k => x.stats?.find(q => q.name === k || q.type === k.toLowerCase())?.value; out[code(x.team.abbreviation)] = { name: x.team.name || x.team.shortDisplayName, w: v('wins'), l: v('losses'), t: v('ties') || 0, pf: v('pointsFor'), pa: v('pointsAgainst') }; } (n.children || []).forEach(walk); };
  walk(s); const t = Object.values(out), sum = f => t.reduce((a, x) => a + f(x), 0);
  if (t.length !== 32 || t.some(x => [x.w, x.l, x.pf, x.pa].some(v => typeof v !== 'number')) || sum(x => x.pf - x.pa) !== 0 || sum(x => x.w - x.l) !== 0) return null;
  return out;
}
/* ESPN injuries -> { normalized name: {name, status, pos, what} } */
export function parseInjuries(j) {
  const out = {};
  for (const t of j.injuries || []) for (const i of t.injuries || []) { const n = i.athlete?.displayName; if (!n) continue; out[norm(n)] = { name: n, status: i.status || '', pos: i.athlete.position?.abbreviation || '', what: String(i.details?.type || 'injury').toLowerCase() }; }
  return out;
}
export function parseRoster(r, team) {
  const out = {}; for (const g of r.athletes || []) for (const a of g.items || [g]) if (a.displayName) out[norm(a.displayName)] = { name: a.displayName, num: a.jersey != null && a.jersey !== '' ? Number(a.jersey) : null, team }; return out;
}
const OUT = /^(out|doubtful|injured reserve|ir|physically unable|suspen)/i;
/* Fixed injury rules: a team's leading passer out costs 2.5 points, its leading runner or receiver 0.5 each. */
export function injuryView(g, inj) {
  const adj = {}, notes = []; let unsettled = false;
  for (const s of ['away', 'home']) for (const [k, cost] of [['passingYards', 2.5], ['passingLeader', 2.5], ['rushingYards', .5], ['rushingLeader', .5], ['receivingYards', .5], ['receivingLeader', .5]]) {
    const n = g.lead?.[s + ':' + k], i = n && inj[norm(n)]; if (!i || notes.some(x => x.startsWith(i.name))) continue;
    const pass = k.startsWith('passing');
    if (OUT.test(i.status)) { adj[s] = (adj[s] || 0) - cost; notes.push(`${i.name} is ${/^inj|^ir/i.test(i.status) ? 'on injured reserve' : i.status.toLowerCase()} (${i.what}).`); }
    else if (/questionable/i.test(i.status)) { notes.push(`${i.name} is questionable (${i.what}).`); if (pass) unsettled = true; }
  }
  return { adj, unsettled, note: notes.join(' ') || 'No star injuries listed for either offense.' };
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };
/* The Odds API /odds -> { gameId: {spread, spreadPx, total, totalPx, ml} }, using one named book per game so prices belong together */
const PREF = ['draftkings', 'fanduel', 'betmgm', 'williamhill_us', 'espnbet', 'fanatics'];
export function parseOdds(list, names) {
  const out = {};
  for (const e of list || []) {
    const h = names[e.home_team], a = names[e.away_team]; if (!h || !a) continue;
    const books = [...(e.bookmakers || [])].sort((x, y) => (PREF.indexOf(x.key) + 99) % 99 - (PREF.indexOf(y.key) + 99) % 99);
    for (const b of books) {
      const mk = k => b.markets?.find(m => m.key === k)?.outcomes || [], by = (k, n) => mk(k).find(o => o.name === n);
      const sp = by('spreads', e.home_team), sa = by('spreads', e.away_team), ov = by('totals', 'Over'), un = by('totals', 'Under'), mh = by('h2h', e.home_team), ma = by('h2h', e.away_team);
      if (!sp || !sa || !ov || !un || !mh || !ma) continue;
      out[a + '@' + h] = { spread: sp.point, spreadPx: [sa.price, sp.price], total: ov.point, totalPx: [ov.price, un.price], ml: [ma.price, mh.price], book: b.title }; break;
    }
  }
  return out;
}
/* The Odds API event props -> prop rows. The market's middle uses every book that posts both sides. */
const MK = { player_pass_yds: 'passYds', player_pass_tds: 'passTd', player_rush_yds: 'rushYds', player_reception_yds: 'recYds', player_receptions: 'rec', player_anytime_td: 'td' };
export const PROP_MARKETS = Object.keys(MK).join(',');
export function parseProps(ev, gameId, roster, inj) {
  const by = {};
  for (const b of ev.bookmakers || []) for (const m of b.markets || []) { const stat = MK[m.key]; if (!stat) continue; for (const o of m.outcomes || []) { const p = o.description || (stat === 'td' ? o.name : null); if (!p) continue; const k = norm(p) + '|' + stat; ((by[k] ??= { p, stat, books: {} }).books[b.title] ??= {})[o.name === 'Under' || o.name === 'No' ? 'under' : 'over'] = { line: o.point ?? null, price: o.price, book: b.title }; } }
  const rows = [], teams = gameId.split('@');
  for (const { p, stat, books } of Object.values(by)) {
    const who = roster[norm(p)]; if (!who || !teams.includes(who.team)) continue;
    const i = inj[norm(p)], base = { player: who.name, team: who.team, num: who.num, game: gameId, stat, proj: null }, flag = i && !/^(active|probable)/i.test(i.status) ? { flag: `${i.status.toLowerCase()}, ${i.what}` } : {};
    if (stat === 'td') { const y = Object.values(books).map(b => b.over).filter(q => q && Math.abs(q.price) >= 100).sort((x, z) => M.dec(z.price) - M.dec(x.price))[0]; if (y && y.price <= 600) rows.push({ ...base, yes: { price: y.price, book: y.book }, ...flag }); continue; }
    const two = Object.values(books).filter(b => b.over && b.under && b.over.line === b.under.line && Math.abs(b.over.price) >= 100 && Math.abs(b.under.price) >= 100); if (!two.length) continue;
    const mid = median(two.map(b => b.over.line)), center = M.propCenter(stat, mid, two.map(b => [b.over, b.under]));
    const best = s => two.map(b => b[s]).sort((x, z) => M.propEV(stat, mid, center, s, z) - M.propEV(stat, mid, center, s, x))[0];
    rows.push({ ...base, mid, center: Math.round(center * 100) / 100, over: best('over'), under: best('under'), ...flag });
  }
  return rows;
}
/* ESPN box score -> { 'player|stat': number } */
export function parseBox(s) {
  const out = {}, td = {}; const L = { passing: { YDS: 'passYds', TD: 'passTd' }, rushing: { YDS: 'rushYds' }, receiving: { YDS: 'recYds', REC: 'rec' } };
  for (const t of s.boxscore?.players || []) for (const c of t.statistics || []) for (const a of c.athletes || []) {
    const n = norm(a.athlete?.displayName || ''), v = k => Number(a.stats?.[c.labels?.indexOf(k)]);
    for (const [k, st] of Object.entries(L[c.name] || {})) if (Number.isFinite(v(k))) out[n + '|' + st] = v(k);
    if (['rushing', 'receiving', 'kickReturns', 'puntReturns'].includes(c.name) && Number.isFinite(v('TD'))) td[n] = (td[n] || 0) + v('TD');
  }
  for (const n in td) out[n + '|td'] = td[n];
  return Object.keys(out).length ? out : null;
}
export function buildData({ board, odds, teams, inj, prev, now, paid }) {
  const same = prev && prev.season === board.season && prev.week === board.week, old = Object.fromEntries((same ? prev.games : []).map(g => [g.id, g]));
  const books = new Set();
  const games = board.games.map(g => {
    const p = old[g.id] || {}, started = Date.parse(g.kickoff) <= now;
    const src = started ? p : odds?.[g.id] || (g.ml || g.spread != null ? g : p); // lines freeze at kickoff
    if (src.book && !started) books.add(src.book);
    const v = started && p.id ? { adj: p.adj, unsettled: p.unsettled, note: p.note } : injuryView(g, inj);
    return { id: g.id, away: g.away, home: g.home, kickoff: g.kickoff, ...(g.neutral ? { neutral: true } : {}), spread: src.spread ?? null, spreadPx: src.spreadPx ?? null, total: src.total ?? null, totalPx: src.totalPx ?? null, ml: src.ml ?? null, book: src.book, openSpread: p.openSpread ?? src.spread ?? null, openTotal: p.openTotal ?? src.total ?? null, ...v };
  }).filter(g => g.ml || g.spread != null);
  return { season: board.season, week: board.week, updated: new Date(now).toISOString(), oddsAsOf: stampET(now), oddsSource: [...books].slice(0, 2).join(' and ') + (paid ? ' through The Odds API' : ' through ESPN'), oddsUrl: paid ? 'https://the-odds-api.com' : 'https://www.espn.com/nfl/odds', injurySource: 'ESPN', injuryUrl: 'https://www.espn.com/nfl/injuries', statsSource: 'ESPN', statsUrl: 'https://www.espn.com/nfl/standings', changes: [], teams, games };
}
export { stampET };
