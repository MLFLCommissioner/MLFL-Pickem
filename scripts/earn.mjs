// MLFL tokens robot: works out every player's Mole Lake Tokens from results, with the site's own scoring and
// achievement code (taken from index.html), and saves them to cards/earn.json. The relay only pays what's in here
// (plus achievements it saw happen itself), so nobody can give themselves tokens.
// Each line: [player, ref, type, count]; the relay sets the amounts.
import fs from 'node:fs';

const CARD_FROM = 14; // results pay tokens from this week on
const html = fs.readFileSync('index.html', 'utf8');
// One top-level function, const or let from the page, by name: the shortest piece from its start to a line end
// that parses as JavaScript (so braces inside strings and regular expressions can't fool it).
function grab(name) {
  const parses = (code) => { try { new Function(code); return true; } catch (e) { return false; } };
  let i = html.search(new RegExp('\\n(async )?function ' + name + '\\(|\\n(const|let) ' + name + '\\s*='));
  if (i < 0) return null; i++;
  for (let k = html.indexOf('\n', i); k > 0; k = html.indexOf('\n', k + 1)) { const piece = html.slice(i, k); if (parses(piece)) return piece; }
  return null;
}
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const data = rd('data.json', {});
const S = { cfg: data.cfg, weeks: data.weeks || {}, entries: data.entries || {}, season: 'cur', av: rd('avatars.json', {}), avLocal: {}, achEv: [], loadedAt: 1, plC: rd('players.json', null) };
const want = ['scoreWeek', 'weekSettled', 't3Count', 'T3PTS', 'T3LONE', 'players', 'achAll', 'ACH'];
const have = new Set(); let src = '';
const add = (n) => { if (have.has(n)) return true; const g = grab(n); if (!g) return false; have.add(n); if (!src.includes(g)) src += g + '\n'; return true; };
want.forEach(add);
const noop = () => 0, doc = { addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], body: { classList: { contains: () => false, toggle: noop } }, getElementById: () => null, visibilityState: 'visible' };
let F = null, A = null;
for (let tries = 0; tries < 250; tries++) {
  let caught = null; const grabErr = (...a) => { const e = a.find((x) => x instanceof Error); if (e) caught = e; };
  try {
    F = new Function('S', 'setTimeout', 'setInterval', 'document', 'window', 'localStorage', 'console', src + ';return {' + want.join(',') + '};')(
      S, noop, noop, doc, { addEventListener: noop }, { getItem: () => null, setItem: noop }, { log: grabErr, warn: grabErr, error: grabErr });
    Object.keys(S.weeks).forEach((n) => { if (F.weekSettled(Number(n))) { const w = S.weeks[n]; Object.values(S.entries).forEach((e) => { const wk = e.weeks && e.weeks[n]; if (wk && wk.at) F.scoreWeek(w, wk, true); }); F.t3Count(w); } });
    S.achC = null; A = F.achAll(); if (caught) throw caught;
    break;
  } catch (e) {
    F = null; const m = String(e.message).match(/^(\w+) is not defined/);
    if (!m || !add(m[1])) { console.log('Could not load the site code:', e.message); process.exit(1); }
  }
}
if (!F) { console.log('Could not load the site code.'); process.exit(1); }
const out = [], ss = Number(data.cfg && data.cfg.season) || 0;
Object.keys(S.weeks).map(Number).sort((a, b) => a - b).forEach((n) => {
  if (n < CARD_FROM || !F.weekSettled(n)) return;
  const w = S.weeks[n], ref = ss + '|' + n, cnt = F.t3Count(w), tot = {};
  F.players().forEach((p) => {
    const wk = S.entries[p.key] && S.entries[p.key].weeks && S.entries[p.key].weeks[n]; if (!wk || !wk.at) return;
    const sc = F.scoreWeek(w, wk, true), per = Object.values(sc.per || {}); tot[p.key] = sc.total;
    const right = per.reduce((a, r) => a + (r.sw === true ? 1 : 0) + (r.ow === true ? 1 : 0), 0), combos = per.filter((r) => r.combo).length;
    if (right) out.push([p.key, ref, 'pick', right]); if (combos) out.push([p.key, ref, 'combo', combos]);
    if (sc.parlayState === 'hit') out.push([p.key, ref, 'parlay', 1]);
    if (sc.t3 && sc.t3.ks) { const ids = (wk.t3 && wk.t3.ids) || []; let plain = 0, lone = 0;
      sc.t3.ks.forEach((k, i) => { const pt = F.T3PTS(k); if (!pt) return; if (cnt[String(ids[i])] === 1 && k <= 10) lone += pt + F.T3LONE(n, k); else plain += pt; });
      if (plain) out.push([p.key, ref, 'mvp', plain]); if (lone) out.push([p.key, ref, 'lone', lone]); }
  });
  // Finish for the week: 1st 500, 2nd 250, 3rd 100, everyone else who played 50. Ties share the higher place (two tied for 1st both
  // get 1st; the next player is 3rd).
  const all = Object.values(tot);
  if (all.length > 1) Object.entries(tot).forEach(([k, t]) => { const place = 1 + all.filter((x) => x > t).length; out.push([k, ref, place === 1 ? 'w1' : place === 2 ? 'w2' : place === 3 ? 'w3' : 'wp', 1]); });
});
// Achievements from results (and the profile-picture and Steve ones); the ones earned by doing something on the
// site are paid by the relay from its own list.
const tierOf = {}; (F.ACH || []).forEach((a) => { tierOf[a.id] = a.t; });
Object.entries(A || {}).forEach(([k, U]) => Object.keys(U || {}).forEach((id) => { if (tierOf[id]) out.push([k, 'a|' + id, 'ach_' + tierOf[id], 1]); }));
// God Packs: the season champion and whoever wins the Super Bowl week each get one.
Object.entries(A || {}).forEach(([k, U]) => { if (U && U.champ) out.push([k, 'champ|' + ss, 'god', 1]); if (U && U.spoon) out.push([k, 'sb|' + ss, 'god', 1]); });
fs.mkdirSync('cards', { recursive: true });
const prev = fs.existsSync('cards/earn.json') ? fs.readFileSync('cards/earn.json', 'utf8') : '';
const next = JSON.stringify({ e: out });
if (prev !== next) { fs.writeFileSync('cards/earn.json', next); console.log(`Token earnings: ${out.length} lines.`); } else console.log('Token earnings unchanged.');
