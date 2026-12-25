// MLFL cards robot. Runs after the Top 3 robot (see .github/workflows/top3.yml).
// For every week whose games are all final, it reads each game from ESPN and makes the week's cards:
//   cards/w<N>.json   every card of week N, with what the site needs to draw it
//   cards/index.json  { c: [[id, tier, week, round, 1 punter / 2 kicker / 0, player id, rating, team], ...], wk: [weeks done] } for the relay to deal packs from
//   cards/pr.json     { s: season, w: { week: { player id: [rating, defense?, kickoff ms, playoffs?] } }, t: { week: { team: [won, points, kickoff ms, playoffs?] } } }
// A week is only done once, so a card never changes after it's made (its tier and copies stay fixed).
import fs from 'node:fs';
import { loadSiteCode, gameCards, markUnreal, gameRatings } from './cardlib.mjs';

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
const etDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)).replace(/-/g, '');
const done = (g) => g.nc || (g.fin && g.sa != null && g.sh != null);

const site = loadSiteCode(fs.readFileSync('index.html', 'utf8'));
const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
fs.mkdirSync('cards', { recursive: true });
let index = { c: [], wk: [] };
try { index = JSON.parse(fs.readFileSync('cards/index.json', 'utf8')); } catch (e) {}
// Weeks saved with no cards (before ESPN was matched by week) get made again.
index.wk = index.wk.filter((n) => index.c.some((r) => r[2] === n));
const MAX_WEEKS = Number(process.env.CARD_WEEKS || 6); // weeks to build per run (the first run catches up a few at a time)
let pr = { s: Number((data.cfg && data.cfg.season) || 0), w: {} };
try { const o = JSON.parse(fs.readFileSync('cards/pr.json', 'utf8')); if (o.s === pr.s) pr = o; } catch (e) {}
let built = 0, changed = false;
for (const [n, w] of Object.entries(data.weeks || {}).sort((a, b) => Number(a[0]) - Number(b[0]))) {
  if (built >= MAX_WEEKS) break;
  const wk = Number(n), games = Object.values(w.games || {});
  if (index.wk.includes(wk) || !games.length || !games.every(done)) continue;
  // Wait 2 hours after the last game, like the Top 3 robot, so ESPN's stat fixes are in.
  const ended = games.filter((g) => !g.nc).map((g) => Date.parse(g.finAt || '') || (Date.parse(g.kick || '') + 3.5 * 3600e3)).filter((t) => !isNaN(t));
  if (ended.length && Date.now() - Math.max(...ended) < 2 * 3600e3) continue;
  const live = games.filter((g) => !g.nc);
  // ESPN's games for this week (regular season weeks 1-18; playoff weeks by round).
  const yr = Number((data.cfg && data.cfg.season) || new Date().getFullYear()), RD = { 'Wild Card': 1, 'Divisional': 2, 'Conference': 3, 'Super Bowl': 5 };
  const rk = Object.keys(RD).find((r) => String(w.round || '').includes(r.split(' ')[0])), st = w.round ? 3 : 2, ew = w.round ? (RD[rk] || 1) : wk;
  const ids = {};
  const sb = await get(API + `scoreboard?seasontype=${st}&week=${ew}&dates=${yr}`);
  for (const ev of (sb && sb.events) || []) {
    const cs = ((ev.competitions || [])[0] || {}).competitors || [];
    const nm = (c) => key((c.team && (c.team.name || c.team.shortDisplayName)) || '');
    const A = cs.find((c) => c.homeAway === 'away'), H = cs.find((c) => c.homeAway === 'home');
    if (A && H) ids[nm(A) + '|' + nm(H)] = String(ev.id);
  }
  let cards = [], missing = 0; const R = {}, T = {};
  for (const g of live) {
    const eid = ids[key(g.away) + '|' + key(g.home)] || ids[key(g.home) + '|' + key(g.away)];
    const j = eid && (await get(API + 'summary?event=' + eid));
    if (!j) { missing++; continue; }
    cards = cards.concat(gameCards(j, wk, w.round || '', site));
    const kick = Date.parse((((j.header && j.header.competitions) || [])[0] || {}).date || g.kick || '') || 0;
    for (const [id, r, d] of gameRatings(j, site)) R[id] = [r, d, kick, w.round ? 1 : 0];
    // Each team's result, for team cards: [won (1, 0, or 0.5 for a tie), points, kickoff ms, playoffs?].
    const cs = ((((j.header && j.header.competitions) || [])[0] || {}).competitors) || [];
    for (const c of cs) { const o = cs.find((x) => x !== c), a = Number(c.score) || 0, b = Number((o && o.score) || 0), nm = (c.team && (c.team.name || c.team.shortDisplayName)) || ''; if (nm) T[nm] = [a > b ? 1 : a < b ? 0 : 0.5, a, kick, w.round ? 1 : 0]; }
  }
  if (missing || !cards.length) { console.log(`Week ${wk}: ${missing} game(s) not loaded (${cards.length} cards); trying again next run.`); continue; }
  markUnreal(cards);
  fs.writeFileSync(`cards/w${wk}.json`, JSON.stringify(cards));
  index.c = index.c.filter((r) => r[2] !== wk).concat(cards.map((c) => { const pk = c.ty === 'Punt' || (c.k === 'g' && c.st && c.st[0] && c.st[0][1] === 'AVG'), kk = c.ty === 'Field goal' || (c.k === 'g' && c.pos === 'K'); return [c.id, c.t, wk, c.rd || '', pk ? 1 : kk ? 2 : 0, String((c.a && c.a[0]) || ''), c.r, c.tm || '']; }));
  pr.w[wk] = R; pr.t = pr.t || {}; pr.t[wk] = T;
  index.wk = [...new Set(index.wk.concat(wk))].sort((a, b) => a - b);
  const cnt = {}; cards.forEach((c) => { cnt[c.t] = (cnt[c.t] || 0) + 1; });
  console.log(`Week ${wk}: made ${cards.length} cards`, cnt);
  built++; changed = true;
}
// Card tokens the next day: in a week that isn't finished yet, each game's player ratings and team results go into
// pr.json the day after it's played (Central time, and at least 2 hours after it ends, for ESPN's stat fixes), so player
// and team cards pay then instead of waiting for Monday night. The week's cards are still made once the week is done.
const ctDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const today = ctDay(Date.now());
pr.gd = pr.gd || {};
for (const [n, w] of Object.entries(data.weeks || {})) {
  const wk = Number(n), games = Object.values(w.games || {});
  if (index.wk.includes(wk) || !games.length) continue;
  const ready = games.filter((g) => !g.nc && done(g) && g.kick && ctDay(g.kick) < today && Date.now() - (Date.parse(g.finAt || '') || Date.parse(g.kick) + 3.5 * 3600e3) >= 2 * 3600e3);
  const gk = (g) => g.away + '|' + g.home, have = new Set(pr.gd[wk] || []), todo = ready.filter((g) => !have.has(gk(g)));
  if (!todo.length) continue;
  const yr = Number((data.cfg && data.cfg.season) || new Date().getFullYear()), RD = { 'Wild Card': 1, 'Divisional': 2, 'Conference': 3, 'Super Bowl': 5 };
  const rk = Object.keys(RD).find((r) => String(w.round || '').includes(r.split(' ')[0])), st = w.round ? 3 : 2, ew = w.round ? (RD[rk] || 1) : wk;
  const ids = {}, sb = await get(API + `scoreboard?seasontype=${st}&week=${ew}&dates=${yr}`);
  for (const ev of (sb && sb.events) || []) {
    const cs = ((ev.competitions || [])[0] || {}).competitors || [], nm = (c) => key((c.team && (c.team.name || c.team.shortDisplayName)) || '');
    const A = cs.find((c) => c.homeAway === 'away'), H = cs.find((c) => c.homeAway === 'home');
    if (A && H) ids[nm(A) + '|' + nm(H)] = String(ev.id);
  }
  const R = pr.w[wk] || {}, T = (pr.t = pr.t || {})[wk] || {};
  for (const g of todo) {
    const eid = ids[key(g.away) + '|' + key(g.home)] || ids[key(g.home) + '|' + key(g.away)];
    const j = eid && (await get(API + 'summary?event=' + eid)); if (!j) continue;
    const kick = Date.parse((((j.header && j.header.competitions) || [])[0] || {}).date || g.kick || '') || 0;
    let rs; try { rs = gameRatings(j, site); } catch (e) { console.log(`Week ${wk} ${gk(g)}: ratings failed (${e.message})`); continue; }
    for (const [id, r, d] of rs) R[id] = [r, d, kick, w.round ? 1 : 0];
    const cs = ((((j.header && j.header.competitions) || [])[0] || {}).competitors) || [];
    for (const c of cs) { const o = cs.find((x) => x !== c), a = Number(c.score) || 0, b = Number((o && o.score) || 0), nm = (c.team && (c.team.name || c.team.shortDisplayName)) || ''; if (nm) T[nm] = [a > b ? 1 : a < b ? 0 : 0.5, a, kick, w.round ? 1 : 0]; }
    have.add(gk(g)); console.log(`Week ${wk}: card tokens ready for ${gk(g)} (${rs.length} players)`);
  }
  pr.w[wk] = R; pr.t[wk] = T; pr.gd[wk] = [...have]; changed = true;
}
if (changed) { fs.writeFileSync('cards/index.json', JSON.stringify(index)); fs.writeFileSync('cards/pr.json', JSON.stringify(pr)); }
else console.log('No new cards.');
