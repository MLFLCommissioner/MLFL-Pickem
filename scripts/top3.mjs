// MLFL Top 3 robot. GitHub runs this every hour (see .github/workflows/top3.yml).
// 1. When every game of a week is final, it saves that week's player rankings (week.t3top) into data.json,
//    so Top 3 points are scored from one fixed list everyone sees.
// 2. Once a day (and two hours after a night's last game) it rebuilds players.json: every player on an NFL roster with
//    their season stats and average rating per game, for the Top 3 pick list.
// Ratings come from the site's own code (boxStats in index.html), so they always match what the site shows.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const FILE = 'data.json', PFILE = 'players.json', TFILE = 'teams.json';
const HDR = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept': 'application/json', 'Referer': 'https://www.espn.com/nfl/scoreboard', 'Origin': 'https://www.espn.com' };
const API = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/';
const key = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: HDR }); if (r.ok) return await r.json(); console.log(`ESPN answered ${r.status} for ${url}`); }
    catch (e) { console.log(`Could not reach ESPN for ${url}: ${e.message}`); }
    await sleep(1500 * (i + 1));
  }
  return null;
}
// The site's rating code, taken straight from index.html.
const html = fs.readFileSync('index.html', 'utf8');
const a = html.indexOf('// Every made field goal'), b = html.indexOf('function boxView(');
if (a < 0 || b < 0) { console.log('Could not find the rating code in index.html.'); process.exit(1); }
const { boxStats, fgPlays, rateCmp, tieBits } = new Function(html.slice(a, b) + ';return {boxStats,fgPlays,rateCmp,tieBits};')();

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const etDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)).replace(/-/g, '');
const done = (g) => g.nc || (g.fin && g.sa != null && g.sh != null);
// Weeks before Top 3 started don't need rankings (and some have games without a kickoff time).
const T3FROM = (Number((data.cfg && data.cfg.season) || 0) > 2026) ? 1 : 13;

// Every player's whole-game rating in one game (both teams), like the site's Top 10.
function gameRatings(j) {
  const out = [];
  for (const bx of (j.boxscore && j.boxscore.players) || []) {
    const tid = String((bx.team && bx.team.id) || ''), team = (bx.team && (bx.team.name || bx.team.shortDisplayName)) || '';
    const B = boxStats(bx, {}, fgPlays(j, tid)), seen = {};
    for (const l of [B.off, B.def, B.spc]) for (const x of l) {
      if (seen[x.p.id]) continue; seen[x.p.id] = 1;
      // Touchdowns he scored himself (rushing, receiving, returns, defense), for the Hat Trick achievement.
      const td = ((x.p.o && (x.p.o.rtd || 0) + (x.p.o.wtd || 0)) || 0) + ((x.p.s && (x.p.s.krt || 0) + (x.p.s.prt || 0)) || 0) + ((x.p.d && (x.p.d.td || 0)) || 0);
      out.push({ id: String(x.p.id), n: x.p.full || x.p.name, t: team, tid, r: x.r, rx: x.rx != null ? x.rx : x.r, tb: tieBits(j, tid, x), td, p: x.p });
    }
  }
  return out;
}
// Ranked by the site's own rule (rateCmp): exact rating, then the tiebreakers from Week 15 on.
const rankList = (rows) => { rows.sort(rateCmp); rows.forEach((x) => { x.k = 1 + rows.filter((y) => rateCmp(y, x) < 0).length; }); return rows; };

let changed = false;
// ---- 1. Final rankings for finished weeks ----
for (const [n, w] of Object.entries(data.weeks || {})) {
  const games = Object.values(w.games || {});
  // Weeks saved before every player's rank was kept get just the ranks added (the Top 3 list itself stays as settled).
  const backfill = !!(w.t3top && (w.t3top.rk == null || w.t3top.tdv == null));
  if ((w.t3top && !backfill) || !games.length || !games.every(done) || Number(n) < T3FROM) continue;
  // Wait 2 hours after the week's last game went final, so ESPN's box score fixes (a catch that was really a run,
  // a sack credited to someone else) are in before MVP picks are settled. Games saved before finAt existed count
  // as ending 3.5 hours after kickoff.
  const ended = games.filter((g) => !g.nc).map((g) => Date.parse(g.finAt || '') || (Date.parse(g.kick || '') + 3.5 * 3600e3)).filter((t) => !isNaN(t));
  const lastEnd = ended.length ? Math.max(...ended) : 0;
  if (!backfill && lastEnd && Date.now() - lastEnd < 2 * 3600e3) { console.log(`Week ${n}: every game is final; settling MVP picks after ${new Date(lastEnd + 2 * 3600e3).toISOString()}.`); continue; }
  const live = games.filter((g) => !g.nc);
  const ids = {};
  for (const d of [...new Set(live.filter((g) => g.kick && !isNaN(Date.parse(g.kick))).map((g) => etDay(g.kick)))]) {
    const sb = await get(API + 'scoreboard?dates=' + d);
    for (const ev of (sb && sb.events) || []) {
      const cs = ((ev.competitions || [])[0] || {}).competitors || [];
      const nm = (c) => key((c.team && (c.team.name || c.team.shortDisplayName)) || '');
      const A = cs.find((c) => c.homeAway === 'away'), H = cs.find((c) => c.homeAway === 'home');
      if (A && H) ids[nm(A) + '|' + nm(H)] = String(ev.id);
    }
  }
  let rows = [], missing = 0;
  for (const g of live) {
    const eid = ids[key(g.away) + '|' + key(g.home)] || ids[key(g.home) + '|' + key(g.away)];
    if (!eid) { missing++; continue; }
    const j = await get(API + 'summary?event=' + eid);
    if (!j) { missing++; continue; }
    rows = rows.concat(gameRatings(j).map(({ id, n: nm, t, r, rx, tb, td }) => ({ id, n: nm, t, r, rx, tb, td })));
  }
  if (missing) { console.log(`Week ${n}: ${missing} game(s) not loaded yet; trying again next run.`); continue; }
  rankList(rows);
  // Everyone else who played and rated above 0, as "id:rank" pairs, so each player's week rank can show on team sheets.
  const rkAll = (skip) => rows.filter((x) => x.r > 0 && !skip.has(x.id)).map((x) => x.id + ':' + x.k).join(',');
  if (backfill) {
    if (w.t3top.rk == null) w.t3top.rk = rkAll(new Set(w.t3top.list.map((x) => String(x.id))));
    // Touchdowns for the saved list (3+ for Hat Trick); the ranks themselves stay as settled.
    const tdOf = {}; rows.forEach((x) => { if (x.td) tdOf[x.id] = x.td; });
    w.t3top.list.forEach((x) => { if (tdOf[String(x.id)]) x.td = tdOf[String(x.id)]; }); w.t3top.tdv = 1;
    console.log(`Week ${n}: added week ranks and touchdowns.`); changed = true; continue;
  }
  w.t3top = { at: new Date().toISOString(), tdv: 1, list: rows.filter((x) => x.k <= 60).map(({ id, n: nm, t, r, k, td }) => (td ? { id, n: nm, t, r, k, td } : { id, n: nm, t, r, k })) };
  // Keep the finish of every player someone picked, even outside the top 60.
  const picked = new Set();
  for (const e of Object.values(data.entries || {})) { const t3 = e.weeks && e.weeks[n] && e.weeks[n].t3; if (t3 && t3.ids) t3.ids.forEach((i) => picked.add(String(i))); }
  for (const x of rows) if (x.k > 60 && picked.has(x.id)) w.t3top.list.push(x.td ? { id: x.id, n: x.n, t: x.t, r: x.r, k: x.k, td: x.td } : { id: x.id, n: x.n, t: x.t, r: x.r, k: x.k });
  w.t3top.rk = rkAll(new Set(w.t3top.list.map((x) => String(x.id))));
  console.log(`Week ${n}: saved final Top 3 rankings (${rows.length} players, #1 ${rows[0] && rows[0].n} ${rows[0] && rows[0].r}).`);
  changed = true;
}
if (changed) fs.writeFileSync(FILE, JSON.stringify(data, null, 1));

// ---- 2. Season list: players.json ----
let old = null; try { old = JSON.parse(fs.readFileSync(PFILE, 'utf8')); } catch (e) {}
const today = new Date().toISOString().slice(0, 10);
// It also takes in a night's games before the next morning: two hours after the last one ended (ESPN's fixes are in by then), if the list is older than that and no game is going on.
const gms = Object.values(data.weeks || {}).flatMap((w) => Object.values(w.games || {})).filter((g) => !g.nc), now = Date.now();
const lastFin = Math.max(0, ...gms.map((g) => Date.parse(g.finAt || '') || 0)) + 2 * 3600e3;
const going = gms.some((g) => { const k = Date.parse(g.kick || ''); return k && !g.fin && now > k - 15 * 60e3 && now - k < 8 * 3600e3; });
const behind = !!old && Date.parse(old.at || '') < lastFin && now >= lastFin && !going;
if (!changed && old && old.day === today && !behind && fs.existsSync(TFILE) && !process.env.FORCE) { console.log('players.json is up to date.'); process.exit(0); }
const season = Number((data.cfg && data.cfg.season) || new Date().getUTCFullYear());
const events = [];
const proBowl = (ev) => (((ev.competitions || [])[0] || {}).competitors || []).some((c) => /^(?:team )?(?:afc|nfc)\b|pro bowl|all[- ]?stars?\b/i.test(String((c.team && (c.team.displayName || c.team.name)) || '')));
for (const [st, max] of [[2, 18], [3, 5]]) {
  for (let wk = 1; wk <= max; wk++) {
    const sb = await get(`${API}scoreboard?dates=${season}&seasontype=${st}&week=${wk}`);
    const evs = ((sb && sb.events) || []).filter((ev) => { const t = (((ev.competitions || [])[0] || {}).status || {}).type || {}; return (t.completed || t.state === 'post') && !proBowl(ev); });
    evs.forEach((ev) => events.push(String(ev.id)));
    if (sb && !evs.length && st === 2 && wk > 1) break;
  }
}
console.log(`Season so far: ${events.length} finished games.`);
// Rosters: each player's current team and position (and who is still on a roster).
const teams = await get(API + 'teams');
const roster = {};
for (const t of ((((teams || {}).sports || [])[0] || {}).leagues || [])[0]?.teams || []) {
  const tm = t.team || {}, r = await get(API + 'teams/' + tm.id + '/roster');
  for (const grp of (r && r.athletes) || []) for (const x of grp.items || [grp]) if (x && x.id) roster[String(x.id)] = { t: tm.name, pos: (x.position && x.position.abbreviation) || '' };
}
console.log(`Rosters: ${Object.keys(roster).length} players.`);
const P = {}, NUM = ['cmp','att','py','ptd','int','car','ry','rtd','rec','tgt','wy','wtd','fl','tkl','solo','sk','tfl','pd','td','itd','fgm','fga','xpm','xpa','pn','kr','kry','krt','pr','pry','prt'];
// Team totals, both sides of every game, for the offense and defense rankings (teams.json).
const TM = {};
const tstat = (t, n) => { const st = ((t && t.statistics) || []).find((x) => x.name === n); return st ? Number(String(st.displayValue).replace(/[^\d.-]/g, '')) || 0 : 0; };
function teamGame(j) {
  const comp = ((j.header && j.header.competitions) || [])[0] || {}, cs = comp.competitors || [], ts = (j.boxscore && j.boxscore.teams) || [];
  if (cs.length !== 2) return;
  const sc = (c) => Number(c.score) || 0;
  for (const c of cs) {
    const o = cs.find((x) => x !== c), id = String((c.team && c.team.id) || c.id || ''), oid = String((o.team && o.team.id) || o.id || '');
    const me = ts.find((x) => String((x.team && x.team.id) || '') === id), op = ts.find((x) => String((x.team && x.team.id) || '') === oid);
    const tds = (tid) => (j.scoringPlays || []).filter((p) => /touchdown/i.test(String((p.scoringType && p.scoringType.name) || '')) && String((p.team && p.team.id) || '') === tid).length;
    const a = TM[id] = TM[id] || { id, n: (c.team && c.team.name) || '', ab: (c.team && c.team.abbreviation) || '', g: 0, pf: 0, pa: 0, py: 0, ry: 0, td: 0, to: 0, opy: 0, ory: 0, otd: 0, oto: 0, sk: 0 };
    a.g++; a.pf += sc(c); a.pa += sc(o); a.td += tds(id); a.otd += tds(oid);
    if (me && op) { a.py += tstat(me, 'netPassingYards'); a.ry += tstat(me, 'rushingYards'); a.to += tstat(me, 'turnovers'); a.opy += tstat(op, 'netPassingYards'); a.ory += tstat(op, 'rushingYards'); a.oto += tstat(op, 'turnovers'); }
    for (const bx of (j.boxscore && j.boxscore.players) || []) if (String((bx.team && bx.team.id) || '') === id)
      for (const cat of bx.statistics || []) if (cat.name === 'defensive') { const i = (cat.labels || []).indexOf('SACKS'); for (const at of cat.athletes || []) a.sk += Number(at.stats && at.stats[i]) || 0; }
  }
}
// Toe-tap touchdowns: the play never says so, but the title of ESPN's clip of it often does, and the clips are gone after two days.
// So they're written down in fx/toe.json (play id: 's' at the sideline, 'b' at the back of the end zone) for the play-by-play. Which words count is the site's own list.
// The other special ones (one-handed, diving, over the top, a hurdle...) go in the same file under _sp (play id: 'one,leap'), by the site's list for those.
const TOE = 'fx/toe.json';
let toe = {}, toeOf = null, spOf = null; try { toe = JSON.parse(fs.readFileSync(TOE, 'utf8')); } catch (e) {}
const toe0 = JSON.stringify(toe);
try { const m = html.match(/const toeOf=(s=>[^\n]+);\n/); if (m) toeOf = new Function('return ' + m[1])(); } catch (e) {}
try { const m = html.match(/const spOf=(\(s,c\)=>[^\n]+);\n/); if (m) spOf = new Function('return ' + m[1])(); } catch (e) {}
function toeTaps(j) {
  if (!toeOf) return;
  const plays = ((j.drives && j.drives.previous) || []).flatMap((d) => d.plays || []).filter((p) => /TOUCHDOWN/.test(p.text || '') && /\bpass\b/.test(p.text) && !/INTERCEPTED|FUMBLES/.test(p.text));
  for (const v of j.videos || []) {
    const h = String(v.headline || ''), k = toeOf(h + ' ' + (v.description || '')); if (!k) continue;
    const words = h.match(/[A-Z][A-Za-z'’-]{2,}/g) || [], yd = (h.match(/(\d+)-y(?:ar)?d/i) || [])[1];
    let best = null, bs = 3;
    for (const p of plays) { const m = p.text.match(/\bto [A-Z][\w'-]*\.\s?([A-Z][A-Za-z'’-]+) for (\d+) yard/) || [], s = (words.includes(m[1]) ? 4 : 0) + (yd && m[2] === yd ? 2 : 0); if (s > bs) { bs = s; best = p; } }
    if (best) toe[String(best.id)] = k;
  }
}
function specials(j) {
  if (!spOf) return;
  const plays = ((j.drives && j.drives.previous) || []).flatMap((d) => d.plays || []).filter((p) => /TOUCHDOWN/.test(p.text || '') && !/\bNULLIFIED\b/i.test(p.text)), done = new Set();
  const vids = (j.videos || []).filter((v) => !(v.tracking && v.tracking.coverageType && v.tracking.coverageType !== 'OnePlay')).map((v) => ({ h: String(v.headline || ''), t: Date.parse(v.originalPublishDate || '') || 0 })).filter((v) => spOf(v.h).length).sort((a, b) => a.t - b.t);
  for (const v of vids) {
    const words = v.h.match(/[A-Z][A-Za-z'’-]{2,}/g) || [], yd = (v.h.match(/(\d+)-y(?:ar)?d/i) || [])[1];
    // his name and the yards; between two of his, the one it was posted right after
    let best = null, bs = 0, bd = 1e15;
    for (const p of plays) {
      if (done.has(String(p.id))) continue; const w = Date.parse(p.wallclock || '') || 0; if (w && v.t && (v.t < w - 120000 || v.t > w + 3 * 36e5)) continue;
      const main = p.text.replace(/^[\s\S]*\breported in as eligible\.\s*/, '').split(/\bPENALTY\b|TWO-POINT/)[0], m = main.match(/\bto [A-Z][\w'-]*\.\s?([A-Z][A-Za-z'’-]+) for \d+ yard/) || main.match(/(?:^|\)\s*|\.\s+)[A-Z][\w'-]*\.\s?([A-Z][A-Za-z'’-]+)\b/) || [];
      if (!words.includes(m[1])) continue; const sc = 4 + (yd && new RegExp('\\b' + yd + ' yard').test(main) ? 2 : 0), d = w && v.t ? v.t - w : 1e14; if (sc > bs || (sc === bs && d < bd)) { bs = sc; bd = d; best = p; }
    }
    if (!best) continue; done.add(String(best.id)); const k = spOf(v.h, /\bpass\b/.test(best.text) && !/INTERCEPTED/.test(best.text)); if (k.length && !toe[String(best.id)]) (toe._sp = toe._sp || {})[String(best.id)] = k.join(',');
  }
}
for (const id of events) {
  const j = await get(API + 'summary?event=' + id); if (!j) continue;
  teamGame(j);
  try { toeTaps(j); } catch (e) { console.log('Toe-taps: ' + e.message); }
  try { specials(j); } catch (e) { console.log('Special touchdowns: ' + e.message); }
  for (const x of gameRatings(j)) {
    const a = P[x.id] = P[x.id] || { id: x.id, n: x.n, g: 0, sum: 0, o: {}, d: {}, s: {} };
    a.g++; a.sum += x.r;
    for (const [k, src] of [['o', x.p.o], ['d', x.p.d], ['s', x.p.s]]) for (const f of NUM) if (src[f]) a[k][f] = (a[k][f] || 0) + src[f];
  }
}
if (JSON.stringify(toe) !== toe0) try { fs.writeFileSync(TOE, JSON.stringify(toe)); execSync('git add ' + TOE); console.log(`toe.json: ${Object.keys(toe).filter((k) => k !== '_sp').length} toe-tap touchdowns, ${Object.keys(toe._sp || {}).length} other special ones.`); } catch (e) { console.log('Toe-taps: ' + e.message); }
const c = (n) => Number(n || 0).toLocaleString('en-US');
function line(a) {
  const o = a.o, d = a.d, s = a.s, x = [];
  if (o.att >= 20) x.push(c(o.py) + ' pass yds', (o.ptd || 0) + ' TD', (o.int || 0) + ' INT');
  if (o.car >= 10) x.push(c(o.ry) + ' rush yds');
  if (o.rec) x.push((o.rec || 0) + ' rec', c(o.wy) + ' rec yds');
  const td = (o.rtd || 0) + (o.wtd || 0); if (td && !(o.att >= 20)) x.push(td + ' TD');
  if (!x.length && (d.tkl || d.sk || d.int)) { if (d.tkl) x.push(d.tkl + ' tackles'); if (d.sk) x.push(d.sk + ' sacks'); if (d.int) x.push(d.int + ' INT'); }
  if (!x.length && s.fga) x.push(s.fgm + '/' + s.fga + ' FG');
  if (!x.length && (s.kr || s.pr)) x.push(c((s.kry || 0) + (s.pry || 0)) + ' return yds');
  if (!x.length && o.car) x.push(c(o.ry) + ' rush yds');
  return x.join(' · ');
}
const list = Object.values(P).filter((a) => roster[a.id] && a.sum > 0).map((a) => ({ id: a.id, n: a.n, t: roster[a.id].t, pos: roster[a.id].pos, g: a.g, avg: Math.round((a.sum / a.g) * 10) / 10, ax: Math.round((a.sum / a.g) * 1e4) / 1e4, line: line(a) }))
  .sort((x, y) => y.avg - x.avg || y.g - x.g);
fs.writeFileSync(PFILE, JSON.stringify({ day: today, at: new Date().toISOString(), season, games: events.length, players: list }));
console.log(`players.json: ${list.length} players.`);

// ---- 3. Team rankings: teams.json ----
// Per game: points, passing and rushing yards, TDs, turnovers (offense) and the same allowed (defense), each ranked 1-32.
// Offense rank: average of the points and total-yards ranks (points break ties). Defense rank: the same for points and yards allowed.
{
  const T = Object.values(TM).filter((t) => t.g);
  const per = (t, k) => t[k] / t.g;
  const stats = { pf: 1, py: 1, ry: 1, yds: 1, td: 1, to: -1, pa: -1, opy: -1, ory: -1, oyds: -1, otd: -1, oto: 1, sk: 1 };
  T.forEach((t) => { t.yds = t.py + t.ry; t.oyds = t.opy + t.ory; });
  const val = (t, k) => (k === 'td' || k === 'otd' || k === 'sk') ? t[k] : per(t, k);
  const rk = {};
  for (const [k, dir] of Object.entries(stats)) { const v = T.map((t) => val(t, k)); T.forEach((t) => { const me = val(t, k); (rk[t.id] = rk[t.id] || {})[k] = 1 + v.filter((x) => dir > 0 ? x > me + 1e-9 : x < me - 1e-9).length; }); }
  const overall = (a, b) => { const sc = T.map((t) => ({ t, s: rk[t.id][a] + rk[t.id][b], p: rk[t.id][a] })).sort((x, y) => x.s - y.s || x.p - y.p); sc.forEach((x, i) => { x.r = i + 1; }); return Object.fromEntries(sc.map((x) => [x.t.id, x.r])); };
  const OFF = overall('pf', 'yds'), DEF = overall('pa', 'oyds');
  const r1 = (x) => Math.round(x * 10) / 10;
  const out = T.map((t) => ({ id: t.id, n: t.n, ab: t.ab, g: t.g, off: OFF[t.id], def: DEF[t.id],
    s: { pf: r1(per(t, 'pf')), py: r1(per(t, 'py')), ry: r1(per(t, 'ry')), yds: r1(per(t, 'yds')), td: t.td, to: r1(per(t, 'to')), pa: r1(per(t, 'pa')), opy: r1(per(t, 'opy')), ory: r1(per(t, 'ory')), oyds: r1(per(t, 'oyds')), otd: t.otd, oto: r1(per(t, 'oto')), sk: r1(t.sk) },
    r: rk[t.id] })).sort((a, b) => a.off - b.off);
  fs.writeFileSync(TFILE, JSON.stringify({ day: today, at: new Date().toISOString(), season, teams: out }));
  console.log(`teams.json: ${out.length} teams.`);
}
