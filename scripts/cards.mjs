// MLFL cards robot. Runs after the Top 3 robot (see .github/workflows/top3.yml).
// For every week whose games are all final, it reads each game from ESPN and makes the week's cards:
//   cards/w<N>.json   every card of week N, with what the site needs to draw it
//   cards/index.json  { c: [[id, tier, week, round, punter?], ...], wk: [weeks done] } for the relay to deal packs from
// A week is only done once, so a card never changes after it's made (its tier and copies stay fixed).
import fs from 'node:fs';
import { loadSiteCode, gameCards, markUnreal } from './cardlib.mjs';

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
  let cards = [], missing = 0;
  for (const g of live) {
    const eid = ids[key(g.away) + '|' + key(g.home)] || ids[key(g.home) + '|' + key(g.away)];
    const j = eid && (await get(API + 'summary?event=' + eid));
    if (!j) { missing++; continue; }
    cards = cards.concat(gameCards(j, wk, w.round || '', site));
  }
  if (missing || !cards.length) { console.log(`Week ${wk}: ${missing} game(s) not loaded (${cards.length} cards); trying again next run.`); continue; }
  markUnreal(cards);
  fs.writeFileSync(`cards/w${wk}.json`, JSON.stringify(cards));
  index.c = index.c.filter((r) => r[2] !== wk).concat(cards.map((c) => { const pk = c.ty === 'Punt' || (c.k === 'g' && c.st && c.st[0] && c.st[0][1] === 'AVG'); return pk ? [c.id, c.t, wk, c.rd || '', 1] : c.rd ? [c.id, c.t, wk, c.rd] : [c.id, c.t, wk]; }));
  index.wk = [...new Set(index.wk.concat(wk))].sort((a, b) => a - b);
  const cnt = {}; cards.forEach((c) => { cnt[c.t] = (cnt[c.t] || 0) + 1; });
  console.log(`Week ${wk}: made ${cards.length} cards`, cnt);
  built++; changed = true;
}
if (changed) fs.writeFileSync('cards/index.json', JSON.stringify(index));
else console.log('No new cards.');
