// The update job: pulls odds, injuries, scores and player lines, then saves what the page reads.
import M from './model.cjs';
import * as F from './feeds.mjs';
const E = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/', O = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/';
const json = async (u, ms = 9000) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw Error(r.status + ' from ' + new URL(u).host + new URL(u).pathname); return r.json(); };
const H = 36e5;

// Grades saved picks for the week on this board.
async function settle(board, history, inj, soft) {
  const mine = history.filter(h => h.season === board.season && h.week === board.week && h.legs.some(l => !l.result)); if (!mine.length) return;
  const need = [...new Set(mine.flatMap(h => h.legs.filter(l => l.type === 'prop' && !l.result && board.scores[l.game]).map(l => l.game)))], stats = {};
  const boxes = Object.fromEntries((await Promise.all(need.map(g => soft(json(`${E}summary?event=${board.events[g]}`).then(s => [g, F.parseBox(s)]))))).filter(x => x && x[1]));
  for (const h of mine) for (const l of h.legs) if (l.type === 'prop' && boxes[l.game]) { const n = F.norm(l.player), v = boxes[l.game][n + '|' + l.stat]; stats[l.player + '|' + l.stat] = v ?? (/^(out|inj|doubt)/i.test(inj[n]?.status || '') ? 'DNP' : 0); }
  M.settle(mine, board.scores, stats);
}
// Final scores and the stats of every listed player, so the page can grade the slips people saved on their own devices.
async function keepResults(board, results, props, inj, soft) {
  const k = board.season + '|' + board.week, r = results[k] ??= { scores: {}, stats: {}, boxes: [] };
  Object.assign(r.scores, board.scores);
  const rows = props && props.season === board.season && props.week === board.week ? props.rows : [];
  const need = Object.keys(board.scores).filter(g => !r.boxes.includes(g) && rows.some(x => x.game === g));
  await Promise.all(need.map(async g => {
    const s = await soft(json(`${E}summary?event=${board.events[g]}`)), box = s && F.parseBox(s); if (!box) return;
    for (const x of rows) if (x.game === g) { const n = F.norm(x.player); r.stats[x.player + '|' + x.stat] = box[n + '|' + x.stat] ?? (/^(out|inj|doubt)/i.test(inj[n]?.status || '') ? 'DNP' : 0); }
    r.boxes.push(g);
  }));
}
// ESPN keeps showing a finished week for a day or two, so ask for the next one by number.
const nextWeek = b => b.type === 2 ? (b.wk < 18 ? [2, b.wk + 1] : [3, 1]) : b.type === 3 && b.wk < 5 ? [3, b.wk === 3 ? 5 : b.wk + 1] : null;

export async function refresh({ store, key, now = Date.now(), seed, closeHours = 3, log = console.log }) {
  const read = k => store.get(k, { type: 'json' });
  const [d0, p0, h0, ros0, meta0, res0] = await Promise.all(['data', 'props', 'history', 'rosters', 'meta', 'results'].map(read)), results = res0 || {};
  const prev = d0 || seed.data, meta = meta0 || { props: {} }, soft = p => p.catch(e => (log('skipped:', e.message), null));
  let [b, st, ij, ol, evs] = await Promise.all([json(E + 'scoreboard'), soft(json('https://site.api.espn.com/apis/v2/sports/football/nfl/standings')), soft(json(E + 'injuries')), key ? soft(json(`${O}odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&apiKey=${key}`)) : null, key ? soft(json(`${O}events?apiKey=${key}`)) : null]);
  let board = F.parseBoard(b); if (!board.games.length) return log('no games on the board'), 'no games';
  const inj = ij ? F.parseInjuries(ij) : {}, history = h0 || [];
  if (board.games.every(g => board.scores[g.id])) {
    await settle(board, history, inj, soft); await keepResults(board, results, p0, inj, soft); await store.setJSON('history', history); await store.setJSON('results', results);
    const n = nextWeek({ type: board.type, wk: b.week?.number }), nb = n && await soft(json(`${E}scoreboard?seasontype=${n[0]}&week=${n[1]}`)), nx = nb && F.parseBoard(nb);
    if (nx?.games.length) { b = nb; board = nx; }
  }
  const names = {}; for (const e of b.events) for (const c of e.competitions[0].competitors) names[c.team.displayName] = F.code(c.team.abbreviation);
  const teams = (st && board.type === 2 && F.parseStandings(st)) || prev.teams;
  if (!ij) throw Error('injury feed unavailable, keeping the last good update');
  const data = F.buildData({ board, odds: ol && F.parseOdds(ol, names), teams, inj, prev, now, paid: !!ol });
  // Drop any single market that fails the sanity checks rather than publish a bad price.
  for (const e of M.check(data)) {
    const g = data.games.find(x => x.id === e.split(':')[0]); log('check:', e); if (!g) continue;
    const drop = (k, f) => { g[k] = null; g[f] = null; };
    if (e.includes(': spreadPx')) drop('spreadPx', 'spread'); else if (e.includes(': totalPx')) drop('totalPx', 'total'); else if (/: (bad )?ml/.test(e)) g.ml = null;
    else if (e.includes('disagree') && g.ml) { drop('spreadPx', 'spread'); g.ml = null; } // can't tell which one is wrong
    else if (/bad (spread|total)Px/.test(e)) drop(e.includes('spread') ? 'spreadPx' : 'totalPx', e.includes('spread') ? 'spread' : 'total');
  }
  data.games = data.games.filter(g => data.teams[g.away] && data.teams[g.home] && (g.ml || g.spread != null));
  if (!data.games.length) throw Error('no usable odds, keeping the last good update');

  // Rosters (jersey numbers) once a day.
  let rosters = ros0;
  if (!ros0 || now - ros0.at > 20 * H) { const ids = {}; for (const e of b.events) for (const c of e.competitions[0].competitors) ids[F.code(c.team.abbreviation)] = c.team.id; const rs = await Promise.all(Object.entries(ids).map(([t, id]) => soft(json(`${E}teams/${id}/roster`).then(r => F.parseRoster(r, t))))); rosters = { at: now, players: Object.assign({}, ros0?.players, ...rs.filter(Boolean)) }; await store.setJSON('rosters', rosters); }

  // Player lines: every 20 minutes in the last hours before kickoff, every 6 hours when a game is further off.
  let props = p0 && p0.season === data.season && p0.week === data.week ? p0 : seed.props.season === data.season && seed.props.week === data.week ? seed.props : { season: data.season, week: data.week, rows: [] };
  if (evs) {
    const close = closeHours, due = [];
    for (const e of evs) { const id = names[e.away_team] + '@' + names[e.home_team], g = data.games.find(x => x.id === id), left = g && Date.parse(g.kickoff) - now; if (!g || left <= 0 || left > 96 * H) continue; if (now - (meta.props[id] || 0) >= (left < close * H ? 0.3 : 6) * H) due.push([e.id, id]); }
    const got = await Promise.all(due.map(([eid, id]) => soft(json(`${O}events/${eid}/odds?regions=us&markets=${F.PROP_MARKETS}&oddsFormat=american&apiKey=${key}`).then(ev => [id, F.parseProps(ev, id, rosters.players, inj)]))));
    const fresh = Object.fromEntries(got.filter(Boolean)); for (const id in fresh) meta.props[id] = now;
    if (Object.keys(fresh).length) props = { season: data.season, week: data.week, asOf: F.stampET(now), source: 'The Odds API', url: 'https://the-odds-api.com', rows: [...props.rows.filter(r => !(r.game in fresh)), ...Object.values(fresh).flat()] };
  }
  for (const r of props.rows) { const i = inj[F.norm(r.player)]; if (i && !/^(active|probable)/i.test(i.status)) r.flag = `${i.status.toLowerCase()}, ${i.what}`; else delete r.flag; } // injuries always current
  const badProps = new Set(M.checkProps(props, data).map(e => e.split(':')[0])); props.rows = props.rows.filter(r => !badProps.has(r.player + ' ' + r.stat));

  // History: grade finished games, then lock picks within 24 hours of the week's first kickoff.
  await settle(board, history, inj, soft); await keepResults(board, results, p0 || props, inj, soft);
  const first = Math.min(...board.games.map(g => Date.parse(g.kickoff)));
  M.lockPicks(data, history, now);
  if (first - now < 24 * H) M.lock(data, history, now, props);
  await Promise.all([store.setJSON('data', data), store.setJSON('props', props), store.setJSON('history', history), store.setJSON('meta', meta), store.setJSON('results', results)]);
  log(`saved: week ${data.week}, ${data.games.length} games, ${props.rows.length} player lines`); return { data, props, history, results };
}
