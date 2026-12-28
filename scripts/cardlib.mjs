// MLFL cards: turns one finished game's ESPN summary into play cards and performance cards.
// Uses the site's own play-by-play reader (pbpBuild) and player ratings (boxStats), taken from index.html,
// so cards match what the play-by-play and team panels show.
//
// Card tiers: c Common, r Rare, l Legendary, m Master, u Unreal (one of one).
// Play rating (0 to about 10): how far the ball went, touchdowns, turnovers, long field goals, and above all how much
// the play swung the chance of winning (ESPN's win probability), with a bump for close games late.
export function loadSiteCode(html) {
  // One function out of the page: up to the first closing brace at the end of a line that makes it a whole function.
  const grab = (name) => {
    const i = html.indexOf('function ' + name + '(');
    for (let k = i < 0 ? -1 : html.indexOf('}\n', i); k > 0; k = html.indexOf('}\n', k + 1)) { const s = html.slice(i, k + 1); try { new Function(s); return s; } catch (e) {} }
    return '';
  };
  // The play reader and the small functions it uses. One that's been added to the page since is found and picked up on its own.
  const names = ['playClean', 'gwLate', 'patResult', 'patFrom', 'gaPts', 'isW16', 'isW17', 'lbBox', 'pbpBuild'].filter((n) => html.includes('function ' + n + '('));
  const make = () => new Function(names.map(grab).join('\n') + ';return {pbpBuild};')().pbpBuild;
  let read = make();
  const pbpBuild = (...args) => {
    for (;;) {
      try { return read(...args); } catch (e) {
        const m = String((e && e.message) || '').match(/^([A-Za-z_$][\w$]*) is not defined$/);
        if (!m || names.includes(m[1]) || !html.includes('function ' + m[1] + '(')) throw e;
        names.unshift(m[1]); read = make();
      }
    }
  };
  const a = html.indexOf('// Every made field goal'), b = html.indexOf('function boxView(');
  const { boxStats, fgPlays } = new Function(html.slice(a, b) + ';return {boxStats,fgPlays};')();
  return { pbpBuild, boxStats, fgPlays };
}

export const TIER_PLAY = (r) => (r >= 8.5 ? 'm' : r >= 6.5 ? 'l' : r >= 4.5 ? 'r' : 'c');
export const TIER_PERF = (r) => (r >= 9 ? 'm' : r >= 7 ? 'l' : r >= 5 ? 'r' : 'c');
const r1 = (x) => Math.round(x * 10) / 10;

export function gameCards(j, week, round, site) {
  const comp = ((j.header && j.header.competitions) || [])[0] || {}, cs = comp.competitors || [];
  const home = cs.find((c) => c.homeAway === 'home') || {}, away = cs.find((c) => c.homeAway === 'away') || {};
  const tname = (c) => (c.team && (c.team.name || c.team.shortDisplayName)) || '';
  const G = { id: String(comp.id || (j.header && j.header.id) || ''), a: tname(away), h: tname(home), as: Number(away.score) || 0, hs: Number(home.score) || 0, d: comp.date || '', w: week, rd: round || '' };
  const homeId = String((home.team && home.team.id) || home.id || ''), names = {};
  cs.forEach((c) => { names[String((c.team && c.team.id) || c.id)] = tname(c); });
  const R = site.pbpBuild(j, {});
  const plays = []; R.drives.forEach((d) => d.plays.forEach((p) => plays.push(p)));
  const out = [];
  // Everyone in the box score, to find a blocked punt's blocker by his short name ("J.Smith").
  const roster = [];
  for (const bx of (j.boxscore && j.boxscore.players) || []) { const tid = String((bx.team && bx.team.id) || ''); for (const st of bx.statistics || []) for (const a of st.athletes || []) { const x = a.athlete || {}; if (x.id && !roster.some((r) => r.id === String(x.id))) roster.push({ id: String(x.id), full: x.displayName, short: (String(x.firstName || '')[0] || '') + '.' + String(x.lastName || ''), tid }); } }
  const byShort = (n, tid) => { n = String(n || '').replace(/\s+/g, '').toLowerCase(); const L = roster.filter((r) => r.short.replace(/\s+/g, '').toLowerCase() === n); return L.find((r) => !tid || r.tid === tid) || L[0] || null; };
  const blockedPunt = (p) => {
    // Punts ("B.Anger punt is BLOCKED by T.Robinson") and field goals ("D.Stevens 34 yard field goal is BLOCKED (D.Stills)").
    const txt = String(p.rx || ''), m = txt.match(/([A-Z][\w'-]*\.[\w'-]+(?: [\w'-]+)?) (punt|\d+ yard field goal) is BLOCKED (?:by |\()([A-Z][\w'-]*\.[\w'-]+(?: (?!Center|RECOVERED)[\w'-]+)?)/i);
    if (!m) return null; m.splice(2, 1, m[3]); const fgK = /field goal/i.test(txt.slice(0, txt.search(/BLOCKED/i))); const defTid = Object.keys(names).find((t) => t !== String(p.tid)) || '';
    const blk = byShort(m[2], defTid), pun = byShort(m[1], String(p.tid)); if (!blk) return null;
    const close = p.q >= 4 && Math.abs((p.sh || 0) - (p.sa || 0)) <= 8, td = /TOUCHDOWN/i.test(txt), r = r1(4.2 + (td ? 1.6 : 0) + (close ? 1 : 0));
    const tags = [fgK ? 'Blocked FG' : 'Blocked punt']; if (close) tags.push(p.q > 4 ? 'Overtime' : 'Crunch time'); if (round) tags.push(round);
    return { id: 'p' + p.id, k: 'p', w: week, rd: round || '', g: G.id, r, t: TIER_PLAY(r), ty: td ? 'Touchdown' : 'Defense', ti: (fgK ? 'Blocked FG' : 'Blocked punt') + (td ? ' TD' : ''), tags: tags.slice(0, 3),
      a: [blk.id, blk.full, names[blk.tid] || ''], b: pun ? [pun.id, pun.full, 'on'] : null, tm: names[blk.tid] || '', q: p.q, cl: p.clock || '', dd: p.dd || '', sc: [p.sa || 0, p.sh || 0], bar: null,
      ga: G.a, gh: G.h, d: G.d, fs: [G.as, G.hs], wp: 0, tx: txt.replace(/\s+/g, ' ').trim().slice(0, 340), fg: 0, wo: 0, gw: 0, sb: round === 'Super Bowl' ? 1 : 0 };
  };
  // ---- Play cards ----
  let prevHw = 0.5;
  plays.forEach((p, i) => {
    const hw = typeof p.hw === 'number' ? p.hw : prevHw, off = p.tid === homeId ? 1 : -1, wpa = (hw - prevHw) * off; prevHw = hw;
    const kind = p.kind, ppl = (p.people || []).filter((x) => x && x.id && !String(x.id).startsWith('n:'));
    if (/(?:punt|yard field goal) is blocked/i.test(String(p.rx || '')) && !/no play/i.test(String(p.rx || ''))) { const bp = blockedPunt(p, i); if (bp) out.push(bp); return; }
    if (!ppl.length || !['rush', 'pass', 'td', 'to', 'sack', 'fg', 'punt'].includes(kind) || /no play/i.test(p.title || '')) return;
    const yd = Number(p.yd) || 0, ytez = (p.beg && p.beg.ytez) || 0, txt = String(p.rx || '');
    // Before the play: was the team with the ball behind, tied or ahead? (for go-ahead / game-winner)
    const prev = plays[i - 1] || {}, sa0 = prev.sa != null ? prev.sa : 0, sh0 = prev.sh != null ? prev.sh : 0;
    const sa = p.sa != null ? p.sa : sa0, sh = p.sh != null ? p.sh : sh0;
    const scoreTid = sh > sh0 ? homeId : sa > sa0 ? Object.keys(names).find((t) => t !== homeId) : null;
    const lead0 = sh0 - sa0, lead1 = sh - sa, sgn = scoreTid === homeId ? 1 : -1;
    const goAhead = scoreTid && lead0 * sgn <= 0 && lead1 * sgn > 0;
    const finalLead = G.hs - G.as, heldOn = goAhead && finalLead * sgn > 0 && !plays.slice(i + 1).some((q) => q.sa != null && q.sh != null && (q.sh - q.sa) * sgn <= 0);
    const clockSec = (() => { const m = String(p.clock || '').match(/(\d+):(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : 900; })();
    const late = p.q >= 4, walkOff = late && clockSec === 0 && goAhead && heldOn;
    const turnover = kind === 'to' || (p.tags || []).some((t) => t[0] === 'to');
    // What counted: the play as it stood after a replay reversal, without the two-point try that follows a touchdown. A touchdown
    // that was reversed or called back isn't one (from Week 16; cards already made keep their ratings).
    const cut = txt.split(/\bREVERSED\.\s*/i), endT = cut[cut.length - 1], eff = (cut.length > 1 && endT.length > 12 && /[A-Z]\.\s?[A-Z]/.test(endT) ? endT : txt).split(/TWO-POINT CONVERSION ATTEMPT/i)[0];
    const tdIn = /TOUCHDOWN(?!\s+NULLIFIED)/i.test(eff), isTD = kind === 'td' || (week >= 16 ? tdIn : /TOUCHDOWN/i.test(txt)), fgDist = kind === 'fg' ? (yd || (Number((txt.match(/(\d+) yard field goal/i) || [])[1]) || 0)) : 0;
    const fgGood = kind === 'fg' && /is GOOD/i.test(txt);
    if (kind === 'fg' && !fgGood) return;
    // Punts: the distance, where it was downed (pinned deep is the point), and what it did to the game.
    const isPunt = kind === 'punt', pY = isPunt ? (Number((txt.match(/punts (\d+) yards?/i) || [])[1]) || yd) : 0;
    const tb = isPunt && /touchback/i.test(txt), retY = isPunt ? (Number((txt.match(/ for (-?\d+) yards?/i) || [])[1]) || 0) : 0;
    // Where the other team took over, from its own goal line (after any return): ESPN gives it as their yards to go.
    const endTk = p.end && p.end.tid && p.beg && String(p.end.tid) !== String(p.beg.tid) && p.end.ytez != null;
    const spot = !isPunt ? 0 : tb ? 20 : endTk ? Math.max(0, 100 - p.end.ytez) : Math.max(0, Math.min(100, Number((txt.match(/ to [A-Z]{2,3} (\d+)/) || [])[1]) || 50) + Math.max(0, retY));
    const pinned = isPunt && !tb && spot <= 20;
    if (isPunt && /fumble|muff/i.test(txt) && !turnover) return;
    let r = isPunt ? 1 + Math.max(0, pY - 35) / 8 + (pinned ? (spot <= 5 ? 1.5 : spot <= 10 ? 1 : 0.5) : 0) - (tb ? 0.4 : 0) + Math.min(2, Math.abs(wpa) * 13) + (late && Math.abs(lead0) <= 8 ? 0.6 : 0)
      : 1 + Math.min(5, Math.max(0, kind === 'fg' ? 0 : yd) / 9) + (isTD ? 1.6 : 0) + (turnover ? 2 : 0) + (kind === 'sack' ? 0.8 : 0) + (fgGood ? Math.max(0, fgDist - 25) / 12 : 0)
      + Math.min(4.5, Math.abs(wpa) * 13) + (late && Math.abs(lead0) <= 8 ? 0.6 : 0) + (heldOn && late ? 1 : 0);
    r = r1(r);
    if (r < 2 && !isTD && !turnover) return; // the most ordinary plays (a 1-yd run) don't become cards
    const tags = [];
    if (walkOff) tags.push('Walk-off'); else if (heldOn && late) tags.push('Game-winner'); else if (goAhead) tags.push('Go-ahead');
    if (isTD && tdIn && /intercept/i.test(eff)) tags.push('Pick-six'); else if (isTD && tdIn && /fumble/i.test(eff) && turnover) tags.push('Scoop & score');
    if (turnover && !tags.includes('Pick-six')) tags.push(/intercept/i.test(txt) ? 'Interception' : 'Takeaway');
    if (fgGood && fgDist >= 50) tags.push(Math.floor(fgDist / 5) * 5 + '+ yds');
    if (isPunt) { if (pinned) tags.push(spot <= 5 ? 'Pinned at the ' + spot : 'Inside the ' + (spot <= 10 ? 10 : 20)); if (pY >= 60) tags.push(Math.floor(pY / 5) * 5 + '+ yds'); }
    else if (!fgGood && yd >= 40) tags.push('Long');
    if (kind !== 'fg' && !isPunt && (p.fourth || (p.dd && /^4th/.test(p.dd) && (p.tags || []).some((t) => t[0] === 'fd')))) tags.push('4th down');
    if (late && !tags.length && Math.abs(lead0) <= 8) tags.push(p.q > 4 ? 'Overtime' : 'Crunch time');
    if (round) tags.push(round);
    const type = isTD ? 'Touchdown' : turnover ? 'Defense' : kind === 'sack' ? 'Sack' : kind === 'fg' ? 'Field goal' : isPunt ? 'Punt' : kind === 'rush' ? 'Rush' : 'Catch';
    // Who the card is about, and the second name under it: the passer on a catch ("from"), the quarterback on a sack
    // ("on") or a takeaway ("off"). Runs and kicks have just the one name.
    let a = ppl[0], b = null, bl = '';
    const offP = ppl.filter((x) => x.cat !== 'def' && x.role !== 'def'), defP = ppl.filter((x) => x.cat === 'def' || x.role === 'def');
    if (kind === 'sack') { a = defP[0]; b = offP[0]; bl = 'on'; if (!a) return; }
    else if (turnover) { a = defP[0] || ppl[0]; b = offP.find((x) => x.id !== a.id) || null; bl = 'off'; }
    else if (/catch/i.test(p.title || '')) { b = (p.people || [])[1] || null; bl = 'from'; }
    // The player the play is about comes first in the play; if he wasn't recognised by name, keep him (no photo) rather than
    // hand the card to the next name in the play (often the tackler).
    if (kind !== 'sack' && !turnover && p.people && p.people[0]) a = p.people[0];
    const unk = (x) => x && String(x.id || '').startsWith('n:');
    if (unk(a)) a = { id: '', full: String(a.name || '').replace(/\.\s?/, '. '), tid: p.tid };
    if (unk(b)) b = { id: '', full: String(b.name || '').replace(/\.\s?/, '. '), tid: b.tid };
    const pct = (z) => Math.max(0, Math.min(100, Math.round(100 - z)));
    out.push({
      id: 'p' + p.id, k: 'p', w: week, rd: round || '', g: G.id, r, t: TIER_PLAY(r), ty: type, ti: p.title || '', tags: tags.slice(0, 3),
      a: [a.id, a.full || a.name, names[a.tid] || names[p.tid] || ''], b: b ? [b.id, b.full || b.name, bl] : null, tm: names[a.tid] || names[p.tid] || '',
      q: p.q, cl: p.clock || '', dd: p.dd || '', sc: [sa, sh], bar: isPunt ? [pct(Math.min(99, spot - Math.max(0, retY) + pY)), pct(spot)] : p.beg && p.end ? [pct(p.beg.ytez), pct(isPunt ? spot : p.end.ytez != null ? p.end.ytez : p.beg.ytez - yd)] : null,
      ga: G.a, gh: G.h, d: G.d, fs: [G.as, G.hs], wp: Math.round(Math.abs(wpa) * 100), tx: (String(p.rx || '').replace(/\s+/g, ' ').replace(/\((?:Shotgun|No Huddle[^)]*|Pistol)\)\s*/gi, '').replace(/\s*\*\*.*$/, '').trim()).replace(/^([\s\S]{341,})$/, (t) => t.slice(0, Math.max(t.lastIndexOf('. ', 340) + 1, 200))), fg: fgGood ? fgDist : 0, wo: walkOff ? 1 : 0, gw: heldOn && late ? 1 : 0, sb: round === 'Super Bowl' ? 1 : 0,
    });
  });
  // ---- Performance cards ----
  for (const bx of (j.boxscore && j.boxscore.players) || []) {
    const tid = String((bx.team && bx.team.id) || ''), team = names[tid] || '';
    const B = site.boxStats(bx, {}, site.fgPlays(j, tid)), seen = {};
    for (const l of [B.off, B.def, B.spc]) for (const x of l) {
      const o = x.p.o || {}, d = x.p.d || {}, s = x.p.s || {};
      // Every punter who punts gets a performance, rated on his own scale: average (over at least 4 punts), pinned inside the 20, the long one.
      const punter = s.pn > 0 && (x.p.pos === 'P' || !(o.att || o.car || o.rec || s.fga || s.xpa));
      if (seen[x.p.id] || (!punter && !(x.r >= 2.5))) continue; seen[x.p.id] = 1;
      let st, pr = null;
      if (punter) { st = [[s.pa || 0, 'AVG'], [s.p20 || 0, 'IN 20'], [s.pn, 'PUNTS']]; pr = r1(Math.max(1, 1 + Math.max(0, (s.pa || 0) - 40) / 3.5 * Math.min(1, s.pn / 4) + (s.p20 || 0) * 0.6 + ((s.plg || 0) >= 65 ? 0.8 : 0) - (s.ptb || 0) * 0.3)); }
      else
      if (o.att) st = [[o.py || 0, 'YDS'], [o.ptd || 0, 'TD'], [o.int || 0, 'INT']];
      else if ((o.car || 0) + (o.rec || 0)) { const ry = o.ry || 0, wy = o.wy || 0; st = ry >= wy ? [[ry + wy, 'YDS'], [(o.rtd || 0) + (o.wtd || 0), 'TD'], [o.car || 0, 'CAR']] : [[ry + wy, 'YDS'], [(o.rtd || 0) + (o.wtd || 0), 'TD'], [o.rec || 0, 'REC']]; }
      else if (d.tkl != null || d.sk || d.int) st = [[d.tkl || 0, 'TKL'], [d.sk || 0, 'SACK'], [d.int || d.pd || 0, d.int ? 'INT' : 'PD']];
      else if (s.fga != null || s.xpa != null) st = [[(s.fgm || 0) + '/' + (s.fga || 0), 'FG'], [s.flg || 0, 'LNG'], [(s.xpm || 0) + '/' + (s.xpa || 0), 'XP']];
      else continue;
      const yds = Number(st[0][0]) || 0, tds = (o.ptd || 0) + (o.rtd || 0) + (o.wtd || 0) + (d.td || 0);
      const hist = !punter && x.r >= 10 && (yds >= 250 || tds >= 5);
      const tags = [];
      if (yds >= 100 && st[0][1] === 'YDS') tags.push(Math.floor(yds / 50) * 50 + '+ yds');
      if (tds >= 2) tags.push(tds + ' TD');
      if ((d.sk || 0) >= 2) tags.push(d.sk + ' sacks');
      if (punter) { if ((s.pa || 0) >= 50 && s.pn >= 3) tags.push('50+ avg'); if ((s.p20 || 0) >= 3) tags.push(s.p20 + ' inside 20'); if ((s.plg || 0) >= 60) tags.push('Long ' + s.plg); }
      if (round) tags.push(round);
      out.push({ id: 'g' + G.id + '-' + x.p.id, k: 'g', w: week, rd: round || '', g: G.id, r: pr != null ? pr : r1(x.rx != null ? x.rx : x.r), t: TIER_PERF(pr != null ? pr : x.r), ty: 'Performance',
        a: [x.p.id, x.p.full || x.p.name, team], tm: team, pos: x.p.pos || '', st, ln: String(x.full || x.line || '').slice(0, 140), tags: tags.slice(0, 3), ga: G.a, gh: G.h, fs: [G.as, G.hs], d: G.d, hist: hist ? 1 : 0, sb: round === 'Super Bowl' ? 1 : 0 });
    }
  }
  return out;
}

// Unreal (one of one): any walk-off winner, a historic game (10.0+ with 250+ yards or 5+ TD), the Super Bowl's
// game-winning score and its best performance, and each week's best play.
export function markUnreal(cards) {
  const byWeek = {};
  cards.forEach((c) => {
    // A walk-off field goal is a Master at best, unless it's in the playoffs or a 60+ yarder.
    const bigKick = !c.fg || c.rd || c.fg >= 60;
    if (c.k === 'p' && c.wo) c.t = bigKick ? 'u' : 'm';
    if (c.k === 'g' && c.hist) c.t = 'u';
    if (c.k === 'p') (byWeek[c.w] = byWeek[c.w] || []).push(c);
  });
  Object.values(byWeek).forEach((L) => { const top = L.filter((c) => !c.fg || c.rd || c.fg >= 60).sort((x, y) => y.r - x.r)[0]; // The week's best play is Unreal only if it's rated 12.0 or more (or it's from the playoffs); otherwise it's a Master.
    if (top) { top.t = top.r >= 12 || top.rd ? 'u' : 'm'; top.tags = ['Play of the week'].concat(top.tags.filter((t) => t !== 'Play of the week')).slice(0, 3); } });
  const sb = cards.filter((c) => c.sb);
  const sbWin = sb.filter((c) => c.k === 'p' && c.gw).sort((x, y) => y.r - x.r)[0], sbBest = sb.filter((c) => c.k === 'g').sort((x, y) => y.r - x.r)[0];
  [sbWin, sbBest].forEach((c) => { if (c) c.t = 'u'; });
  return cards;
}

// Every player's rating for one game (both teams), for player cards: [id, rating, defense?]. Same rating as MVP picks.
export function gameRatings(j, site) {
  const out = [];
  for (const bx of (j.boxscore && j.boxscore.players) || []) {
    const tid = String((bx.team && bx.team.id) || ''), B = site.boxStats(bx, {}, site.fgPlays(j, tid)), seen = {};
    for (const [l, d] of [[B.off, 0], [B.def, 1], [B.spc, 0]]) for (const x of l) { if (seen[x.p.id]) continue; seen[x.p.id] = 1; out.push([String(x.p.id), Math.round(x.r * 100) / 100, d]); }
  }
  return out;
}
