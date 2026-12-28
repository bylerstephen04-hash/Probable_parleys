// Every sport except the NFL (which has its own job in refresh.mjs): games, DraftKings odds and final scores from ESPN.
import M from './model.cjs';
export const LEAGUES = [
  ['cfb', 'College football', 'football/college-football', 'groups=80', 6],
  ['nba', 'NBA', 'basketball/nba', '', 3],
  ['cbb', "Men's college basketball", 'basketball/mens-college-basketball', 'groups=50', 2],
  ['wcbb', "Women's college basketball", 'basketball/womens-college-basketball', 'groups=50', 2],
  ['nhl', 'NHL', 'hockey/nhl', '', 3],
  ['mlb', 'MLB', 'baseball/mlb', '', 2],
  ['wnba', 'WNBA', 'basketball/wnba', '', 3],
  ...[['eng.1', 'Premier League'], ['esp.1', 'La Liga'], ['ita.1', 'Serie A'], ['ger.1', 'Bundesliga'], ['fra.1', 'Ligue 1'], ['usa.1', 'MLS']].map(([k, n]) => ['soccer', n, 'soccer/' + k, '', 4])
];
export const NAMES = { nfl: 'NFL', cfb: 'College football', nba: 'NBA', cbb: "Men's college hoops", wcbb: "Women's college hoops", nhl: 'NHL', mlb: 'MLB', wnba: 'WNBA', soccer: 'Soccer' };
const DAY = 864e5, H = 36e5, day = t => M.dayET(t), COLLEGE = ['cfb', 'cbb', 'wcbb'];
const num = x => { if (x == null || x === '') return null; if (/^even$/i.test(x)) return 100; const n = Number(String(x).replace(/^[ou]/i, '')); return Number.isFinite(n) ? n : null; };
const holds = (ps, hi) => { if (ps.some(x => x == null || Math.abs(x) < 100)) return false; const h = ps.reduce((s, x) => s + 1 / M.dec(x), 0); return h >= 1 && h <= hi; };
const hex = c => /^[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : null;

/* One ESPN event -> { game, score } . game is null when there are no usable odds; score is [away, home], or [null, null] if called off. */
export function parseEvent(e, [s, league, path]) {
  const c = e.competitions?.[0], side = x => c?.competitors?.find(y => y.homeAway === x), a = side('away'), h = side('home');
  if (!a?.team || !h?.team || !/^\d{4,12}$/.test(e.id) || isNaN(Date.parse(e.date))) return null;
  const st = c.status?.type || e.status?.type || {}, id = s + '-' + e.id; let score = null;
  if (/POSTPONED|CANCEL|ABANDON|FORFEIT/.test(st.name)) score = [null, null];
  else if (st.completed) {
    score = [Number(a.score), Number(h.score)]; if (score.some(x => !Number.isFinite(x) || a.score === '' || h.score === '')) score = null;
    // Soccer bets cover 90 minutes, so leave extra time and penalties out.
    if (s === 'soccer' && /AET|PEN|EXTRA/.test(st.name)) { const two = x => x.linescores?.length >= 2 ? x.linescores[0].value + x.linescores[1].value : null; score = [two(a), two(h)]; if (score.includes(null) || score.some(Number.isNaN)) score = [null, null]; }
  }
  const team = t => ({ c: String(t.team.abbreviation || t.team.shortDisplayName || '').slice(0, 6), n: String((COLLEGE.includes(s) || s === 'soccer' ? t.team.shortDisplayName : t.team.name) || t.team.displayName).slice(0, 30), col: [hex(t.team.color) || '444444', hex(t.team.alternateColor) || 'cccccc'], ...(t.curatedRank?.current >= 1 && t.curatedRank.current <= 25 ? { r: t.curatedRank.current } : {}) });
  const g = { id, s, ...(s === 'soccer' ? { lg: league } : {}), k: e.date, a: team(a), h: team(h) }, o = c.odds?.find(x => x?.moneyline || x?.pointSpread || x?.total);
  if (!g.a.c || !g.h.c || g.a.c === g.h.c || st.state !== 'pre' || score || c.timeValid === false) return { id, game: null, score };
  if (!o) return { id, game: null, score };
  const now = (x, k) => x?.[k]?.close, two = (x, p, q, f) => [num(now(x, p)?.[f]), num(now(x, q)?.[f])];
  const ml = two(o.moneyline, 'away', 'home', 'odds'), dr = num(now(o.moneyline, 'draw')?.odds ?? o.drawOdds?.moneyLine);
  if (s === 'soccer') { if (dr != null && holds([...ml, dr], 1.16)) { g.ml = ml; g.dr = dr; } } else if (holds(ml, 1.12)) g.ml = ml;
  const spx = two(o.pointSpread, 'away', 'home', 'odds'), [la, lh] = two(o.pointSpread, 'away', 'home', 'line');
  if (lh != null && la === -lh && Number.isInteger(lh * 2) && holds(spx, 1.12)) { g.sp = lh; g.spx = spx; } // no quarter-goal lines
  const tpx = two(o.total, 'over', 'under', 'odds'), [to, tu] = two(o.total, 'over', 'under', 'line');
  if (to > 0 && to === tu && Number.isInteger(to * 2) && holds(tpx, 1.12)) { g.t = to; g.tpx = tpx; }
  // If the winner price and a big spread point at different teams, one is wrong and there's no telling which.
  if (g.ml && g.spx && !['nhl', 'mlb', 'soccer'].includes(s) && Math.abs(g.sp) >= 3 && (g.ml[1] < g.ml[0]) !== (g.sp < 0)) return { id, game: null, score };
  if (!g.ml && !g.spx && !g.tpx) return { id, game: null, score };
  g.book = String(o.provider?.displayName || o.provider?.name || 'DraftKings').slice(0, 30);
  return { id, game: g, score };
}

export async function refreshSports({ store, now = Date.now(), log = console.log, pause = 1500 }) {
  const read = k => store.get(k, { type: 'json' });
  const [prev0, record0, results0, nfl] = await Promise.all(['sports', 'record', 'results', 'data'].map(read));
  const prev = prev0?.games || [], record = record0 || { tickets: [], old: {} }, results = results0 || {}, finals = results.games ??= {};
  const get = async (path, extra, d) => {
    const u = `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${d.replace(/-/g, '')}&limit=400${extra ? '&' + extra : ''}`;
    for (let i = 0; ; i++) try { const r = await fetch(u); if (!r.ok) throw Error(`${path} ${d}: ${r.status}`); return await r.json(); } catch (e) { if (i) { log('skipped:', e.message); return null; } await new Promise(r => setTimeout(r, pause)); }
  };
  const games = {}, seen = new Set(), tracked = new Set(prev.map(g => g.id)); let good = 0; const counts = {};
  for (const t of record.tickets) for (const l of t.legs) if (!l.result) tracked.add(l.game);
  const league = async L => {
    const [s, , path, extra, ahead] = L, mine = prev.filter(g => g.p === path), today = day(now);
    const first = await get(path, extra, today), info = first?.leagues?.[0], cal = info?.calendarType === 'day' && Array.isArray(info.calendar) ? new Set(info.calendar.map(x => String(x).slice(0, 10))) : null;
    const days = new Set(); if (first) for (let i = 1; i <= ahead; i++) { const d = day(now + i * DAY); if (!cal || cal.has(d)) days.add(d); }
    for (const g of mine) if (Date.parse(g.k) <= now && !finals[g.id] && day(g.k) !== today) days.add(day(g.k)); // still waiting on a final score
    const ok = new Set(first ? [today] : []), boards = [first];
    for (const d of days) { const j = await get(path, extra, d); if (j) { ok.add(d); boards.push(j); } }
    if (first) good++;
    for (const j of boards) for (const e of j?.events || []) { let x = null; try { x = parseEvent(e, L); } catch (err) { log('check:', s, e?.id, err.message); } if (!x) continue;
      seen.add(x.id); if (x.score && tracked.has(x.id)) finals[x.id] = [...x.score, Math.floor(now / DAY)];
      if (x.game && Date.parse(x.game.k) > now) { games[x.id] = { ...x.game, p: path, u: now }; counts[s] = (counts[s] || 0) + 1; } }
    // Keep games already under way until they're graded, and a missed day's lines for up to 3 hours.
    for (const g of mine) if (!games[g.id] && !finals[g.id]) { const start = Date.parse(g.k); if (start <= now ? now - start < 5 * DAY : !seen.has(g.id) && !ok.has(day(g.k)) && now - g.u < 3 * H) games[g.id] = g; else if (start <= now) finals[g.id] = [null, null, Math.floor(now / DAY)]; }
  };
  const queue = [...LEAGUES]; await Promise.all(Array.from({ length: 4 }, async () => { for (let L; (L = queue.shift());) await league(L); }));
  if (!good) throw Error('no sport could be loaded, keeping the last good update');
  for (const k in finals) if (finals[k][2] < Math.floor(now / DAY) - 60) delete finals[k];
  const list = Object.values(games).sort((a, b) => a.k < b.k ? -1 : a.k > b.k ? 1 : 0), sports = { updated: new Date(now).toISOString(), names: NAMES, games: list };
  M.gradeDay(record, results); M.lockDay(record, M.pool(nfl, sports, { now }), now); M.trimRecord(record, now);
  await Promise.all([store.setJSON('sports', sports), store.setJSON('record', record), store.setJSON('results', results)]);
  log('saved other sports:', JSON.stringify(counts), `${record.tickets.length} tracked parlays`); return { sports, record, results };
}
