/* UAF Viewer — Organisation des compétitions (format UAF : poules suisses → play-off croisés → tableau BO3)
   L'état (poules, affiches tirées, tableau) est sauvegardé dans l'onglet « Organisation » du Sheets ;
   les résultats sont de vrais combats écrits dans l'Historique des combats. */
'use strict';

const KO = ['Huitièmes de finale', 'Quarts de finale', 'Demi-finales', 'Finale'];
const KO_ALL = ['Trente-deuxièmes de finale', 'Seizièmes de finale', 'Huitièmes de finale', 'Quarts de finale', 'Demi-finales', 'Finale'];
const koNames = n => KO_ALL.slice(KO_ALL.length - Math.round(Math.log2(n)));
const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const drawKO = list => { const s = shuffle(list), out = []; for (let i = 0; i < s.length; i += 2) out.push([s[i], s[i + 1]]); return out; };
const PO = 'Play-off';
const pairKey = (a, b) => [a, b].sort().join(' ¦ ');

/* ───────── lecture de l'état ───────── */
function uafFights(cfg) {
  return D.fights.filter(f => f.season === cfg.season && f.comp === cfg.comp && (cfg.team ? true : !f.team));
}
function findFight(fs, phase, a, b) {
  return fs.find(f => f.phase === phase && pairKey(f.a, f.b) === pairKey(a, b));
}
const groupPhase = (g, t) => `Poule ${g} - Tour ${t}`;
// équipes : « A / B / C » dans l'ordre de passage
const isTeam = s => String(s || '').includes(' / ');
const tName = s => (isTeam(s) ? members(s).map((n, i) => `<span class="tm">${i + 1}. ${fl(n)}</span>`).join(' ') : fl(s));
// Pronostic d'une affiche d'équipes, à partir du pronostic Face-à-Face de chaque duel possible.
// Duo (2 contre 2 en simultané) : moyenne des 4 duels en log-cotes, un peu accentuée (deux combattants
// lissent les accidents, le duo le plus fort gagne plus souvent qu'en 1 contre 1).
// Équipes à élimination (IGC, CCC) : relais exact dans l'ordre de passage — le vainqueur d'un duel reste,
// le perdant est remplacé par le suivant — on calcule la probabilité de chaque score final.
const PCACHE = new Map();
const pf = (x, y) => { const k = x + '|' + y; if (!PCACHE.has(k)) { const A = D.fBy.get(x), B = D.fBy.get(y); PCACHE.set(k, A && B ? proba(A, B).p : 0.5); } return PCACHE.get(k); };
const logit = p => Math.log(Math.max(1e-6, p) / Math.max(1e-6, 1 - p)), sig = x => 1 / (1 + Math.exp(-x));
function relay(A, B) {
  const nA = A.length, nB = B.length, dist = {};
  let cur = new Map([['0,0', 1]]), pA = 0;
  while (cur.size) {
    const nx = new Map();
    for (const [k, m] of cur) {
      const [i, j] = k.split(',').map(Number), p = pf(A[i], B[j]);
      const go = (ii, jj, mm) => {
        if (jj === nB) { const s = `${nB}/${ii}`; dist[s] = (dist[s] || 0) + mm; pA += mm; }
        else if (ii === nA) { const s = `${jj}/${nA}`; dist[s] = (dist[s] || 0) + mm; }
        else nx.set(`${ii},${jj}`, (nx.get(`${ii},${jj}`) || 0) + mm);
      };
      go(i, j + 1, m * p); go(i + 1, j, m * (1 - p));
    }
    cur = nx;
  }
  return { p: pA, dist };
}
function teamProba(a, b) { return teamForecast(a, b)?.p ?? null; }
function teamForecast(a, b) {
  const A = members(a), B = members(b);
  if (!A.length || !B.length || !A.every(n => D.fBy.has(n)) || !B.every(n => D.fBy.has(n))) return null;
  let s = 0; for (const x of A) for (const y of B) s += logit(pf(x, y));
  const m = s / (A.length * B.length);
  if (A.length <= 2 && B.length <= 2) return { p: sig(1.25 * m), kind: 'duo' };
  if (A.length === 4 && B.length === 4) {   // ISC : BO5, premier à 3 manches (manche : log-cotes moyennes ×0,75, calé sur l'historique)
    const q = sig(0.75 * m);
    const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
    const dist = {};
    for (let l = 0; l < 3; l++) { dist[`3/${l}`] = C(2 + l, l) * q ** 3 * (1 - q) ** l; dist[`${l}/3`] = C(2 + l, l) * (1 - q) ** 3 * q ** l; }
    const best = Object.entries(dist).sort((x, y) => y[1] - x[1])[0][0];
    return { p: dist['3/0'] + dist['3/1'] + dist['3/2'], kind: 'bo5', dist, best };
  }
  const R = relay(A, B), best = Object.entries(R.dist).sort((x, y) => y[1] - x[1])[0];
  return { p: R.p, kind: 'relay', dist: R.dist, best: best ? best[0] : null };
}
const minutes = s => { const m = /^(\d+)m$/.exec(String(s || '')); return m ? +m[1] : null; };

function standings(cfg, g, fs, extra = []) {
  const rows = Object.fromEntries(cfg.groups[g].map(n => [n, { name: n, pts: 0, diff: 0, w: 0, d: 0, l: 0, j: 0, met: new Set(), res: {} }]));
  const all = [...fs.filter(f => new RegExp(`^Poule ${g} - Tour \\d+$`).test(f.phase || '')).map(f => ({ a: f.a, b: f.b, winner: f.winner, draw: f.draw, t: minutes(f.score) })), ...extra];
  for (const f of all) {
    const A = rows[f.a], B = rows[f.b];
    if (!A || !B) continue;
    A.j++; B.j++; A.met.add(f.b); B.met.add(f.a);
    if (f.draw) { A.d++; B.d++; A.pts++; B.pts++; continue; }
    const W = f.winner === f.a ? A : B, L = W === A ? B : A, gap = f.t != null ? 60 - f.t : 0;
    W.w++; L.l++; W.pts += 3; W.diff += gap; L.diff -= gap; W.res[L.name] = 1; L.res[W.name] = 0;
  }
  const rk = n => (typeof D.fBy.get(n)?.rank === 'number' ? D.fBy.get(n).rank : 999);
  return Object.values(rows).sort((x, y) => y.pts - x.pts || y.diff - x.diff || (x.res[y.name] === 1 ? -1 : y.res[x.name] === 1 ? 1 : 0) || rk(x.name) - rk(y.name));
}

// appariements suisses dans une poule : on prend le premier libre, on lui cherche le mieux classé qu'il n'a pas encore affronté
function swissPairs(table) {
  const names = table.map(r => r.name), met = Object.fromEntries(table.map(r => [r.name, r.met]));
  const out = [];
  const rec = left => {
    if (!left.length) return true;
    const [p, ...rest] = left;
    for (let i = 0; i < rest.length; i++) {
      const q = rest[i];
      if (met[p].has(q)) continue;
      out.push([p, q]);
      if (rec(rest.filter((_, k) => k !== i))) return true;
      out.pop();
    }
    return false;
  };
  if (!rec(names)) { // impossible sans revanche : on accepte une revanche plutôt que de bloquer
    out.length = 0; for (let i = 0; i < names.length; i += 2) out.push([names[i], names[i + 1]]);
  }
  return out;
}

function playoffPairs(cfg, tables) {
  const gs = Object.keys(cfg.groups).sort(), out = [];
  for (let k = 0; k + 1 < gs.length; k += 2) {
    const X = gs[k], Y = gs[k + 1], tx = tables[X], ty = tables[Y];
    out.push([tx[2].name, ty[5].name, `3e ${X} – 6e ${Y}`], [tx[3].name, ty[4].name, `4e ${X} – 5e ${Y}`],
      [ty[2].name, tx[5].name, `3e ${Y} – 6e ${X}`], [ty[3].name, tx[4].name, `4e ${Y} – 5e ${X}`]);
  }
  return out;
}

const poolQualifiers = (st, tables) => { const out = []; for (let k = 0; k < st.q; k++) for (const g of st.G) out.push(tables[g][k].name); return out; };
function drawKOAvoid(cfg, list) {
  for (let t = 0; t < 500; t++) { const p = drawKO(list); if (p.every(([a, b]) => groupOf(cfg, a) !== groupOf(cfg, b))) return p; }
  return drawKO(list);
}
const groupOf = (cfg, n) => Object.keys(cfg.groups).find(g => cfg.groups[g].includes(n));
function drawR16(cfg, direct, poWinners, rnd = Math.random) {
  for (let tries = 0; tries < 500; tries++) {
    const p = [...poWinners].sort(() => rnd() - .5);
    if (direct.every((d, i) => groupOf(cfg, d) !== groupOf(cfg, p[i]))) return direct.map((d, i) => [d, p[i]]);
  }
  return direct.map((d, i) => [d, poWinners[i]]);
}

// état complet de la compétition, lu depuis l'Historique
/* ───────── Ultimate Survival Fight : battle royales ───────── */
const brPhase = k => `Battle royale ${k}`;
function brState(cfg, fs, k) {
  const members = cfg.brs[k], ph = brPhase(k);
  const elims = fs.filter(f => f.phase === ph).slice().reverse(); // chronologique
  const out = new Set(elims.map(f => (f.winner === f.a ? f.b : f.a)));
  const left = members.filter(n => !out.has(n));
  return { k, members, elims, left, winner: left.length === 1 ? left[0] : null };
}
function compState(cfg) {
  if (cfg.format !== 'usf') return uafState(cfg);
  const st = uafState({ ...cfg, groups: {}, format: 'ko' });
  st.usf = true;
  st.brs = Object.keys(cfg.brs || {}).sort((a, b) => a - b).map(k => brState(cfg, st.fs, k));
  st.brDone = st.brs.length && st.brs.every(b => b.winner);
  if (!st.brDone) { st.stage = 'Battle royales'; st.matches = []; }
  else if (!cfg.r16) st.stage = 'Tirage du tableau';
  return st;
}
// composition : chapeaux par tranche de classement, un combattant de chaque chapeau par groupe
function potsDraw(list, nGroups) {
  const groups = Array.from({ length: nGroups }, () => []);
  for (let i = 0; i < list.length; i += nGroups) shuffle(list.slice(i, i + nGroups)).forEach((n, j) => groups[j].push(n));
  return groups;
}

function uafState(cfg) {
  const fs = uafFights(cfg), G = Object.keys(cfg.groups || {}).sort(), T = G.length ? (cfg.tours || 4) : 0;
  const st = { fs, G, T, tables: {}, tours: [], stage: '', matches: [], champion: null, KO: cfg.koNames || KO, ko: cfg.format === 'ko' };
  for (const g of G) st.tables[g] = standings(cfg, g, fs);
  // tours de poule
  for (let t = 1; t <= T; t++) {
    const tour = { t, groups: {} };
    for (const g of G) {
      const ph = groupPhase(g, t), played = fs.filter(f => f.phase === ph);
      const planned = (cfg.pairings || {})[ph] || [];
      const list = planned.map(([a, b]) => ({ phase: ph, a, b, fight: findFight(fs, ph, a, b) }));
      for (const f of played) if (!list.some(m => m.fight === f)) list.push({ phase: ph, a: f.a, b: f.b, fight: f });
      tour.groups[g] = list;
    }
    tour.started = G.some(g => tour.groups[g].length);
    tour.done = G.every(g => tour.groups[g].length === cfg.groups[g].length / 2 && tour.groups[g].every(m => m.fight));
    st.tours.push(tour);
  }
  st.poolsDone = st.tours.every(t => t.done);
  st.nextTour = st.tours.find(t => !t.started)?.t || null;
  st.curTour = st.tours.find(t => t.started && !t.done) || [...st.tours].reverse().find(t => t.started) || null;
  st.pools = cfg.format === 'pools'; st.q = cfg.qual || 2;
  // play-off
  st.playoff = (cfg.playoff || []).map(([a, b, lab]) => ({ phase: PO, a, b, lab, fight: findFight(fs, PO, a, b) }));
  st.poDone = st.playoff.length && st.playoff.every(m => m.fight);
  // Play-In (avant les poules) : Starting Cup, UAF
  st.pi = Array.isArray(cfg.playin) ? cfg.playin.map(([a, b, lab]) => ({ phase: 'Play-In', a, b, lab, fight: findFight(fs, 'Play-In', a, b) })) : [];
  st.playin = st.pi.length > 0;
  st.piDone = st.playin && st.pi.every(m => m.fight);
  st.piWinners = st.piDone ? st.pi.map(m => m.fight.winner) : [];
  st.piLosers = st.piDone ? st.pi.map(m => (m.fight.winner === m.a ? m.b : m.a)) : [];
  // tableau final
  const win = m => (m.fight ? (m.fight.draw ? null : m.fight.winner) : null);
  st.rounds = [];
  if (cfg.r16) {
    let cur = cfg.r16.map(([a, b]) => ({ a, b }));
    st.KO.forEach((ph, r) => {
      const ms = cur.map(m => ({ phase: ph, a: m.a, b: m.b, bye: r === 0 && !m.a !== !m.b, fight: m.a && m.b ? findFight(fs, ph, m.a, m.b) : null }));
      st.rounds.push(ms);
      const nx = [];
      // 1er tour : un adversaire absent (null) = exempt, il passe directement
      const adv = m => (r === 0 && m.a && !m.b ? m.a : r === 0 && m.b && !m.a ? m.b : win(m));
      for (let i = 0; i + 1 < ms.length; i += 2) nx.push({ a: adv(ms[i]), b: adv(ms[i + 1]) });
      cur = nx;
    });
    const fin = st.rounds[st.KO.length - 1]?.[0];
    st.champion = fin && win(fin);
  }
  // étape en cours + combats à jouer
  if (st.champion) st.stage = 'Terminée';
  else if (st.rounds.length) {
    const r = st.rounds.findIndex(ms => ms.some(m => m.a && m.b && !m.fight));
    st.stage = r >= 0 ? st.KO[r] : 'Tableau final';
    st.matches = r >= 0 ? st.rounds[r].filter(m => m.a && m.b) : [];
  } else if (st.playin && !G.length) { st.stage = st.piDone ? 'Tirage des poules' : 'Play-In'; st.matches = st.piDone ? [] : st.pi; }
  else if (st.playoff.length) { st.stage = st.poDone ? 'Tirage des 8es' : PO; st.matches = st.playoff; }
  else if (st.ko || (st.pools && st.poolsDone)) st.stage = 'Tirage du tableau';
  else if (st.poolsDone) st.stage = 'Fin des poules';
  else if (st.curTour && !st.curTour.done) { st.stage = `Poules · tour ${st.curTour.t}`; st.matches = G.flatMap(g => st.curTour.groups[g]); }
  else st.stage = st.nextTour ? `Poules · tour ${st.nextTour} à tirer` : 'Poules';
  return st;
}

/* ───────── simulation (top 10 des favoris) ───────── */
/* Une seule simulation partagée par la page Compétition et l'onglet Favoris :
   même nombre de tirages, tirage pseudo-aléatoire fixé par l'état de la compétition
   (les chiffres ne bougent qu'avec un nouveau résultat, pas en rechargeant la page). */
const SIM_N = 6000, _simCache = new Map();
function simulate(cfg, st, N = SIM_N) {
  const key = N + '|' + JSON.stringify(cfg) + '|' + JSON.stringify((st.fs || []).map(f => [f.phase, f.a, f.b, f.winner, f.draw, f.score]));
  if (_simCache.has(key)) return _simCache.get(key);
  let h = 2166136261; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  const real = Math.random; Math.random = rng(h);
  let res; try { res = simulateRaw(cfg, st, N); } finally { Math.random = real; }
  if (_simCache.size > 20) _simCache.clear();
  _simCache.set(key, res);
  return res;
}
// encore en lice : une fois le tableau tiré, on retire les non-qualifiés et les battus du tableau
function stillIn(cfg, st, sim) {
  if (!cfg.r16 || !cfg.r16.length) return sim.filter(x => x.title > 0);
  const inKO = new Set(cfg.r16.flat()), out = new Set();
  for (const r of st.rounds || []) for (const m of r || []) if (m.fight && !m.fight.draw && m.fight.winner) [m.a, m.b].forEach(n => { if (n && n !== m.fight.winner) out.add(n); });
  return sim.filter(x => inKO.has(x.name) && !out.has(x.name));
}
// colonne « prochaine étape » du top 10 : le tour qui suit celui en cours (8es → quarts → demies)
function nextStage(cfg, st) {
  if (!cfg.r16 || !cfg.r16.length) return st.ko ? 'sf' : 'r16';
  const stages = ['r32', 'r16', 'qf', 'sf', 'final'].slice(5 - st.KO.length);
  let r = 0; while (st.rounds[r] && st.rounds[r].length && st.rounds[r].every(m => m.fight)) r++;
  const k = stages[r + 1];
  return k && k !== 'final' ? k : 'sf';
}
const STAGE_LAB = { r32: '16es', r16: '8es', qf: 'Quarts', sf: 'Demies' };

function simulateRaw(cfg, st, N = SIM_N) {
  const cache = new Map();
  const p1 = (a, b) => { const k = a + '|' + b; if (!cache.has(k)) { const A = D.fBy.get(a), B = D.fBy.get(b); cache.set(k, A && B ? proba(A, B).p : (teamProba(a, b) ?? 0.5)); } return cache.get(k); };
  const bo3 = (a, b) => { if (!b) return a; if (!a) return b; if (members(a).length > 2) return Math.random() < p1(a, b) ? a : b; const p = p1(a, b), q = p * p / (p * p + (1 - p) * (1 - p)); return Math.random() < q ? a : b; };
  const single = (a, b) => { const r = Math.random(), p = p1(a, b); if (r < 0.04) return { a, b, draw: true }; const w = Math.random() < p ? a : b; return { a, b, winner: w, t: 5 + Math.floor(Math.random() * 50) }; };
  const K = ['title', 'final', 'sf', 'qf', 'r16', 'r32', 'direct', 'po', 'out', 'br'];
  const cnt = {}; const bump = (n, k) => { (cnt[n] = cnt[n] || Object.fromEntries(K.map(x => [x, 0])))[k]++; };
  const done = m => m.fight && !m.fight.draw ? m.fight.winner : null;
  for (let s = 0; s < N; s++) {
    let tables = st.tables;
    if (!st.poolsDone) {
      tables = {};
      for (const g of st.G) {
        const extra = [];
        for (const tour of st.tours) {
          let ms = tour.groups[g];
          if (!ms.length) ms = swissPairs(standings(cfg, g, st.fs, extra)).map(([a, b]) => ({ a, b }));
          for (const m of ms) if (!m.fight) extra.push(single(m.a, m.b));
        }
        tables[g] = standings(cfg, g, st.fs, extra);
      }
    }
    let pairs;
    if (st.usf) {
      const winners = st.brs.map(b => {
        if (b.winner) { bump(b.winner, 'br'); return b.winner; }
        const left = [...b.left];
        while (left.length > 1) { const i = Math.floor(Math.random() * left.length); let j = Math.floor(Math.random() * (left.length - 1)); if (j >= i) j++; const w = Math.random() < p1(left[i], left[j]) ? i : j; left.splice(w === i ? j : i, 1); }
        bump(left[0], 'br'); return left[0];
      });
      pairs = cfg.r16 ? cfg.r16.map(x => [...x]) : drawKO(winners);
    } else if (st.ko) pairs = cfg.r16 ? cfg.r16.map(x => [...x]) : drawKO(cfg.participants || []);
    else if (st.pools) {
      for (const g of st.G) tables[g].forEach((r, i) => bump(r.name, i < st.q ? 'direct' : 'out'));
      pairs = cfg.r16 ? cfg.r16.map(x => [...x]) : drawKOAvoid(cfg, poolQualifiers(st, tables));
    }
    else {
      for (const g of st.G) tables[g].forEach((r, i) => bump(r.name, i < 2 ? 'direct' : i < 6 ? 'po' : 'out'));
      const po = st.playoff.length ? st.playoff : playoffPairs(cfg, tables).map(([a, b]) => ({ a, b }));
      const poW = po.map(m => done(m) || bo3(m.a, m.b));
      const direct = st.G.flatMap(g => [tables[g][0].name, tables[g][1].name]);
      pairs = cfg.r16 ? cfg.r16.map(x => [...x]) : drawR16(cfg, direct, poW);
    }
    const nR = st.KO.length, stage = ['r32', 'r16', 'qf', 'sf', 'final'].slice(5 - nR);
    for (let r = 0; r < nR; r++) {
      pairs.flat().forEach(n => bump(n, stage[r]));
      const real = st.rounds[r] || [];
      const w = pairs.map(([a, b], i) => { const m = real[i]; return m && m.a === a && m.b === b && done(m) ? done(m) : bo3(a, b); });
      if (r === nR - 1) { bump(w[0], 'title'); break; }
      pairs = []; for (let i = 0; i + 1 < w.length; i += 2) pairs.push([w[i], w[i + 1]]);
    }
  }
  return Object.entries(cnt).map(([name, c]) => ({ name, ...Object.fromEntries(K.map(k => [k, c[k] / N])) })).sort((a, b) => b.title - a.title || b.final - a.final || b.r16 - a.r16);
}

/* Certitudes mathématiques en poule (sans hypothèse sur les affiches à venir) :
   - impossible d'être dans les k premiers si au moins k adversaires ont déjà PLUS de points que son maximum ;
   - assuré d'être dans les k premiers si moins de k adversaires peuvent encore atteindre ses points actuels. */
function poolCertainty(cfg, st, g) {
  const T = cfg.tours || 4, rows = st.tables[g];
  const mx = r => r.pts + 3 * (T - r.j);
  const out = {};
  for (const r of rows) {
    const others = rows.filter(x => x !== r);
    const above = k => others.filter(x => x.pts > mx(r)).length >= k;      // ne peut plus finir dans les k premiers
    const safe = k => others.filter(x => mx(x) >= r.pts).length < k;        // finit forcément dans les k premiers
    const q = cfg.format === 'pools' ? (cfg.qual || 1) : 2;
    out[r.name] = { top2: safe(q), noTop2: above(q), top6: safe(6), noTop6: above(6) };
  }
  return out;
}
// affichage d'une proba : jamais 0 % ou 100 % si ce n'est pas mathématiquement acquis
function pctSafe(p, sure, impossible) {
  if (impossible) return '0 %';
  if (sure) return '100 %';
  if (p < 0.001) return '< 0,1 %';
  if (p > 0.999) return '> 99,9 %';
  return (100 * p).toLocaleString('fr-FR', { maximumFractionDigits: p < 0.1 ? 1 : 0 }) + ' %';
}


const orgaTabs = (o, cur) => `<div class="tabs" style="margin-top:-4px">${[['main', 'Compétition', `#/orga/${enc(o.id)}`], ['fav', 'Favoris', `#/orga/${enc(o.id)}/favoris`]].map(([k, l, h]) => `<a href="${h}" class="tabl ${k === cur ? 'on' : ''}">${l}</a>`).join('')}</div>`;

function favorisPage(o) {
  if (!o) return setView(head('Compétition introuvable', '<a href="#/orga">Retour</a>'));
  const cfg = o.data, st = compState(cfg), N_ = SIM_N;
  if (st.champion) return setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › <a href="#/orga/${enc(o.id)}">${esc(o.comp)} ${esc(o.season)}</a> › Favoris</div>${orgaTabs(o, 'fav')}<p class="muted">Compétition terminée : vainqueur ${fl(st.champion)}.</p>`);
  if (compState(cfg).playin && !compState(cfg).G.length) return setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › <a href="#/orga/${enc(o.id)}">${esc(o.comp)} ${esc(o.season)}</a> › Favoris</div>${orgaTabs(o, 'fav')}<p class="muted">Les pronostics s’affichent une fois les poules tirées, après le Play-In.</p>`);
  const sim = simulate(cfg, st, N_), by = Object.fromEntries(sim.map(x => [x.name, x])), alive = stillIn(cfg, st, sim);
  const top = alive.filter(x => x.title > 0).slice(0, 12), maxT = Math.max(...top.map(x => x.title), 0.01);
  // même règle : pas de 0 % / 100 % sans certitude (ici : déjà qualifié ou déjà éliminé dans le tableau réel)
  const inR16 = new Set((cfg.r16 || []).flat());
  const pf = (p, sure = false) => (sure ? '100 %' : p > 0.999 ? '> 99,9 %' : p < 0.001 ? (p > 0 ? '< 0,1 %' : '—') : (100 * p).toLocaleString('fr-FR', { maximumFractionDigits: p < 0.1 ? 1 : 0 }) + ' %');
  const heat = (p, sure) => `<td class="n"><span class="hc" style="--a:${Math.min(1, p)};--hc:var(--accent)">${pf(p, sure)}</span></td>`;
  const bars = top.map(x => `<div class="fbar"><span class="nm">${av(x.name, 22)}${fl(x.name)}</span><span class="tr"><i style="width:${100 * x.title / maxT}%;background:${uc(D.fBy.get(x.name)?.universe)}"></i></span><b>${pf(x.title)}</b></div>`).join('');
  const cols = [...['r32', 'r16', 'qf', 'sf', 'final'].slice(5 - st.KO.length), 'title'];
  const colLab = { r32: '16es', r16: '8es', qf: 'Quarts', sf: 'Demies', final: 'Finale', title: 'Titre' };
  const path = alive.slice(0, 16).map(x => `<tr><td><div class="who">${av(x.name, 22)}${fl(x.name)}</div></td>${cols.map((k, r) => heat(x[k], r === 0 ? inR16.has(x.name) : (st.rounds[r - 1] || []).some(m => m.fight && m.fight.winner === x.name))).join('')}</tr>`).join('');
  let pools = '';
  if (st.usf && !st.brDone) {
    pools = `<div class="sect"><h2>Qui gagne chaque battle royale ?</h2><span>0 % seulement si éliminé, 100 % seulement si dernier debout</span></div>
      <div class="grid g2">${st.brs.map(b => `<section class="card"><div class="chead"><h2>Battle royale ${b.k}</h2><span class="muted sm">${b.left.length} en lice</span></div><div class="fbars">${b.members.map(n => ({ n, p: (by[n] || {}).br || 0, out: !b.left.includes(n) })).sort((x, y) => y.p - x.p).slice(0, 8).map(x => `<div class="fbar"><span class="nm">${av(x.n, 22)}${fl(x.n)}</span><span class="tr"><i style="width:${100 * x.p}%;background:${uc(D.fBy.get(x.n)?.universe)}"></i></span><b>${pctSafe(x.p, b.winner === x.n, x.out)}</b></div>`).join('')}</div></section>`).join('')}</div>`;
  } else if (!st.poolsDone && st.pools) {
    pools = `<div class="sect"><h2>Qualification par poule</h2><span>vert : qualifié pour les quarts (${st.q === 1 ? '1er' : `${st.q} premiers`}) · rouge : éliminé</span></div>
      <div class="grid pools">${st.G.map(g => {
        const C = poolCertainty(cfg, st, g);
        return `<section class="card"><div class="chead"><h2>Poule ${g}</h2></div><table class="t qtab"><thead><tr><th>#</th><th>Combattant</th><th class="n">Pts</th><th></th><th class="n">Qualifié</th><th class="n">Éliminé</th></tr></thead><tbody>
        ${st.tables[g].map((r, i) => {
          const x = by[r.name] || { direct: 0, out: 0 }, c = C[r.name];
          const tag = c.top2 ? '<span class="tag good">Qualifié</span>' : c.noTop2 ? '<span class="tag bad">Éliminé</span>' : '';
          return `<tr><td>${i + 1}</td><td><div class="who">${av(r.name, 22)}${fl(r.name)}</div>${tag ? `<div style="margin-top:3px">${tag}</div>` : ''}</td><td class="n"><b>${r.pts}</b></td>
            <td class="qbar"><div class="stack3"><i class="q" style="width:${100 * x.direct}%"></i><i class="o" style="width:${100 * x.out}%"></i></div></td>
            <td class="n pos">${pctSafe(x.direct, c.top2, c.noTop2)}</td><td class="n neg">${pctSafe(x.out, c.noTop2, c.top2)}</td></tr>`;
        }).join('')}</tbody></table></section>`;
      }).join('')}</div>
      <p class="muted sm mt">0 % et 100 % ne s’affichent que si c’est mathématiquement acquis. Sinon, une chance très faible s’affiche « &lt; 0,1 % ».</p>`;
  } else if (!st.poolsDone) {
    pools = `<div class="sect"><h2>Qualification par poule</h2><span>vert : 8es directs (1er–2e) · moutarde : play-off (3e–6e) · rouge : éliminé (7e–8e)</span></div>
      <div class="grid pools">${st.G.map(g => {
        const C = poolCertainty(cfg, st, g);
        return `<section class="card"><div class="chead"><h2>Poule ${g}</h2></div><table class="t qtab"><thead><tr><th>#</th><th>Combattant</th><th class="n">Pts</th><th></th><th class="n">8es</th><th class="n">Play-off</th><th class="n">Éliminé</th></tr></thead><tbody>
        ${st.tables[g].map((r, i) => {
          const x = by[r.name] || { direct: 0, po: 0, out: 0 }, c = C[r.name];
          const tag = c.top2 ? '<span class="tag good">8es assurés</span>' : c.noTop6 ? '<span class="tag bad">Éliminé</span>' : c.top6 && !c.noTop2 ? '' : c.top6 ? '<span class="tag gold">Play-off assurés</span>' : '';
          return `<tr><td>${i + 1}</td><td><div class="who">${av(r.name, 22)}${fl(r.name)}</div>${tag ? `<div style="margin-top:3px">${tag}</div>` : ''}</td><td class="n"><b>${r.pts}</b></td>
            <td class="qbar"><div class="stack3"><i class="q" style="width:${100 * x.direct}%"></i><i class="p" style="width:${100 * x.po}%"></i><i class="o" style="width:${100 * x.out}%"></i></div></td>
            <td class="n pos">${pctSafe(x.direct, c.top2, c.noTop2)}</td>
            <td class="n" style="color:var(--accent)">${pctSafe(x.po, c.noTop2 && c.top6, c.top2 || c.noTop6)}</td>
            <td class="n neg">${pctSafe(x.out, c.noTop6, c.top6)}</td></tr>`;
        }).join('')}</tbody></table></section>`;
      }).join('')}</div>
      <p class="muted sm mt">0 % et 100 % ne s’affichent que si c’est mathématiquement acquis (points actuels et points encore possibles, sans rien supposer des affiches à venir). Sinon, une chance très faible s’affiche « &lt; 0,1 % ».</p>`;
  }
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › <a href="#/orga/${enc(o.id)}">${esc(o.comp)} ${esc(o.season)}</a> › Favoris</div>
    <section class="hero"><div class="eyebrow">${esc(o.comp)} · ${esc(o.season)} · ${esc(st.stage)}</div><h1>Qui va gagner ?</h1>
      <div class="row"><span>${N(N_)} simulations de la fin de la compétition avec le pronostic du Face-à-Face (${st.pools ? 'poules, tirage des quarts et BO3 compris' : st.ko ? 'tirage du tableau et BO3 compris' : 'tours suisses, play-off, tirage des 8es et BO3 compris'}).</span></div></section>
    ${orgaTabs(o, 'fav')}
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Chances de titre</h2></div><div class="fbars">${bars}</div></section>
      <section class="card"><div class="chead"><h2>Parcours des favoris</h2></div><table class="t"><thead><tr><th>Combattant</th>${cols.map(k => `<th class="n">${colLab[k]}</th>`).join('')}</tr></thead><tbody>${path}</tbody></table></section>
    </div>
    ${pools}`);
}

/* ───────── clôture : Palmarès + Combat de la compétition + MVP ───────── */
const UNIV_SHEET = { 'Fairy Tail': 'FairyTail', 'Jujutsu Kaisen': 'Jujutsu Kaizen' }; // orthographe du Sheets
const PH1 = { 'Huitièmes de finale': 'Huitième de finale', 'Quarts de finale': 'Quart de finale', 'Demi-finales': 'Demi-finale' };
function fightNote(f) {
  const ph = PH1[f.phase] || f.phase || '';
  const m = /^(\d+)\/(\d+)$/.exec(f.score || ''), t = minutes(f.score);
  if (m) { const x = +m[1], y = +m[2], hi = Math.max(x, y), lo = Math.min(x, y); return `${ph}, ${hi}-${lo} en ${x + y} manches`; }
  return t != null ? `${ph}, ${t} min` : ph;
}
function closeCandidates(cfg, st) {
  const fs = st.fs.filter(f => !f.draw && f.winner);
  const pw = f => { const W = D.fBy.get(f.winner), L = D.fBy.get(f.winner === f.a ? f.b : f.a); return W && L ? proba(W, L).p : 0.5; };
  const man = f => { const m = /^(\d+)\/(\d+)$/.exec(f.score || ''); return m ? +m[1] + +m[2] : 0; };
  const ko = f => st.KO.includes(f.phase) || f.phase === PO;
  const bf = [], seen = new Set();
  const add = (f, why) => { if (f && !seen.has(f.i)) { seen.add(f.i); bf.push({ f, why }); } };
  add([...fs].sort((a, b) => pw(a) - pw(b))[0], 'La plus grosse surprise');
  add([...fs].filter(ko).sort((a, b) => man(b) - man(a) || st.KO.indexOf(b.phase) - st.KO.indexOf(a.phase))[0], 'Le combat le plus long');
  add([...fs].filter(f => ko(f) && man(f) >= 3).sort((a, b) => Math.abs(pw(a) - .5) - Math.abs(pw(b) - .5))[0], 'Le plus serré au pronostic');
  // MVP
  const S = {};
  for (const f of st.fs) for (const n of [f.a, f.b]) {
    const s = S[n] = S[n] || { name: n, w: 0, l: 0, d: 0, pts: 0, exp: 0 };
    if (f.draw) s.d++; else if (f.winner === n) { s.w++; s.exp += 1 - pw(f); } else s.l++;
    const p = n === f.a ? f.pa : f.pb; if (typeof p === 'number') s.pts += p;
  }
  const arr = Object.values(S), mvp = [], ms = new Set();
  const addM = (s, why) => { if (s && !ms.has(s.name)) { ms.add(s.name); mvp.push({ ...s, why }); } };
  addM(S[st.champion], 'Vainqueur de la compétition');
  addM([...arr].sort((a, b) => (b.w - b.l) - (a.w - a.l) || b.w - a.w)[0], 'Meilleur bilan');
  addM([...arr].sort((a, b) => b.pts - a.pts)[0], 'Le plus de points UAF gagnés');
  addM([...arr].sort((a, b) => b.exp - a.exp)[0], 'Victoires les plus inattendues');
  return { bf, mvp, all: arr.sort((a, b) => a.name.localeCompare(b.name)), fights: fs };
}
function closeCard(o, cfg, st, can) {
  if (!st.champion) return '';
  if (cfg.team) return teamCloseCard(o, cfg, st, can);
  if (cfg.closed) {
    const c = cfg.closed;
    return `<section class="card mt next" style="border-left-color:var(--good)"><div class="chead"><h2>Compétition clôturée</h2><span class="muted sm">${esc(c.at || '')}</span></div>
      <div class="list"><div class="li"><span class="tag gold">Palmarès</span><div class="grow">${fl(c.winner)} <span class="muted">· finaliste</span> ${fl(c.finalist)} <span class="muted">· ${esc(c.univ)}</span></div></div>
      ${c.bf ? `<div class="li"><span class="tag">BF</span><div class="grow">${fl(c.bf[0])} vs ${fl(c.bf[1])}<div class="sub">${esc(c.bf[2] || '')}</div></div></div>` : ''}
      ${c.mvp ? `<div class="li"><span class="tag good">MVP</span><div class="grow">${fl(c.mvp[0])}<div class="sub">${esc(c.mvp[1] || '')}</div></div></div>` : ''}</div></section>`;
  }
  const fin = st.rounds[st.KO.length - 1][0], finalist = fin.fight.winner === fin.a ? fin.b : fin.a;
  const C = closeCandidates(cfg, st), uni = D.fBy.get(st.champion)?.universe || '';
  const fOpt = (f, why) => `<option value="${f.i}">${why ? '★ ' + esc(why) + ' — ' : ''}${esc(f.winner)} bat ${esc(f.winner === f.a ? f.b : f.a)} · ${esc(f.phase)}${f.score ? ' · ' + esc(f.score) : ''}</option>`;
  const mOpt = (s, why) => `<option value="${esc(s.name)}">${why ? '★ ' + esc(why) + ' — ' : ''}${esc(s.name)} · ${s.w}V ${s.d}N ${s.l}D · ${s.pts > 0 ? '+' : ''}${s.pts} pts</option>`;
  return `<section class="card mt next" id="closeCard"><div class="chead"><h2>Clôturer la compétition</h2></div>
    <p class="muted sm" style="margin-bottom:12px">Ajoute une ligne au Palmarès et deux aux Récompenses (Combat de la compétition, MVP), dans le même format que tes lignes existantes. Les ★ sont les propositions du viewer ; tu peux choisir n’importe quel autre combat ou combattant.</p>
    <div class="fgrid">
      <label class="w2">Vainqueur<input value="${esc(st.champion)}" disabled></label>
      <label class="w2">Finaliste<input value="${esc(finalist)}" disabled></label>
      <label class="w2">Univers crédité<input id="cUni" value="${esc(UNIV_SHEET[uni] || uni)}"></label>
      <label class="w2">Note du palmarès<input id="cPalNote" placeholder="facultatif"></label>
      <label class="w4">Combat de la compétition<select id="cBF">${C.bf.map(x => fOpt(x.f, x.why)).join('')}<option disabled>──────────</option>${C.fights.filter(f => !C.bf.some(x => x.f === f)).map(f => fOpt(f)).join('')}</select></label>
      <label class="w4">Note du combat<input id="cBFNote" value="${esc(C.bf[0] ? fightNote(C.bf[0].f) : '')}"></label>
      <label class="w4">MVP<select id="cMVP">${C.mvp.map(s => mOpt(s, s.why)).join('')}<option disabled>──────────</option>${C.all.filter(s => !C.mvp.some(x => x.name === s.name)).map(s => mOpt(s)).join('')}</select></label>
      <label class="w4">Note du MVP<input id="cMVPNote" placeholder="ex. Jamais tombé de la compétition"></label>
    </div>
    <div style="margin-top:14px"><button class="btn big" id="doClose" ${can ? '' : 'disabled'}>Inscrire au Palmarès et aux Récompenses</button></div></section>`;
}
function bindClose(o, cfg, st) {
  const card = $('#closeCard'); if (!card) return;
  if (cfg.team) return bindTeamClose(o, cfg, st);
  const bf = $('#cBF'), note = $('#cBFNote');
  bf.onchange = () => { const f = D.fByI.get(+bf.value); if (f) note.value = fightNote(f); };
  $('#doClose').onclick = async () => {
    const b = $('#doClose');
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer l’inscription ?'; return; }
    b.disabled = true; b.textContent = 'Inscription…';
    const fin = st.rounds[st.KO.length - 1][0], finalist = fin.fight.winner === fin.a ? fin.b : fin.a;
    const code = cfg.code || D.comps.competitions.find(c => c['Compétition'] === cfg.comp)?.Code || cfg.comp;
    const f = D.fByI.get(+bf.value), loser = f.winner === f.a ? f.b : f.a, mvp = $('#cMVP').value;
    const closed = { at: new Date().toLocaleString('fr-FR'), winner: st.champion, finalist, univ: $('#cUni').value.trim(),
      bf: [f.winner, loser, note.value.trim()], mvp: [mvp, $('#cMVPNote').value.trim()] };
    try {
      const stepOf = (D.calendar.steps || []).find(x => x.code === code);
      // coupes par ligue : le Calendrier n'avance qu'une fois toutes les ligues clôturées
      const lastLeague = !cfg.league || crossLeagues().every(l => l === cfg.league || (D.orga || []).some(x => x.id === leagueCupId(code, l, cfg.season) && x.status === 'Terminée'));
      await api('/api/orga/close', {
        id: o.id, season: o.season, comp: o.comp, data: { ...cfg, closed },
        advance_to: stepOf && +stepOf.n === curStep() && lastLeague ? curStep() + 1 : null,
        palmares: [cfg.season, code, cfg.comp, 'Individuelle', st.champion, finalist, closed.univ, $('#cPalNote').value.trim(), '0'],
        rewards: [[cfg.season, 'BF', 'Combat de la Compétition', cfg.comp, f.winner, loser, closed.bf[2], '0'],
          [cfg.season, 'MVP', 'Meilleur Combattant de la Compétition', cfg.comp, mvp, '', closed.mvp[1], '0']],
      });
      await load('/api/data'); toast(`${st.champion} inscrit au palmarès de l’${cfg.comp}.${stepOf && +stepOf.n === curStep() - 1 ? ' Le Calendrier passe à l’étape suivante.' : ''}`); route();
    } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Inscrire au Palmarès et aux Récompenses'; }
  };
}

/* ───────── sauvegarde ───────── */
async function saveCfg(o, msg) {
  await api('/api/orga/save', { id: o.id, season: o.season, comp: o.comp, status: o.status || 'En cours', data: o.data });
  await load('/api/data'); if (msg) toast(msg); route();
}
const today = () => new Date().toISOString().slice(0, 10);

/* ───────── pages ───────── */
/* ───────── le Calendrier pilote l'Organisation ───────── */
function stepType(s) {
  const e = s.event || '';
  if (/PSP|Patch/i.test(e)) return 'psp';
  if (/New Main Ranking/i.test(e)) return 'nmr';
  if (/C[ée]r[ée]monie/i.test(e)) return 'ceremony';
  if (/Nouveaux Combattants/i.test(e)) return 'announce-new';
  if (/S[ée]lections/i.test(e)) return 'announce-sel';
  if (s.code && s.code !== '—') return 'comp';
  return 'event';
}
const TYPE_LAB = { psp: 'Patch', nmr: 'Classement', ceremony: 'Clôture', 'announce-new': 'Annonce', 'announce-sel': 'Annonce', comp: 'Compétition', event: 'Événement' };
// compétitions que le viewer sait créer aujourd'hui (les autres arrivent dans l'ordre du cahier des charges)
const KO_COMPS = { RC: 8, CC: 8, WC: 4 };
// coupes de classement à poules (qualifiés du New Main Ranking) → quarts en BO3
const POOL_COMPS = {
  PC: { groups: 4, size: 4, type: 'rr', qual: 2 },
  FC: { groups: 8, size: 4, type: 'rr', qual: 1 },
  AC: { groups: 8, size: 8, type: 'swiss', tours: 4, qual: 1 },
};
// tour 1 suisse : la moitié haute du classement contre la moitié basse (1–5, 2–6…)
const foldPairs = list => { const h = list.length / 2; return list.slice(0, h).map((n, i) => [n, list[i + h]]); };
// tous contre tous (méthode du cercle) : n−1 tours
function roundRobin(list) {
  const a = [...list]; if (a.length % 2) a.push(null);
  const n = a.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pr = []; for (let i = 0; i < n / 2; i++) { const x = a[i], y = a[n - 1 - i]; if (x && y) pr.push(r % 2 ? [y, x] : [x, y]); }
    rounds.push(pr); a.splice(1, 0, a.pop());
  }
  return rounds;
}
const orgaId = (code, season) => `${code}-${season}`;
const curStep = () => +D.calendar.current || 0;
async function setStep(n, msg) { await api('/api/calendar/step', { step: n }); await load('/api/data'); if (msg) toast(msg); route(); }

// arène la moins utilisée (onglet Arènes, sinon Historique)
function suggestArena() {
  const used = {}; for (const f of D.fights) if (f.arena) used[f.arena] = (used[f.arena] || 0) + 1;
  const list = (D.arenas || []).map(a => ({ n: a.Nom, u: typeof a["Nombre d'utilisation"] === 'number' ? a["Nombre d'utilisation"] : used[a.Nom] || 0 }));
  return list.sort((x, y) => x.u - y.u)[0]?.n || '';
}
// participants proposés selon la règle de chaque compétition
function suggestParticipants(code, season) {
  const pal = D.palmares || [], seasons = [...new Set(pal.map(p => String(p.Saison)))].sort();
  const prev = seasons.filter(s => s < season).pop();
  const win = p => p['Vainqueur (combattant ou équipe)'];
  if (code === 'RC') {
    const nmr = (D.orga || []).find(o => o.id === orgaId('NMR', season));
    if (nmr?.data?.cups?.RC) return { list: nmr.data.cups.RC, why: 'Places 1 à 8 du New Main Ranking.' };
    return { list: [...D.F].filter(f => typeof f.rank === 'number').sort((a, b) => a.rank - b.rank || (b.ratio || 0) - (a.ratio || 0)).slice(0, 8).map(f => f.name), why: 'New Main Ranking pas encore fait : 8 premiers du rang réel actuel (à revoir).', warn: true };
  }
  if (code === 'CC') return { list: pal.filter(p => String(p.Saison) === season && p.Code === 'LP').map(win).filter(n => D.fBy.has(n)).slice(0, 8), why: 'Champions de ligue de la saison (Palmarès, code LP).' };
  if (code === 'WC') return { list: ['RC', 'PC', 'FC', 'AC'].map(c => pal.find(p => String(p.Saison) === prev && p.Code === c)).filter(Boolean).map(win), why: `Vainqueurs des Royal, Presidential, Federal et Admiral Cups ${prev || ''}.` };
  return { list: [], why: '' };
}

function stepAction(s, can) {
  const t = stepType(s), cur = curStep(), n = +s.n, season = D.meta.season;
  const o = s.code && (D.orga || []).find(x => x.id === orgaId(s.code, season));
  if (STATIC) {   // site public : seulement « Suivre » / « Voir » sur ce qui existe déjà
    const has = id => (D.orga || []).some(x => x.id === id);
    if (o) return `<a class="btn ${o.status === 'Terminée' ? 'ghost' : ''} sm" href="#/orga/${enc(o.id)}">${o.status === 'Terminée' ? 'Voir' : 'Suivre'}</a>`;
    if (t === 'nmr' && has(orgaId('NMR', season))) return `<a class="btn ghost sm" href="#/orga/nmr">Voir</a>`;
    if (t === 'ceremony' && has(orgaId('CER', season))) return `<a class="btn ghost sm" href="#/orga/ceremonie">Voir</a>`;
    if (t === 'announce-sel' && (D.orga || []).some(x => x.id.startsWith('SEL-') && x.season === season)) return `<a class="btn ghost sm" href="#/orga/selections">Voir</a>`;
    if ((s.code === 'LC' || s.code === 'LSC') && (D.orga || []).some(x => x.id.startsWith(s.code + '-') && x.season === season)) return `<a class="btn sm" href="#/orga/${s.code.toLowerCase()}">Suivre</a>`;
    if (n <= cur && histHas(s)) return `<a class="btn ghost sm" href="#/orga/hist/${enc(histName(s))}">Voir</a>`;
    return n < cur ? '<span class="muted sm">Fait</span>' : '';
  }
  if (o) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/${enc(o.id)}">${o.status === 'Terminée' ? 'Voir' : 'Ouvrir'}</a>`;
  if (t === 'nmr') { const done = (D.orga || []).find(x => x.id === orgaId('NMR', season)); if (done) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/nmr">Voir</a>`; }
  if (t === 'ceremony' && (D.orga || []).find(x => x.id === orgaId('CER', season))) return `<a class="btn ghost sm" href="#/orga/ceremonie">Voir</a> <a class="btn ${(D.orga || []).some(x => x.id === orgaId('FIN', season)) ? 'ghost' : ''} sm" href="#/orga/fin">Fin de saison</a>${(D.orga || []).some(x => x.id === orgaId('FIN', season)) ? ' <a class="btn sm" href="#/orga/plan">Calendrier suivant</a>' : ''}`;
  if (t === 'psp' && (n <= cur)) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/psp">${n === cur ? 'Ouvrir' : 'Voir'}</a>`;
  if (t === 'announce-sel' && n <= cur) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/selections">${n === cur ? 'Ouvrir' : 'Voir'}</a>`;
  if (t === 'announce-new' && n <= cur) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/annonce">${n === cur ? 'Ouvrir' : 'Voir'}</a>`;
  if (n < cur && histHas(s)) return `<a class="btn ghost sm" href="#/orga/hist/${enc(histName(s))}">Voir</a>`;
  if (n < cur) return '<span class="muted sm">Fait</span>';
  if (n > cur) return '';
  if (!can) return '<span class="muted sm">Liaison inactive</span>';
  if (t === 'nmr') return `<a class="btn sm" href="#/orga/nmr">Ouvrir</a>`;
  if (t === 'ceremony') return `<a class="btn sm" href="#/orga/ceremonie">Ouvrir</a>`;
  if (t === 'comp' && s.code === 'UAF') return (D.orga || []).some(x => x.id === orgaId('LP', season) && x.status === 'Terminée') ? `<a class="btn sm" href="#/orga/new/${n}">Créer</a>` : `<button class="btn sm" data-take="1">Reprendre l’UAF en cours</button>`;
  if (t === 'comp' && (s.code === 'LC' || s.code === 'LSC') && n <= cur) return `<a class="btn ${n === cur ? '' : 'ghost'} sm" href="#/orga/${s.code.toLowerCase()}">${n === cur ? 'Ouvrir' : 'Voir'}</a>`;
  if (t === 'comp' && (KO_COMPS[s.code] || POOL_COMPS[s.code] || TEAM_COMPS[s.code] || ['USF', 'SC', 'LP', 'CDC', 'CCC', 'ITC', 'UDP', 'FF'].includes(s.code))) return `<a class="btn sm" href="#/orga/new/${n}">Créer</a>`;
  if (t === 'comp') return `<span class="muted sm">Création bientôt dans le viewer</span> <button class="btn ghost sm" data-done="${n}">Marquer comme fait</button>`;
  return `<button class="btn sm" data-done="${n}">Marquer comme fait</button>`;
}

ROUTES.orga = ([id, tab, sub, sub2]) => {
  const list = D.orga || [], g = D.meta.google, can = !STATIC && g && g.configured;
  if (STATIC && ['new', 'fin', 'plan', 'annonce', 'psp'].includes(id)) { location.hash = '#/orga'; return; }
  if (STATIC && id && !['nmr', 'ceremonie', 'selections', 'lc', 'lsc', 'hist'].includes(id) && !list.some(o => o.id === id)) { location.hash = '#/orga'; return; }
  if (id === 'hist') return histPage(tab, sub, sub2);
  if (id === 'new') return newCompPage(+tab, can);
  if (id === 'nmr') return nmrPage(can);
  if (id === 'ceremonie') return ceremonyPage(can);
  if (id === 'fin') return endSeasonPage(can);
  if (id === 'plan') return planPage(can);
  if (id === 'annonce') return announcePage(can);
  if (id === 'psp') return pspPage(can);
  if (id === 'selections') return selectionsPage(can);
  if (id === 'lc' || id === 'lsc') return leagueCupHub(id.toUpperCase(), can);
  if (id && list.find(o => o.id === id)?.data?.format === 'lp') return lpPage(list.find(o => o.id === id), can, tab);
  if (id) return tab === 'favoris' ? favorisPage(list.find(o => o.id === id)) : orgaPage(list.find(o => o.id === id), can, tab === 'phase' ? sub : null);
  const steps = D.calendar.steps || [], cur = curStep(), uafSeason = D.meta.season, uafId = orgaId('UAF', uafSeason);
  const curS = steps.find(s => +s.n === cur);
  setView(`${head(STATIC ? 'En direct' : 'Organisation', STATIC ? `Saison ${esc(D.meta.season || '')} : les compétitions en cours et terminées, avec les poules, les tableaux et les cotes des favoris. Mis à jour à chaque publication (${esc(D.meta.published_at || '')}).` : `Saison ${esc(D.meta.season || '')} : le Calendrier décide de l’étape en cours. Chaque étape se crée, se joue et se clôture ici ; à la fin d’une étape, le Calendrier passe tout seul à la suivante.`)}
    ${can || STATIC ? '' : `<div class="card" style="border-left:5px solid var(--bad);margin-bottom:16px"><b>Liaison Google Sheets inactive.</b> <span class="muted">Lecture seule.</span></div>`}
    ${curS ? `<section class="hero"><div class="eyebrow">Étape ${cur} / ${steps.length} · ${esc(TYPE_LAB[stepType(curS)])}</div><h1>${esc(curS.event)}</h1>
      <div class="row"><span>${esc(curS.desc || '')}</span><span>${stepAction(curS, can)}</span></div></section>` : ''}
    <section class="card"><div class="chead"><h2>Calendrier de la saison</h2>${can ? `<span>${cur > 1 ? `<button class="btn ghost sm" id="stepBack">← Étape précédente</button>` : ''} ${cur < steps.length ? `<button class="btn ghost sm" id="stepNext">Étape suivante →</button>` : ''}</span>` : ''}</div>
      <div class="tl cal">${steps.map(s => { const n = +s.n, st = n < cur ? 'done' : n === cur ? 'next' : 'todo', t = stepType(s); return `<div class="tli ${st}"><span class="dot">${n}</span>
        <div><div class="ph2">${esc(s.phase || '')}${s.phase ? ' · ' : ''}${esc(TYPE_LAB[t])}${s.code && s.code !== '—' ? ' · ' + esc(s.code) : ''}</div><b>${esc(s.event)}</b>${s.winner && s.winner !== '—' ? ` <span class="tag gold"><i class="ico ico-tro"></i>${esc(s.winner)}</span>` : ''}<div class="desc">${esc(s.desc || '')}</div></div>
        <div class="act">${stepAction(s, can)}</div></div>`; }).join('')}</div></section>`, () => {
    const confirmStep = (b, n, msg) => {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b._t = b.textContent; b.textContent = 'Confirmer ?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = b._t; } }, 4000); return; }
      b.disabled = true; setStep(n, msg).catch(e => { toast('Échec : ' + e.message, true); b.disabled = false; });
    };
    $$('[data-done]').forEach(b => b.onclick = () => confirmStep(b, +b.dataset.done + 1, 'Étape terminée, le Calendrier passe à la suivante.'));
    const nx = $('#stepNext'); if (nx) nx.onclick = () => confirmStep(nx, cur + 1, `Étape en cours : ${cur + 1}.`);
    const bk = $('#stepBack'); if (bk) bk.onclick = () => confirmStep(bk, cur - 1, `Étape en cours : ${cur - 1}.`);
    $$('[data-take]').forEach(b => b.onclick = async () => {
      const fs = D.fights.filter(f => f.season === uafSeason && f.comp === 'Ultime Anime Fight');
      const groups = {};
      for (const f of fs) { const m = /^Poule ([A-H]) - Tour (\d+)$/.exec(f.phase || ''); if (m) { groups[m[1]] = groups[m[1]] || new Set(); groups[m[1]].add(f.a); groups[m[1]].add(f.b); } }
      const data = { format: 'uaf', season: uafSeason, comp: 'Ultime Anime Fight', tours: 4, arena: fs.find(f => f.arena)?.arena || '', groups: Object.fromEntries(Object.entries(groups).sort().map(([g, s]) => [g, [...s]])), pairings: {}, playoff: null, r16: null };
      const bad = Object.entries(data.groups).filter(([, m]) => m.length !== 8);
      if (bad.length) return toast(`Poule ${bad[0][0]} : ${bad[0][1].length} combattants trouvés au lieu de 8.`, true);
      b.disabled = true; b.textContent = 'Reprise…';
      try { await saveCfg({ id: uafId, season: uafSeason, comp: 'Ultime Anime Fight', data }, 'UAF reprise : 4 poules de 8 retrouvées.'); location.hash = `#/orga/${enc(uafId)}`; }
      catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Reprendre l’UAF en cours'; }
    });
  });
};


function newCompPage(n, can) {
  const s = (D.calendar.steps || []).find(x => +x.n === n), season = D.meta.season;
  if (s && s.code === 'USF') return newUsfPage(s, n, can);
  if (s && POOL_COMPS[s.code]) return newPoolsPage(s, n, can);
  if (s && s.code === 'SC') return newScPage(s, n, can);
  if (s && s.code === 'LP') return newLpPage(s, n, can);
  if (s && s.code === 'UAF') return newUafPage(s, n, can);
  if (s && CROSS[s.code]) return newCrossPage(s, n, can);
  if (s && s.code === 'ITC') return newItcPage(s, n, can);
  if (s && s.code === 'UDP') return newUdpPage(s, n, can);
  if (s && s.code === 'FF') return newFfPage(s, n, can);
  if (s && TEAM_COMPS[s.code]) return newTeamPage(s, n, can);
  if (!s || !KO_COMPS[s.code]) return setView(head('Création impossible', '<a href="#/orga">Retour au calendrier</a>'));
  const size = KO_COMPS[s.code], sug = suggestParticipants(s.code, season), arena = suggestArena();
  const parts = [...sug.list, ...Array(Math.max(0, size - sug.list.length)).fill('')].slice(0, size);
  const arenas = (D.arenas || []).map(a => a.Nom);
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · ${esc(s.code)} · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>${esc(s.desc || '')}</span></div></section>
    <div class="grid g-12 ast">
      <section class="card saisie"><div class="chead"><h2>Participants (${size})</h2></div>
        <p class="${sug.warn ? 'neg' : 'muted'} sm" style="margin-bottom:10px">${esc(sug.why || 'Choisis les participants.')}</p>
        <div class="fgrid" id="parts">${parts.map((p, i) => `<label class="w2">Participant ${i + 1}<input list="lF" value="${esc(p)}"></label>`).join('')}</div>
        <datalist id="lF">${D.F.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <p class="muted sm mt">Arène proposée : la moins utilisée. Tableau de ${size} tiré au sort, tous les matchs en BO3 (écart de 2 manches, ou 1 si une manche dépasse 60 min) : ${koNames(size).join(', ').toLowerCase()}.</p>
        <button class="btn big mt" id="nCreate" ${can ? '' : 'disabled'}>Créer la compétition</button></section>
    </div>`, () => {
    $('#nCreate').onclick = async () => {
      const list = $$('#parts input').map(i => i.value.trim());
      const bad = list.filter(x => !D.fBy.has(x));
      if (bad.length) return toast(`Participant inconnu ou vide : ${bad[0] || '(vide)'}.`, true);
      if (new Set(list).size !== list.length) return toast('Un participant apparaît deux fois.', true);
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId(s.code, season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'ko', season, comp: s.event, code: s.code, step: n, arena: $('#nArena').value, participants: list, koNames: koNames(size), r16: null } }, `${s.event} créée.`);
        location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}


// USF : les 160 premiers du rang réel, 8 battle royales de 20 (chapeaux de 8 par tranche de classement + tirage)
let USF_DRAW = null;
function newUsfPage(s, n, can) {
  const season = D.meta.season, arena = suggestArena(), arenas = (D.arenas || []).map(a => a.Nom);
  const ranked = [...D.F].filter(f => typeof f.rank === 'number').sort((a, b) => a.rank - b.rank || (b.ratio || 0) - (a.ratio || 0)).slice(0, 160).map(f => f.name);
  const nBR = 8;
  if (!USF_DRAW || USF_DRAW.season !== season) USF_DRAW = { season, groups: potsDraw(ranked, nBR) };
  const rk = nm => D.fBy.get(nm)?.rank;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · USF · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>${ranked.length} combattants (les 160 premiers du rang réel), ${nBR} battle royales de ${Math.ceil(ranked.length / nBR)} : un combattant de chaque chapeau (tranches de ${nBR} places) par battle royale, tiré au sort.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Composition des battle royales</h2><button class="btn ghost sm" id="uRedraw">Refaire le tirage</button></div>
        <div class="grid g2">${USF_DRAW.groups.map((g, i) => `<div class="brc"><h3>Battle royale ${i + 1}</h3><ol>${g.map(nm => `<li>${fl(nm)} <span class="muted sm">#${rk(nm)}</span></li>`).join('')}</ol></div>`).join('')}</div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <p class="muted sm mt">Chaque élimination (« X élimine Y ») est écrite comme un combat dans l’Historique et compte au barème. Les ${nBR} vainqueurs jouent ensuite un tableau tiré au sort, en BO3.</p>
        <button class="btn big mt" id="nCreate" ${can ? '' : 'disabled'}>Créer l’Ultimate Survival Fight</button></section>
    </div>`, () => {
    $('#uRedraw').onclick = () => { USF_DRAW = null; route(); };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('USF', season), brs = Object.fromEntries(USF_DRAW.groups.map((g, i) => [String(i + 1), g]));
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'usf', season, comp: s.event, code: 'USF', step: n, arena: $('#nArena').value, participants: ranked, brs, koNames: koNames(nBR), r16: null } }, 'Ultimate Survival Fight créée.');
        USF_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer l’Ultimate Survival Fight'; }
    };
  });
}


/* ───────── New Main Ranking ───────── */
const CUPS = [['RC', 'Royal Cup', 1, 8], ['PC', 'Presidential Cup', 9, 24], ['FC', 'Federal Cup', 25, 56], ['AC', 'Admiral Cup', 57, 120]];
function nextSeasonLabel() {
  const s = (D.calendar.steps || []).map(x => /(\d{4}\.\d)/.exec(x.event || '')).find(m => m && m[1] > D.meta.season);
  if (s) return s[1];
  const [y] = String(D.meta.season).split('.'); return `${+y + 1}.1`;
}
// classement réel actuel avec ton ordre de départage : ratio, trophées, récompenses, confrontations directes, place en ligue, tirage
function nmrRanking() {
  const leaguePos = {};
  for (const d of D.divisions || []) (d.rows || []).forEach((r, i) => { leaguePos[r.name] = (d.div || 1) * 100 + i; });
  const list = D.F.filter(f => typeof f.rank === 'number' && typeof f.ratio === 'number');
  const byRatio = {};
  for (const f of list) (byRatio[f.ratio] = byRatio[f.ratio] || []).push(f);
  const tie = {};
  for (const grp of Object.values(byRatio)) {
    if (grp.length < 2) continue;
    const names = new Set(grp.map(f => f.name));
    for (const f of grp) {
      const h = (D.fightsBy.get(f.name) || []).filter(x => !x.team && names.has(x.a === f.name ? x.b : x.a));
      tie[f.name] = { h2h: h.filter(x => x.winner === f.name).length, lp: leaguePos[f.name] ?? 9999, rnd: Math.random(), size: grp.length };
    }
  }
  const T = n => tie[n] || {};
  const sorted = list.sort((a, b) => b.ratio - a.ratio || (b.titles_total || 0) - (a.titles_total || 0) || (b.awards_total || 0) - (a.awards_total || 0)
    || (T(b.name).h2h || 0) - (T(a.name).h2h || 0) || (T(a.name).lp ?? 0) - (T(b.name).lp ?? 0) || (T(a.name).rnd || 0) - (T(b.name).rnd || 0));
  // raison du départage avec le voisin de même ratio
  return sorted.map((f, i) => {
    const nb = sorted[i - 1]?.ratio === f.ratio ? sorted[i - 1] : sorted[i + 1]?.ratio === f.ratio ? sorted[i + 1] : null;
    let why = '';
    if (nb) why = (f.titles_total || 0) !== (nb.titles_total || 0) ? 'trophées' : (f.awards_total || 0) !== (nb.awards_total || 0) ? 'récompenses' : T(f.name).h2h !== T(nb.name).h2h ? 'confrontations' : T(f.name).lp !== T(nb.name).lp ? 'place en ligue' : 'tirage';
    return { name: f.name, pos: i + 1, ratio: f.ratio, combats: f.ranked_fights || 0, why };
  });
}
function top8Visual(newOrder, season) {
  const oldOf = n => (D.fBy.get(n)?.rank_history || []).find(r => r.season === season)?.rank;
  const old8 = D.F.map(f => ({ name: f.name, r: oldOf(f.name) })).filter(x => typeof x.r === 'number' && x.r <= 8).sort((a, b) => a.r - b.r);
  const new8 = newOrder.slice(0, 8), newPos = Object.fromEntries(newOrder.map(x => [x.name, x.pos]));
  const row = (pos, name, sub, cls) => `<div class="t8r ${cls}"><span class="t8n">${pos}</span>${av(name, 30)}<div class="grow"><b>${fl(name)}</b><div class="sub">${sub}</div></div></div>`;
  const inOld = new Set(old8.map(x => x.name));
  const left = old8.map(x => row(x.r, x.name, newPos[x.name] ? (newPos[x.name] <= 8 ? `reste dans le top 8 (${newPos[x.name]}e)` : `<span class="neg">sort : ${x.r}e → ${newPos[x.name]}e</span>`) : 'non classé', newPos[x.name] > 8 ? 'out' : ''));
  const right = new8.map(x => { const o = oldOf(x.name); const d = typeof o === 'number' ? o - x.pos : null;
    return row(x.pos, x.name, !inOld.has(x.name) ? `<span class="pos">entre : ${typeof o === 'number' ? o + 'e' : 'nouveau'} → ${x.pos}e</span>` : d > 0 ? `<span class="pos">▲ ${d} (${o}e)</span>` : d < 0 ? `<span class="neg">▼ ${-d} (${o}e)</span>` : `= (${o}e)`, !inOld.has(x.name) ? 'in' : ''); });
  return `<section class="card mt"><div class="chead"><h2>Le nouveau top 8</h2><span class="muted sm">rangs de départ ${esc(season)} → New Main Ranking</span></div>
    <div class="t8"><div><h3>Top 8 de la saison passée</h3>${left.join('')}</div><div class="t8mid">→</div><div><h3>Nouveau top 8</h3>${right.join('')}</div></div></section>`;
}
function nmrPage(can) {
  const season = D.meta.season, done = (D.orga || []).find(o => o.id === orgaId('NMR', season));
  const step = (D.calendar.steps || []).find(s => stepType(s) === 'nmr');
  const order = done ? done.data.ranking : nmrRanking();
  const first = done ? done.data.first : order.find(x => x.combats >= 25)?.name;
  const cups = Object.fromEntries(CUPS.map(([c, , a, b]) => [c, order.slice(a - 1, b).map(x => x.name)]));
  const cutAt = Object.fromEntries(CUPS.map(([c, nm, a]) => [a, nm]));
  const ties = order.filter(x => x.why).length;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › New Main Ranking</div>
    <section class="hero"><div class="eyebrow">Étape ${step ? step.n : '?'} · Classement · ${esc(season)}</div><h1>New Main Ranking</h1>
      <div class="row"><span>${done ? `Figé le ${esc(done.updated || '')} : Classement par saison ${esc(season)} et Rangs de départ ${esc(done.data.label)} remplis.` : `Classement réel du moment, figé tel quel. ${ties} combattants à égalité de ratio, départagés par trophées, récompenses, confrontations directes, place en ligue puis tirage.`}</span></div></section>
    ${top8Visual(order, season)}
    <div class="grid g-12 ast mt">
      <section class="card"><div class="chead"><h2>Classement figé</h2><span class="muted sm">${order.length} combattants</span></div>
        <div class="twrap" style="max-height:640px"><table class="t"><thead><tr><th class="n">#</th><th>Combattant</th><th class="n">Ratio</th><th class="n">Combats</th><th>Départage</th></tr></thead><tbody>
        ${order.map(x => `${cutAt[x.pos] ? `<tr class="cut"><td colspan="5">${esc(cutAt[x.pos])}</td></tr>` : ''}<tr><td class="n">${x.pos}</td><td><div class="who">${av(x.name, 22)}${fl(x.name)}${x.name === first ? ' <span class="tag gold">1er du Classement</span>' : ''}</div></td><td class="n">${N(x.ratio)}</td><td class="n">${x.combats}${x.combats < 25 ? ' <span class="muted sm">NC</span>' : ''}</td><td class="muted sm">${esc(x.why || '')}</td></tr>`).join('')}
        </tbody></table></div></section>
      <div>
        <section class="card"><div class="chead"><h2>Ce qui sera écrit</h2></div>
          <div class="list">
            <div class="li"><span class="tag gold">1st</span><div class="grow">1er du Classement : ${first ? fl(first) : '—'}<div class="sub">le mieux classé à 25 combats ou plus → Récompenses</div></div></div>
            ${CUPS.map(([c, nm, a, b]) => `<div class="li"><span class="tag">${c}</span><div class="grow">${nm} : places ${a} à ${b}<div class="sub">${cups[c].length} qualifiés${cups[c][0] ? ` · de ${esc(cups[c][0])} à ${esc(cups[c][cups[c].length - 1])}` : ''}</div></div></div>`).join('')}
          </div>
          ${done ? '' : `<div class="fgrid mt"><label class="w2">Classement par saison<input id="mCur" value="${esc(season)}"></label><label class="w2">Rangs de départ (saison suivante)<input id="mNext" value="${esc(nextSeasonLabel())}"></label></div>
          <p class="muted sm mt">Rangs de départ ${esc(nextSeasonLabel())} = barème de toute la saison suivante. Les qualifiés des 4 coupes sont mémorisés pour les créer ensuite.</p>
          <button class="btn big mt" id="mFreeze" ${can ? '' : 'disabled'}>Figer le classement</button>`}</section>
      </div>
    </div>`, () => {
    const b = $('#mFreeze'); if (!b) return;
    b.onclick = async () => {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer ? (écrit dans 3 onglets)'; return; }
      b.disabled = true; b.textContent = 'Écriture…';
      const label = $('#mNext').value.trim(), cur = $('#mCur').value.trim();
      const top8old = D.F.map(f => ({ name: f.name, r: (f.rank_history || []).find(r => r.season === season)?.rank })).filter(x => typeof x.r === 'number' && x.r <= 8);
      try {
        await api('/api/nmr', { id: orgaId('NMR', season), season, current: cur, label, first,
          ranks: Object.fromEntries(order.map(x => [x.name, x.pos])),
          data: { ranking: order, cups, first, label, current: cur, top8old },
          advance_to: step && +step.n === curStep() ? curStep() + 1 : null });
        await load('/api/data'); toast('Classement figé. Le Calendrier passe à la Royal Cup.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Figer le classement'; }
    };
  });
}


// PC / FC / AC : qualifiés du New Main Ranking, poules par chapeaux + tirage
let POOL_DRAW = null;
function newPoolsPage(s, n, can) {
  const season = D.meta.season, P = POOL_COMPS[s.code], arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const [, , from, to] = CUPS.find(c => c[0] === s.code);
  const nmr = (D.orga || []).find(o => o.id === orgaId('NMR', season));
  const list = nmr?.data?.cups?.[s.code] || [...D.F].filter(f => typeof f.rank === 'number').sort((a, b) => a.rank - b.rank || (b.ratio || 0) - (a.ratio || 0)).slice(from - 1, to).map(f => f.name);
  if (!POOL_DRAW || POOL_DRAW.key !== s.code + season) POOL_DRAW = { key: s.code + season, groups: potsDraw(list, P.groups) };
  const letters = 'ABCDEFGH'.slice(0, P.groups).split('');
  const pos = Object.fromEntries((nmr?.data?.ranking || []).map(x => [x.name, x.pos]));
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · ${esc(s.code)} · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>Places ${from} à ${to} : ${list.length} combattants, ${P.groups} poules de ${P.size} ${P.type === 'rr' ? 'où chacun rencontre les autres (' + (P.size - 1) + ' tours)' : `en système suisse (${P.tours} tours)`}, ${P.qual === 1 ? 'le 1er' : `les ${P.qual} premiers`} en quarts (BO3).</span></div></section>
    ${nmr ? '' : '<div class="card" style="border-left:5px solid var(--bad);margin-bottom:16px">New Main Ranking pas encore figé : participants pris dans le rang réel actuel.</div>'}
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Composition des poules</h2><button class="btn ghost sm" id="pRedraw">Refaire le tirage</button></div>
        <p class="muted sm" style="margin-bottom:10px">Chapeaux par tranche de ${P.groups} places du classement, un combattant de chaque chapeau par poule, tiré au sort.</p>
        <div class="grid ${P.groups > 4 ? 'g4' : 'g2'}">${POOL_DRAW.groups.map((g, i) => `<div class="brc"><h3>Poule ${letters[i]}</h3><ol style="columns:1">${g.map(nm => `<li>${fl(nm)}${pos[nm] ? ` <span class="muted sm">#${pos[nm]}</span>` : ''}</li>`).join('')}</ol></div>`).join('')}</div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <p class="muted sm mt">Poules : un combat, la durée sert au départage (diff = 60 − minutes). ${P.type === 'rr' ? 'Toutes les affiches sont fixées dès la création.' : 'Tour 1 : moitié haute contre moitié basse de chaque poule, puis appariements suisses tour par tour.'} Tableau final tiré au sort, sans deux qualifiés de la même poule au premier tour.</p>
        <button class="btn big mt" id="nCreate" ${can ? '' : 'disabled'}>Créer la compétition</button></section>
    </div>`, () => {
    $('#pRedraw').onclick = () => { POOL_DRAW = null; route(); };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const groups = Object.fromEntries(POOL_DRAW.groups.map((g, i) => [letters[i], g]));
      const tours = P.type === 'rr' ? P.size - 1 : P.tours, pairings = {};
      if (P.type === 'rr') for (const [L, g] of Object.entries(groups)) roundRobin(g).forEach((pr, t) => { pairings[groupPhase(L, t + 1)] = pr; });
      const id = orgaId(s.code, season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'pools', poolType: P.type, season, comp: s.event, code: s.code, step: n, arena: $('#nArena').value, groups, tours, qual: P.qual, pairings, koNames: koNames(8), r16: null } }, `${s.event} créée.`);
        POOL_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}

function matchRow(m, kind, can) {
  const f = m.fight, A = esc(m.a || '?'), B = esc(m.b || '?');
  const res = !f ? '' : f.draw ? `<span class="tag draw">Nul${f.score ? ' · ' + esc(f.score) : ''}</span>` : `<span class="tag good">${esc(isTeam(f.winner) ? (f.winner === m.a ? 'Équipe de gauche' : 'Équipe de droite') : f.winner)}${f.score ? ' · ' + esc(f.score) : ''}</span>`;
  const p = m.a && m.b ? (D.fBy.get(m.a) && D.fBy.get(m.b) ? proba(D.fBy.get(m.a), D.fBy.get(m.b)).p : teamProba(m.a, m.b)) : null;
  const form = !f && can && m.a && m.b ? (kind === 'pool'
    ? `<div class="mres" data-kind="pool"><div class="seg sm"><button data-v="A">${esc(m.a.split(' ')[0])}</button><button data-v="N">Nul</button><button data-v="B">${esc(m.b.split(' ')[0])}</button></div><input type="number" min="1" max="200" placeholder="min" class="mmin"><button class="btn sm go">OK</button></div>`
    : kind === 'team' ? `<div class="mres" data-kind="team"><input type="number" min="0" max="20" class="ma" placeholder="A"> – <input type="number" min="0" max="20" class="mb" placeholder="B"><span class="muted sm">adversaires éliminés</span><button class="btn sm go">OK</button></div>`
    : `<div class="mres" data-kind="bo"><input type="number" min="0" max="20" class="ma" placeholder="${esc(m.a.split(' ')[0])}"> – <input type="number" min="0" max="20" class="mb" placeholder="${esc(m.b.split(' ')[0])}"><span class="muted sm">manches</span><button class="btn sm go">OK</button></div>${mancheEditor(m.a.split(' ')[0], m.b.split(' ')[0])}`) : '';
  return `<div class="match ${f ? 'played' : ''}" data-phase="${esc(m.phase)}" data-a="${esc(m.a || '')}" data-b="${esc(m.b || '')}">
    ${m.lab ? `<div class="mlab">${esc(m.lab)}</div>` : ''}
    <div class="mline ${isTeam(m.a) || isTeam(m.b) ? 'team' : ''}"><span class="${f && !f.draw && f.winner === m.a ? 'won' : ''}">${m.a ? tName(m.a) : `<span class="muted">${m.bye ? 'exempt' : 'à déterminer'}</span>`}</span>
      <span class="mp" ${m.a && m.b ? 'title="Ouvrir la fiche face-à-face"' : ''}>${p != null ? `${Math.round(100 * p)}–${Math.round(100 * (1 - p))}` : 'vs'}</span>
      <span class="${f && !f.draw && f.winner === m.b ? 'won' : ''}" style="text-align:right">${m.b ? tName(m.b) : `<span class="muted">${m.bye ? 'exempt' : 'à déterminer'}</span>`}</span></div>
    ${!f && isTeam(m.a) && members(m.a).length > 2 && m.b && m.a ? (() => { const F = teamForecast(m.a, m.b); return F?.best ? `<div class="muted sm" style="margin-top:4px">Score le plus probable : ${esc(F.best)} (${Math.round(100 * F.dist[F.best])} %)</div>` : ''; })() : ''}
    ${res ? `<div class="mout">${res}</div>${manchesLine(f)}` : form}</div>`;
}

/* ───────── tours déjà joués + compétitions passées (lecture seule) ───────── */
function pastRounds(rounds, kind = 'pool') {
  if (!rounds.length) return '';
  return `<details class="past"><summary>${rounds.length === 1 ? '1 tour joué' : rounds.length + ' tours joués'} · voir les combats</summary>${rounds.slice().reverse().map(r => `<div class="pastr"><h3>${esc(r.t)}</h3><div class="matches">${r.ms.map(m => matchRow(m, kind, false)).join('')}</div></div>`).join('')}</details>`;
}
function pastToursHtml(st) {
  if (!st.G.length) return '';
  const cur = st.matches.length ? st.curTour : null;
  const done = st.tours.filter(t => t.started && t !== cur);
  if (!done.length) return '';
  return `<section class="card mt"><div class="chead"><h2>Tours de poule joués</h2></div>${done.slice().reverse().map(t => `<details class="past" ${t === done[done.length - 1] ? 'open' : ''}><summary>Tour ${t.t}</summary>
    <div class="grid g2">${st.G.map(g => `<div><h3 class="sm muted">Poule ${esc(g)}</h3><div class="matches">${t.groups[g].map(m => matchRow(m, 'pool', false)).join('')}</div></div>`).join('')}</div></details>`).join('')}</section>`;
}
const histName = s => (s.code === 'LP' ? 'League Phase' : s.event);
function histFights(name, season = D.meta.season) {
  return D.fights.filter(f => f.season === season && (name === 'League Phase' ? /League Div \d+$/.test(f.comp || '') : f.comp === name)).slice().reverse();
}
const histHas = s => s.code && s.code !== '—' && histFights(histName(s)).length > 0;
function histPage(name, sel, sub) {
  name = name || ''; const season = D.meta.season, all = histFights(name, season);
  const back = `<div class="crumbs"><a href="#/orga">Organisation</a> › ${name === 'League Phase' && sel ? `<a href="#/orga/hist/League%20Phase">League Phase</a> › ${esc(sel)}` : esc(name)} ${esc(season)}</div>`;
  if (!all.length) return setView(back + head(esc(name), 'Aucun combat enregistré pour cette compétition cette saison.'));
  const pal = D.palmares.find(p => String(p.Saison) === season && p['Compétition'] === name);
  const m = f => ({ phase: f.phase, a: f.a, b: f.b, fight: f });
  const ligTable = (comp, fs) => { const names = uniq(fs.filter(f => /^J\d+$/.test(f.phase || '')).flatMap(f => [f.a, f.b])); return lpStandings({ names, comp }, fs); };
  const ligHtml = rows => `<table class="t pool"><thead><tr><th>#</th><th>Combattant</th><th class="n">J</th><th class="n">Pts</th><th class="n">Diff</th><th class="n">V-N-D</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td><div class="who">${av(r.name, 22)}${fl(r.name)}</div></td><td class="n">${r.j}</td><td class="n"><b>${r.pts}</b></td><td class="n">${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="n">${wdl(r.w, r.d, r.l)}</td></tr>`).join('')}</tbody></table>`;
  const hero = (title, sub2, steps = '') => `<section class="hero"><div class="eyebrow">${esc(name)} · ${esc(season)}</div><h1>${esc(title)}</h1>${steps}<div class="row"><span>${sub2}</span></div></section>`;

  /* ── League Phase : une carte par ligue, puis la ligue choisie ── */
  if (name === 'League Phase') {
    const leagueOf = c => c.replace(/ Div \d+$/, '');
    const leagues = uniq(all.map(f => leagueOf(f.comp)));
    if (!sel || !leagues.includes(sel)) {
      const cards = leagues.map(L => {
        const divs = uniq(all.filter(f => leagueOf(f.comp) === L).map(f => f.comp)).sort();
        const u = D.fBy.get(all.find(f => leagueOf(f.comp) === L)?.a)?.universe;
        const n = all.filter(f => leagueOf(f.comp) === L).length;
        return `<a class="card lgcard" href="#/orga/hist/League%20Phase/${enc(L)}" style="--c:${uc(u)}"><div class="chead"><h2>${esc(L)}</h2><span class="muted sm">${divs.length} division${divs.length > 1 ? 's' : ''} · ${n} combats</span></div>
          ${divs.map(c => { const fs = all.filter(f => f.comp === c), t = ligTable(c, fs), J = uniq(fs.map(f => f.phase)).filter(p => /^J\d+$/.test(p || '')).length; return `<div class="lgdiv"><span class="muted sm">${esc(c.replace(L, '').trim() || 'Div 1')} · J${J}</span><span>${t[0] ? `${av(t[0].name, 22)} <b>${esc(t[0].name)}</b> <span class="muted sm">${t[0].pts} pts</span>` : ''}</span></div>`; }).join('')}
          <div class="lggo">Voir la ligue →</div></a>`;
      }).join('');
      return setView(`${back}${hero('Les ligues', `${all.length} combats · ${leagues.length} ligues · clique sur une ligue pour ses classements et ses journées`)}<div class="grid g3 lggrid">${cards}</div>`);
    }
    const fsL = all.filter(f => leagueOf(f.comp) === sel), divs = uniq(fsL.map(f => f.comp)).sort();
    const Js = uniq(fsL.map(f => f.phase)).filter(p => /^J\d+$/.test(p || '')).sort((a, b) => +a.slice(1) - +b.slice(1));
    const cur = Js.includes(sub) ? sub : Js[Js.length - 1], N = +String(cur).slice(1);
    const P = Js.map(j => ({ key: j, label: j, ms: [1], state: 'on' }));
    const blocks = divs.map(c => {
      const fs = fsL.filter(f => f.comp === c), upTo = fs.filter(f => !/^J\d+$/.test(f.phase || '') || +f.phase.slice(1) <= N);
      return `<section class="card mt"><div class="chead"><h2>${esc(c)}</h2><span class="muted sm">classement après ${esc(cur)}</span></div>
        <div class="grid g-12 ast"><div>${ligHtml(ligTable(c, upTo))}</div><div><h3 class="sm muted" style="margin-bottom:6px">Combats · ${esc(cur)}</h3><div class="matches">${fs.filter(f => f.phase === cur).map(f => matchRow(m(f), 'pool', false)).join('') || '<p class="muted">Pas de combat.</p>'}</div></div></div></section>`;
    }).join('');
    return setView(`${back}${hero(sel, `${divs.length} division${divs.length > 1 ? 's' : ''} · journée affichée : ${esc(cur)}`, phaseSteps(P, cur, k => `#/orga/hist/League%20Phase/${enc(sel)}/${k}`))}${blocks}`);
  }

  /* ── autres compétitions : une étape par phase, dans l'ordre où elles ont été jouées ── */
  const fs = all;
  const keyOf = f => { const p = f.phase || ''; if (/^Poule \S+ - Tour \d+$/.test(p)) return 'Tour ' + tourOf(p); return p || 'Sans phase'; };
  const keys = uniq(fs.map(keyOf));
  const order = k => { const i = KO_ALL.indexOf(k); return i >= 0 ? 100 + i : k === 'Play-In' ? 0 : /^Tour \d+$/.test(k) ? 10 + +k.slice(5) : /Play-?off/i.test(k) ? 50 : 20 + keys.indexOf(k); };
  keys.sort((a, b) => order(a) - order(b));
  const P = keys.map(k => ({ key: k, label: KO_ALL.includes(k) ? k.replace(' de finale', '') : k, ms: [1], state: 'on' }));
  const cur = keys.includes(sel) ? sel : keys[keys.length - 1];
  const KOp = KO_ALL.filter(k => keys.includes(k));
  const G = uniq(fs.map(f => /^Poule (\S+) - Tour \d+$/.exec(f.phase || '')?.[1]).filter(Boolean)).sort();
  let main = '', side = '';
  if (KOp.includes(cur)) {
    const from = KOp.slice(KOp.indexOf(cur));
    main = `<section class="card"><div class="chead"><h2>Tableau à partir des ${esc(cur.replace(' de finale', '').toLowerCase())}</h2></div>${bracketHtml(from, from.map(k => fs.filter(f => f.phase === k).map(m)))}</section>`;
  } else {
    main = `<section class="card"><div class="chead"><h2>Combats · ${esc(cur)}</h2><span class="muted sm">${fs.filter(f => keyOf(f) === cur).length} combats</span></div><div class="grid g2">${
      (/^Tour \d+$/.test(cur) && G.length ? G.map(g => `<div><h3 class="sm muted">Poule ${esc(g)}</h3><div class="matches">${fs.filter(f => f.phase === `Poule ${g} - ${cur}`).map(f => matchRow(m(f), 'pool', false)).join('')}</div></div>`).join('')
        : `<div class="matches" style="grid-column:1/-1">${fs.filter(f => keyOf(f) === cur).map(f => matchRow(m(f), /^J\d|^Poules? /.test(cur) ? 'pool' : 'bo', false)).join('')}</div>`)}</div></section>`;
  }
  // état des poules / de la ligue à cette phase
  if (G.length) {
    const tmax = /^Tour \d+$/.test(cur) ? +cur.slice(5) : order(cur) < 10 ? 0 : Infinity;
    if (tmax) {
      const cfg = { groups: Object.fromEntries(G.map(g => [g, uniq(fs.filter(f => (f.phase || '').startsWith(`Poule ${g} - `)).flatMap(f => [f.a, f.b]))])) };
      const fsAt = fs.filter(f => !/^Poule .+ - Tour \d+$/.test(f.phase || '') || tourOf(f.phase) <= tmax);
      side = `<div class="sect"><h2>Poules${tmax !== Infinity ? ` · après le tour ${tmax}` : ''}</h2></div><div class="grid g4 pools">${G.map(g => `<section class="card"><div class="chead"><h2>Poule ${esc(g)}</h2></div>${poolTable(standings(cfg, g, fsAt))}</section>`).join('')}</div>`;
    }
  }
  const Js = keys.filter(k => /^J\d+$/.test(k));
  if (Js.length && /^J\d+$/.test(cur)) side += `<section class="card mt"><div class="chead"><h2>Classement après ${esc(cur)}</h2></div>${ligHtml(ligTable(name, fs.filter(f => !/^J\d+$/.test(f.phase || '') || +f.phase.slice(1) <= +cur.slice(1))))}</section>`;
  setView(`${back}${hero(pal?.winner ? 'Terminée' : 'Résultats', `${all.length} combats · jouée avant le suivi dans le viewer : résultats tirés de l’Historique`, phaseSteps(P, cur, k => `#/orga/hist/${enc(name)}/${enc(k)}`))}
    ${pal?.winner ? `<section class="banner" style="--c:var(--accent)"><div class="lead">${D.fBy.has(pal.winner) ? av(pal.winner, 70) : ''}<div><div class="eyebrow" style="font:700 13px var(--cond);letter-spacing:.2em;color:var(--accent)">VAINQUEUR</div><h1>${esc(pal.winner)}</h1>${pal.Finaliste ? `<div class="muted">Finaliste : ${D.fBy.has(pal.Finaliste) ? fl(pal.Finaliste) : esc(pal.Finaliste)}</div>` : ''}</div></div></section>` : ''}
    ${main}${side}`);
}
// phases d'une compétition suivie : Play-In, tours de poule, play-off, tours du tableau
function orgaPhases(cfg, st) {
  const P = [];
  const pi = st.playin ? st.pi : st.fs.filter(f => f.phase === 'Play-In').map(f => ({ phase: 'Play-In', a: f.a, b: f.b, fight: f }));
  if (pi.length) P.push({ key: 'pi', label: 'Play-In', kind: 'pi', ms: pi, state: pi.every(m => m.fight) ? 'on' : 'nx' });
  for (const t of st.tours) P.push({ key: 't' + t.t, label: `Tour ${t.t}`, kind: 'tour', t: t.t, ms: st.G.flatMap(g => t.groups[g].map(m => ({ ...m, lab: `Poule ${g}` }))), state: t.done ? 'on' : t.started ? 'nx' : '' });
  if (st.G.length && !st.pools) P.push({ key: 'po', label: PO, kind: 'po', ms: st.playoff, state: st.poDone ? 'on' : st.playoff.length ? 'nx' : '' });
  st.KO.forEach((k, r) => { const ms = st.rounds[r] || []; P.push({ key: 'k' + r, label: k.replace(' de finale', ''), kind: 'ko', r, ms: ms.filter(m => m.a || m.b), state: ms.length && ms.every(m => m.fight || m.bye) ? 'on' : ms.some(m => m.a && m.b) ? 'nx' : '' }); });
  return P;
}
const phaseCur = P => (P.find(p => p.state === 'nx') || [...P].reverse().find(p => p.state === 'on') || P[0] || {}).key;
const phaseSteps = (P, sel, href) => `<div class="steps">${P.map(p => (p.ms.length ? `<a href="${href(p.key)}" class="${p.state} ${p.key === sel ? 'sel' : ''}">${esc(p.label)}</a>` : `<span class="${p.state}">${esc(p.label)}</span>`)).join('')}</div>`;
const bracketHtml = (names, rounds) => `<div class="bracket bh" style="grid-template-columns:repeat(${names.length},minmax(0,1fr))">${names.map(k => `<h3>${esc(k)}</h3>`).join('')}</div><div class="bracket" style="grid-template-columns:repeat(${names.length},minmax(0,1fr))">${rounds.map(ms => `<div class="bcol">${ms.map(m => matchRow(m, 'bo', false)).join('')}</div>`).join('')}</div>`;
const poolTable = (rows, pos) => `<table class="t pool"><thead><tr><th>#</th><th>Combattant</th><th class="n">Pts</th><th class="n">Diff</th><th class="n">V-N-D</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${pos ? pos(i) : ''}"><td>${i + 1}</td><td><div class="who">${av(r.name, 22)}${fl(r.name)}</div></td><td class="n"><b>${r.pts}</b></td><td class="n">${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="n">${wdl(r.w, r.d, r.l)}</td></tr>`).join('')}</tbody></table>`;
const tourOf = ph => +(/ - Tour (\d+)$/.exec(ph || '')?.[1] || 0);

function orgaPage(o, can, sel) {
  if (!o) return setView(head('Compétition introuvable', '<a href="#/orga">Retour</a>'));
  const cfg = o.data, st = compState(cfg);
  const P = orgaPhases(cfg, st), cur = phaseCur(P);
  if (!sel || !P.some(p => p.key === sel && p.ms.length)) sel = cur;
  const ph = P.find(p => p.key === sel), past = sel !== cur;
  const sim = st.champion || (st.playin && !st.G.length) ? [] : simulate(cfg, st);
  const top = stillIn(cfg, st, sim).slice(0, 10), nxt = nextStage(cfg, st);
  const pos = i => (st.pools ? (i < st.q ? 'q' : 'out') : i < 2 ? 'q' : i < 6 ? 'po' : 'out');
  const tmax = past && ph?.kind === 'tour' ? ph.t : past && ph?.kind === 'pi' ? 0 : Infinity;
  const fsAt = tmax === Infinity ? st.fs : st.fs.filter(f => !/^Poule .+ - Tour \d+$/.test(f.phase || '') || tourOf(f.phase) <= tmax);
  const tablesHtml = tmax === 0 ? '' : st.G.map(g => `<section class="card"><div class="chead"><h2>Poule ${g}</h2>${tmax !== Infinity ? `<span class="muted sm">après le tour ${tmax}</span>` : ''}</div>
    ${poolTable(tmax === Infinity ? st.tables[g] : standings(cfg, g, fsAt), pos)}</section>`).join('');
  // actions possibles
  let action = '';
  const curDone = !st.curTour || st.curTour.done;
  const koList = st.usf ? st.brs.map(b => b.winner) : st.pools ? (st.poolsDone ? poolQualifiers(st, st.tables) : []) : cfg.participants || [];
  if (st.usf && !st.brDone) action = '';
  else if (st.playin && !st.G.length) { if (st.piDone) action = `<button class="btn" id="drawGroups">Tirer les poules</button>`; }
  else if (st.ko) { if (!cfg.r16) action = `<button class="btn" id="drawKO">Tirer au sort le tableau</button>`; }
  else if (st.pools && st.poolsDone) { if (!cfg.r16) action = `<button class="btn" id="drawKO">Tirer au sort le tableau</button>`; }
  else if (!st.poolsDone && curDone && st.nextTour) action = `<button class="btn" id="genTour">Tirer le tour ${st.nextTour} des poules</button>`;
  else if (st.poolsDone && !st.playoff.length) action = `<button class="btn" id="genPO">Créer les play-off (croisés)</button>`;
  else if (st.poDone && !cfg.r16) action = `<button class="btn" id="drawR16">Tirer au sort les 8es de finale</button>`;
  const r16Started = st.rounds[0]?.some(m => m.fight);
  const editable = st.curTour && !st.curTour.done && !st.G.some(g => st.curTour.groups[g].some(m => m.fight)) && (cfg.pairings || {})[groupPhase('A', st.curTour.t)];
  const bracket = st.rounds.length ? `<div class="bracket bh" style="grid-template-columns:repeat(${st.KO.length},minmax(0,1fr))">${st.KO.map(k => `<h3>${k}</h3>`).join('')}</div><div class="bracket" style="grid-template-columns:repeat(${st.KO.length},minmax(0,1fr))">${st.rounds.map(ms => `<div class="bcol">${ms.map(m => matchRow(m, 'bo', false)).join('')}</div>`).join('')}</div>` : '';
  const champ = st.champion ? `<section class="banner" style="--c:var(--accent)"><div class="lead">${av(st.champion, 70)}<div><div class="eyebrow" style="font:700 13px var(--cond);letter-spacing:.2em;color:var(--accent)">VAINQUEUR</div><h1>${esc(st.champion)}</h1></div></div></section>` : '';

  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › ${esc(o.comp)} ${esc(o.season)}</div>
    <section class="hero"><div class="eyebrow">${esc(o.comp)} · ${esc(o.season)}</div><h1>${esc(st.stage)}</h1>
      ${phaseSteps(P, sel, k => `#/orga/${enc(o.id)}/phase/${k}`)}
      ${st.champion ? '' : `<div class="row"><span>${st.matches.length ? `${st.matches.filter(m => m.fight).length} / ${st.matches.length} combats joués à cette étape` : ''}</span><span>${st.matches.length ? action : ''}</span></div>`}</section>
    ${orgaTabs(o, 'main')}
    ${champ}${closeCard(o, cfg, st, can)}
    <div class="grid g-12 ast">
      <div>
        ${past ? `<section class="card"><div class="chead"><h2>${esc(ph.label)}</h2><a class="sm" href="#/orga/${enc(o.id)}">← Étape en cours</a></div>
          ${ph.kind === 'ko' ? bracketHtml(st.KO.slice(ph.r), st.rounds.slice(ph.r)) : `<div class="matches">${ph.ms.map(m => matchRow(m, ph.kind === 'tour' ? 'pool' : 'bo', false)).join('')}</div>`}</section>` : `
        ${st.matches.length ? `<section class="card"><div class="chead"><h2>À jouer · ${esc(st.stage)}</h2>${editable && can ? '<button class="btn ghost sm" id="editPairs">Modifier les affiches</button>' : ''}</div>
          <div class="matches" id="mlist">${st.matches.map(m => matchRow(m, m.phase.startsWith('Poule') ? 'pool' : cfg.team && !cfg.team.duo ? 'team' : 'bo', can)).join('')}</div>
          <p class="muted sm mt">Le résultat est écrit dans l’Historique des combats (date du jour, arène ${esc(cfg.arena || '—')}). Les chiffres entre les noms sont le pronostic du viewer.${cfg.team && !cfg.team.duo ? ` Par équipes : combats dans l’ordre de passage jusqu’à élimination d’une équipe ; score = adversaires éliminés (ex. ${cfg.team.size}/1). Chaque membre compte le combat dans son bilan.` : st.matches[0]?.phase.startsWith('Poule') ? ' Poules : un seul combat, la durée sert au départage (diff = 60 − minutes).' : ' BO3 : écart de 2 manches, ou 1 seule si une manche a dépassé 60 minutes.'}</p></section>` : ''}
        ${!st.matches.length && !st.champion ? `<section class="card next"><div class="chead"><h2>Prochaine étape</h2></div>
          <p style="margin-bottom:14px">${st.playin && !st.G.length ? (st.piDone ? (cfg.format === 'uaf' ? `Play-In terminé : les ${st.piWinners.length} vainqueurs vont en poules (4 poules suisses de 8, chapeaux par rang).${cfg.udp ? ` Les ${st.piLosers.length} perdants sont gardés pour l’Ultimate Dark Path.` : ' Les perdants sont éliminés.'}` : `Play-In terminé. Les ${st.piWinners.length} vainqueurs rejoignent les ${(cfg.acq || []).length} qualifiés de l’Admiral Cup : ${[...st.piWinners, ...(cfg.acq || [])].map(n => fl(n)).join(', ')}. Tire les 4 poules de 4 (chapeaux par rang, chacun contre chacun, les 2 premiers en quarts).`) : `Play-In en cours : ${st.pi.filter(m => m.fight).length}/${st.pi.length} combats joués (BO3).`) : st.pools && st.poolsDone && !cfg.r16 ? `Les poules sont finies. ${koList.length} qualifiés : ${koList.map(n => fl(n)).join(', ')}. Tire au sort le tableau (quarts en BO3, jamais deux qualifiés de la même poule au premier tour).` : st.usf && !st.brDone ? `Les ${st.brs.length} battle royales sont en cours : ${st.brs.filter(b => b.winner).length} terminée(s). Saisis les éliminations dans chaque battle royale ci-dessous.` : st.ko && !cfg.r16 ? `${koList.length} qualifiés : ${koList.map(n => fl(n)).join(', ')}. Tire au sort le tableau (${st.KO[0].toLowerCase()} en BO3).` : action ? (st.poolsDone ? (st.playoff.length ? 'Les play-off sont terminés : il reste à tirer au sort les 8es de finale.' : 'Les 4 tours de poules sont joués : on peut créer les play-off croisés (3e–6e et 4e–5e de deux poules voisines).') : `Tous les combats du tour ${st.nextTour - 1} sont joués. Tire le tour ${st.nextTour} : appariements suisses dans chaque poule (même niveau de points, jamais de revanche), modifiables avant le premier combat.`) : 'Rien à faire pour l’instant.'}</p>${action.replace('class="btn"', 'class="btn big"')}</section>` : ''}
        ${bracket ? `<section class="card mt"><div class="chead"><h2>Tableau final</h2>${cfg.r16 && !r16Started && can ? '<button class="btn ghost sm" id="redraw">Refaire le tirage</button>' : ''}</div>${bracket}</section>` : ''}
        ${st.playin && st.G.length ? `<section class="card mt"><div class="chead"><h2>Play-In</h2></div><div class="matches">${st.pi.map(m => matchRow(m, 'bo', false)).join('')}</div></section>` : ''}
        ${st.playoff.length && !st.matches.some(m => m.phase === PO) ? `<section class="card mt"><div class="chead"><h2>Play-off</h2></div><div class="matches">${st.playoff.map(m => matchRow(m, 'bo', false)).join('')}</div></section>` : ''}`}
      </div>
      <div>${top.length ? `<section class="card clickable" id="favCard" title="Voir le détail des favoris"><div class="chead"><h2>Top 10 des favoris</h2><a class="sm" href="#/orga/${enc(o.id)}/favoris">Détails →</a></div>
        <table class="t"><thead><tr><th>Combattant</th><th class="n">Titre</th><th class="n">Finale</th><th class="n">${STAGE_LAB[nxt]}</th></tr></thead><tbody>
        ${top.map(x => `<tr><td><div class="who">${av(x.name, 22)}${fl(x.name)}</div></td><td class="n"><b>${pctSafe(x.title, false, false)}</b></td><td class="n">${pctSafe(x.final, false, false)}</td><td class="n">${pctSafe(x[nxt], false, false)}</td></tr>`).join('')}
        </tbody></table><p class="muted sm mt">Chaque combat restant est joué au hasard selon le pronostic du Face-à-Face (BO3 : il faut 2 manches d’écart)${st.ko ? ', tirage du tableau compris' : st.pools ? ', poules et tirage des quarts compris' : ', tours suisses, play-off et tirage des 8es compris'}. Les chiffres bougent à chaque résultat.</p></section>` : ''}</div>
    </div>
    ${st.usf ? brSection(cfg, st, can) : ''}
    ${st.G.length && tablesHtml ? `<div class="sect"><h2>Poules${tmax !== Infinity ? ` · après le tour ${tmax}` : ''}</h2><span>${st.pools ? `vert : qualifié${st.q > 1 ? 's' : ''} pour les quarts · gris : éliminés` : 'vert : 8es directs · moutarde : play-off · gris : éliminés'} · clique sur une affiche pour sa fiche face-à-face</span></div>
    <div class="grid g4 pools">${tablesHtml}</div>` : ''}`, () => bindOrga(o, cfg, st, can));
}


function brSection(cfg, st, can) {
  return `<div class="sect"><h2>Battle royales</h2><span>20 combattants chacune · chaque élimination est un combat écrit dans l’Historique (points au barème) · le dernier debout va au tableau final</span></div>
  <div class="grid g2 brs">${st.brs.map(b => `<section class="card bro ${b.winner ? 'done' : ''}" data-k="${b.k}"><div class="chead"><h2>Battle royale ${b.k}</h2><span class="tag ${b.winner ? 'gold' : ''}">${b.winner ? `<i class="ico ico-tro"></i>${esc(b.winner)}` : `${b.left.length} / ${b.members.length} en lice`}</span></div>
    <div class="left">${b.members.map(n => `<span class="fchip ${b.left.includes(n) ? '' : 'off'}">${av(n, 22)}${esc(n)}</span>`).join('')}</div>
    ${!b.winner && can ? `<div class="mres elim"><select class="ek">${b.left.map(n => `<option>${esc(n)}</option>`).join('')}</select><span class="muted">élimine</span><select class="ev"><option value="">— éliminé —</option>${b.left.map(n => `<option>${esc(n)}</option>`).join('')}</select><input type="number" min="1" max="300" placeholder="min" class="mmin"><button class="btn sm go">OK</button></div>` : ''}
    ${b.elims.length ? `<details class="log"><summary>${b.elims.length} élimination${b.elims.length > 1 ? 's' : ''}</summary><ol>${b.elims.map(f => `<li>${esc(f.winner)} élimine ${esc(f.winner === f.a ? f.b : f.a)}${f.score ? ' · ' + esc(f.score) : ''}</li>`).join('')}</ol>${can && !b.winner ? '<button class="btn ghost sm undo">Annuler la dernière</button>' : ''}</details>` : ''}
  </section>`).join('')}</div>`;
}
function bindBR(o, cfg, st) {
  $$('.bro').forEach(card => {
    const b = st.brs.find(x => x.k === card.dataset.k);
    const go = card.querySelector('.go');
    if (go) go.onclick = async () => {
      const a = card.querySelector('.ek').value, v = card.querySelector('.ev').value, mn = card.querySelector('.mmin').value;
      if (!v) return toast('Choisis le combattant éliminé.', true);
      if (a === v) return toast('Un combattant ne peut pas s’éliminer lui-même.', true);
      go.disabled = true; go.textContent = '…';
      try {
        await api('/api/fights/add', { season: cfg.season, comp: cfg.comp, phase: brPhase(b.k), date: today(), a, b: v, result: 'A', score: mn ? `${+mn}m` : '', arena: cfg.arena || '', note: `Élimination ${b.elims.length + 1}/19` });
        await load('/api/data'); toast(b.left.length === 2 ? `${a} remporte la battle royale ${b.k} !` : `${v} éliminé par ${a}.`); route();
      } catch (e) { toast('Échec : ' + e.message, true); go.disabled = false; go.textContent = 'OK'; }
    };
    const un = card.querySelector('.undo');
    if (un) un.onclick = async () => {
      if (!un.classList.contains('sure')) { un.classList.add('sure'); un.textContent = 'Confirmer ?'; return; }
      const f = b.elims[b.elims.length - 1]; un.disabled = true;
      try { await api('/api/fights/delete', { row: f.row, season: f.season, comp: f.comp, phase: f.phase, a: f.a, b: f.b, winner: f.winner || '' }); await load('/api/data'); toast('Dernière élimination annulée.'); route(); }
      catch (e) { toast('Échec : ' + e.message, true); un.disabled = false; }
    };
  });
}

function bindOrga(o, cfg, st, can) {
  if (st.usf) bindBR(o, cfg, st);
  bindClose(o, cfg, st);
  const fc = $('#favCard'); if (fc) fc.onclick = e => { if (!e.target.closest('a')) location.hash = `#/orga/${enc(o.id)}/favoris`; };
  // clic sur une affiche (hors champs de saisie et liens) -> fiche face-à-face sur le côté
  $('#view').addEventListener('click', e => {
    const m = e.target.closest('.match');
    if (!m || e.target.closest('a,input,button,select,label,details.mtimes,.mres')) return;   // saisie du score et temps des manches : pas de fiche
    if (m.dataset.a && m.dataset.b) openDuel(m.dataset.a, m.dataset.b);
  });
  const save = (data, msg) => saveCfg({ ...o, data }, msg).catch(e => toast('Échec : ' + e.message, true));
  const busy = b => { if (b) { b.disabled = true; b.textContent = '…'; } };
  const gt = $('#genTour');
  if (gt) gt.onclick = () => {
    busy(gt); const t = st.nextTour, pairings = { ...(cfg.pairings || {}) };
    for (const g of st.G) pairings[groupPhase(g, t)] = t === 1 ? foldPairs(cfg.groups[g]) : swissPairs(st.tables[g]);
    save({ ...cfg, pairings }, `Tour ${t} tiré dans les ${st.G.length} poules.`);
  };
  const dg = $('#drawGroups');
  if (dg) dg.onclick = () => {
    busy(dg);
    const rk = n => D.fBy.get(n)?.rank || 999;
    const list = [...st.piWinners, ...(cfg.acq || [])].sort((a, b) => rk(a) - rk(b));
    const L = 'ABCD', groups = Object.fromEntries(potsDraw(list, 4).map((g, i) => [L[i], g])), pairings = {};
    if (cfg.format === 'uaf') return save({ ...cfg, groups, pairings: {}, tours: 4, udpQualifiers: cfg.udp ? st.piLosers : null }, 'Poules tirées : tire maintenant le tour 1.');
    for (const [g, ms] of Object.entries(groups)) roundRobin(ms).forEach((pr, t) => { pairings[groupPhase(g, t + 1)] = pr; });
    save({ ...cfg, groups, pairings, tours: 3 }, 'Poules tirées.');
  };
  const gp = $('#genPO');
  if (gp) gp.onclick = () => { busy(gp); save({ ...cfg, playoff: playoffPairs(cfg, st.tables) }, 'Play-off créés.'); };
  const dk = $('#drawKO');
  const koL = st.usf ? st.brs.map(b => b.winner) : st.pools ? (st.poolsDone ? poolQualifiers(st, st.tables) : []) : cfg.participants;
  const drawFn = l => (st.pools ? drawKOAvoid(cfg, l) : drawKO(l));
  if (dk) dk.onclick = () => { busy(dk); save({ ...cfg, r16: drawFn(koL) }, 'Tableau tiré au sort.'); };
  const dr = $('#drawR16') || $('#redraw');
  if (dr) dr.onclick = () => {
    if (dr.id === 'redraw' && !dr.classList.contains('sure')) { dr.classList.add('sure'); dr.textContent = 'Confirmer le nouveau tirage ?'; return; }
    busy(dr);
    if (st.ko || st.pools) return save({ ...cfg, r16: drawFn(koL) }, 'Nouveau tirage effectué.');
    const direct = st.G.flatMap(g => [st.tables[g][0].name, st.tables[g][1].name]);
    const poW = st.playoff.map(m => m.fight.winner);
    save({ ...cfg, r16: drawR16(cfg, direct, poW) }, 'Tirage des 8es effectué.');
  };
  const ep = $('#editPairs');
  if (ep) ep.onclick = () => {
    const t = st.curTour.t;
    $('#mlist').innerHTML = st.G.map(g => `<div class="epg"><h3>Poule ${g}</h3>${st.curTour.groups[g].map((m, i) => `<div class="epr">${[m.a, m.b].map(n => `<select data-g="${g}">${cfg.groups[g].map(x => `<option ${x === n ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`).join('<span class="muted">vs</span>')}</div>`).join('')}</div>`).join('') + '<button class="btn" id="savePairs">Enregistrer les affiches</button>';
    $('#savePairs').onclick = () => {
      const pairings = { ...(cfg.pairings || {}) };
      for (const g of st.G) {
        const sel = $$(`select[data-g="${g}"]`).map(s => s.value);
        if (new Set(sel).size !== sel.length) return toast(`Poule ${g} : un combattant apparaît deux fois.`, true);
        pairings[groupPhase(g, t)] = []; for (let i = 0; i < sel.length; i += 2) pairings[groupPhase(g, t)].push([sel[i], sel[i + 1]]);
      }
      busy($('#savePairs')); save({ ...cfg, pairings }, 'Affiches modifiées.');
    };
  };
  const ml = $('#mlist');
  if (ml) {
    ml.addEventListener('click', async e => {
      if (mancheClick(e, ed => { const r = ed.closest('.match')?.querySelector('.mres'); try { const l = readManches(ed); if (r && l.length) { r.querySelector('.ma').value = l.filter(x => x.w === 'A').length; r.querySelector('.mb').value = l.filter(x => x.w === 'B').length; } } catch (err) { /* ligne incomplète */ } })) return;
      const seg = e.target.closest('.seg button');
      if (seg) { $$('button', seg.parentNode).forEach(b => b.classList.toggle('on', b === seg)); return; }
      const go = e.target.closest('.go'); if (!go) return;
      const box = go.closest('.match'), r = box.querySelector('.mres'), a = box.dataset.a, b = box.dataset.b, phase = box.dataset.phase;
      let result, score = '', note = '';
      if (r.dataset.kind === 'pool') {
        result = r.querySelector('.seg .on')?.dataset.v; const mn = r.querySelector('.mmin').value;
        if (!result) return toast('Choisis le vainqueur (ou nul).', true);
        if (mn) score = `${+mn}m`;
      } else if (r.dataset.kind === 'team') {
        const x = r.querySelector('.ma').value, y = r.querySelector('.mb').value, n = cfg.team.size;
        if (x === '' || y === '' || Math.max(+x, +y) !== n || Math.min(+x, +y) >= n) return toast(`Le vainqueur élimine les ${n} adversaires : un score doit valoir ${n}, l’autre moins.`, true);
        result = +x > +y ? 'A' : 'B'; score = `${+x}/${+y}`;
      } else {
        let man; try { man = readManches(box.querySelector('.mtimes')); } catch (err) { return toast(err.message, true); }
        if (man.length) { r.querySelector('.ma').value = man.filter(q => q.w === 'A').length; r.querySelector('.mb').value = man.filter(q => q.w === 'B').length; note = manchesNote(man); }
        const x = r.querySelector('.ma').value, y = r.querySelector('.mb').value;
        if (x === '' || y === '' || +x === +y) return toast('Entre les manches gagnées par chacun (pas d’égalité en BO3).', true);
        if (Math.abs(x - y) < 2 && !man.some(q => q.t >= 60) && !go.classList.contains('sure')) { go.classList.add('sure'); go.textContent = 'Écart de 1 : une manche ≥ 60 min ? Reclique'; return; }
        result = +x > +y ? 'A' : 'B'; score = `${+x}/${+y}`;
      }
      busy(go);
      try {
        await api('/api/fights/add', { season: cfg.season, comp: cfg.comp, phase, date: today(), a, b, result, score, arena: cfg.arena || '', note });
        await load('/api/data'); toast(`Résultat enregistré : ${a} vs ${b}`); route();
      } catch (err) { toast('Échec : ' + err.message, true); go.disabled = false; go.textContent = 'OK'; }
    });
  }
}

PAGES.find(g => g.g === 'Gestion')?.items.unshift(['orga', '', 'Organisation']);
// l'arène choisie à la création est celle de tous les combats de la compétition

// ───────────── Cérémonie de fin de saison : nommés + votes simulés ─────────────
// MC : 5 nommés, vote de tous les combattants · CF : 10 nommés, vote des fans · CA : 10 combats, vote des fans
const AWARDS = {
  MC: { lab: 'Meilleur Combattant de la Saison', n: 5, who: 'tous les combattants' },
  CF: { lab: 'Combattant Favori des Fans', n: 10, who: 'les fans' },
  CA: { lab: 'Combat de la Saison', n: 10, who: 'les fans' },
};
function prestige(comp) {
  const c = (D.comps?.competitions || []).find(x => x['Compétition'] === comp || x.Code === comp);
  if (c && typeof c['Classement Importance'] === 'number') return (20 - c['Classement Importance']) / 2;
  return / League/.test(comp || '') ? 4.5 : 2;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const gumbel = r => -Math.log(-Math.log(r() * 0.999998 + 0.000001));

// note de la saison : trophées (selon le prestige), finales, récompenses, rang, bilan
function titleHolders(w, season, code) {
  const t = (D.teams || []).filter(x => x.team === w && String(x.season) === season && (!code || x.code === code)).map(x => x.name);
  if (t.length) return t;
  return String(w || '').replace(/^Duo\s+/, '').split(/\s*(?:&|\/)\s*/).filter(n => D.fBy.has(n));
}
function seasonScores(season) {
  const out = new Map(D.F.map(f => [f.name, { name: f.name, uni: f.universe, perf: 0, why: [], wins: 0, n: 0 }]));
  const add = (n, v, w) => { const x = out.get(n); if (x) { x.perf += v; if (w) x.why.push(w); } };
  for (const p of D.palmares.filter(p => String(p.Saison) === season)) {
    const v = prestige(p['Compétition']);
    const ws = titleHolders(p.winner, season, p.Code), sh = ws.length > 1 ? 0.6 : 1;
    for (const n of ws) add(n, v * sh, `${p['Compétition']}`);
    if (p.Finaliste) for (const n of titleHolders(p.Finaliste, season, p.Code)) add(n, v * 0.4 * sh, null);
  }
  for (const r of D.rewards.filter(r => String(r.Saison) === season)) {
    if (r.Code === 'MVP') add(r.Combattant, 1.5, `MVP ${r['Compétition'] || ''}`.trim());
    if (r.Code === 'BF') { add(r.Combattant, 0.4); add(r['Adversaire (combats)'], 0.4); }
    if (r.Code === '1st') add(r.Combattant, 3, '1er du Classement');
  }
  for (const f of D.fights.filter(f => f.season === season && !f.team)) {
    for (const n of [f.a, f.b]) { const x = out.get(n); if (!x) continue; x.n++; if (f.winner === n) x.wins++; else if (f.draw) x.wins += 0.5; }
  }
  const nmr = (D.orga || []).find(o => o.id === orgaId('NMR', season));
  const pos = Object.fromEntries((nmr?.data?.ranking || []).map(x => [x.name, x.pos]));
  const nF = D.F.length;
  for (const x of out.values()) {
    const f = D.fBy.get(x.name), r = pos[x.name] || f?.rank_live || f?.rank || nF;
    x.rank = r;
    x.perf += 4 * (1 - (r - 1) / nF) + (x.n >= 5 ? 3 * x.wins / x.n : 0);
  }
  return out;
}
// popularité auprès des fans : carrière, saison, univers, anciens prix des fans
function fanScores(season, S) {
  const uniSize = {}; for (const f of D.F) uniSize[f.universe] = (uniSize[f.universe] || 0) + 1;
  const cfPast = {}; for (const r of D.rewards) if (r.Code === 'CF') cfPast[r.Combattant] = (cfPast[r.Combattant] || 0) + 1;
  const m = new Map();
  for (const f of D.F) {
    const s = S.get(f.name);
    const career = Math.log1p((f.titles_total || 0) * 2 + (f.awards_total || 0));
    m.set(f.name, 0.9 * career + 0.12 * s.perf + 0.25 * Math.log1p(uniSize[f.universe] || 1) + 0.6 * (cfPast[f.name] || 0) + 0.15 * Math.min(f.seasons_uaf || 0, 10) / 2);
  }
  return m;
}
// combats candidats : « Combat de la Compétition » (BF) de la saison, sinon les finales
function caCandidates(season, fan) {
  const fs = D.fights.filter(f => f.season === season);
  const find = (comp, a, b) => fs.find(f => f.comp === comp && ((f.a === a && f.b === b) || (f.a === b && f.b === a))) ||
    fs.find(f => (f.a === a && f.b === b) || (f.a === b && f.b === a) || (f.team && (members(f.a).includes(a) && members(f.b).includes(b) || members(f.a).includes(b) && members(f.b).includes(a))));
  const seen = new Set(), list = [];
  const push = (comp, a, b, note, f) => {
    const k = [comp, a, b].join('|'); if (seen.has(k) || !a || !b) return; seen.add(k);
    const phase = f?.phase || note || '';
    const stage = /finale/i.test(phase) && !/demi|1\/|quart/i.test(phase) ? 2 : /demi/i.test(phase) ? 1 : 0;
    const close = f && /^(\d+)\/(\d+)$/.test(f.score || '') ? (Math.abs(+RegExp.$1 - +RegExp.$2) <= 1 ? 1 : 0) : f && /^(\d+)m$/.test(f.score || '') ? Math.min(+RegExp.$1, 60) / 60 : 0.5;
    const star = ((fan.get(a) || 0) + (fan.get(b) || 0)) / 2;
    list.push({ key: k, comp, a, b, phase, score: f?.score || '', note: note || '', base: 0.45 * prestige(comp) + 1.2 * stage + 1.2 * close + 0.6 * star });
  };
  for (const r of D.rewards.filter(r => String(r.Saison) === season && r.Code === 'BF')) push(r['Compétition'], r.Combattant, r['Adversaire (combats)'], r.Note, find(r['Compétition'], r.Combattant, r['Adversaire (combats)']));
  for (const f of fs.filter(f => /^finale$/i.test(f.phase || '') && !f.team)) push(f.comp, f.a, f.b, '', f);
  return list.sort((x, y) => y.base - x.base);
}
// votes : MC → chaque combattant vote pour un nommé (jamais pour lui-même), avec un petit biais pour son univers
// et pour celui qui l’a battu dans la saison ; CF et CA → 10 000 fans, choix au hasard pondéré par la popularité
function runVotes(season, nom, seed) {
  const r = rng(seed), S = seasonScores(season), fan = fanScores(season, S);
  const z = arr => { const m = arr.reduce((a, b) => a + b, 0) / arr.length, sd = Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length) || 1; return arr.map(v => (v - m) / sd); };
  const beat = new Set(D.fights.filter(f => f.season === season && !f.team && f.winner && !f.draw).map(f => f.winner + '>' + (f.winner === f.a ? f.b : f.a)));
  const res = {};
  { const c = nom.MC, zs = z(c.map(n => S.get(n)?.perf || 0)), v = Object.fromEntries(c.map(n => [n, 0]));
    for (const voter of D.F) {
      let best = null, bu = -1e9;
      c.forEach((n, i) => { if (n === voter.name) return; const u = 0.75 * zs[i] + (D.fBy.get(n)?.universe === voter.universe ? 0.8 : 0) + (beat.has(n + '>' + voter.name) ? 0.4 : 0) + gumbel(r); if (u > bu) { bu = u; best = n; } });
      if (best) v[best]++;
    }
    res.MC = { votes: v, total: D.F.length }; }
  const fans = (names, base) => { const zs = z(base), v = Object.fromEntries(names.map(n => [n, 0])), FANS = 10000;
    for (let k = 0; k < FANS; k++) { let best = 0, bu = -1e9; zs.forEach((s, i) => { const u = 0.6 * s + gumbel(r); if (u > bu) { bu = u; best = i; } }); v[names[best]]++; }
    return { votes: v, total: FANS }; };
  res.CF = fans(nom.CF, nom.CF.map(n => fan.get(n) || 0));
  const cands = caCandidates(season, fan), ck = nom.CA.map(k => cands.find(c => c.key === k)).filter(Boolean);
  res.CA = fans(ck.map(c => c.key), ck.map(c => c.base));
  for (const k of Object.keys(res)) res[k].winner = Object.entries(res[k].votes).sort((a, b) => b[1] - a[1])[0]?.[0];
  return res;
}

let CER = null;
function ceremonyPage(can) {
  const season = D.meta.season, done = (D.orga || []).find(o => o.id === orgaId('CER', season));
  const step = (D.calendar.steps || []).find(s => stepType(s) === 'ceremony');
  const S = seasonScores(season), fan = fanScores(season, S), cands = caCandidates(season, fan);
  if (done) CER = { ...done.data, done: true };
  else if (!CER || CER.season !== season || CER.done) {
    const byPerf = [...S.values()].sort((a, b) => b.perf - a.perf), byFan = [...fan.entries()].sort((a, b) => b[1] - a[1]);
    CER = { season, nom: { MC: byPerf.slice(0, 5).map(x => x.name), CF: byFan.slice(0, 10).map(x => x[0]), CA: cands.slice(0, 10).map(c => c.key) }, res: null, pick: {} };
  }
  const cBy = Object.fromEntries(cands.map(c => [c.key, c]));
  const caLab = k => { const c = cBy[k] || CER.caInfo?.[k]; return c ? `${fl(c.a)} <span class="muted">vs</span> ${fl(c.b)}<div class="sub">${esc(c.comp)}${c.phase ? ' · ' + esc(c.phase) : ''}${c.score ? ' · ' + esc(c.score) : ''}</div>` : esc(k); };
  const lab = (code, k) => (code === 'CA' ? caLab(k) : `${fl(k)}<div class="sub">${code === 'MC' ? esc(S.get(k)?.why.slice(0, 3).join(' · ') || `${N(S.get(k)?.rank)}e du classement`) : esc(D.fBy.get(k)?.universe || '')}</div>`);
  const win = code => CER.pick[code] || CER.res?.[code]?.winner;
  const card = code => {
    const A = AWARDS[code], R = CER.res?.[code], list = CER.nom[code];
    const rows = R ? [...list].sort((a, b) => (R.votes[b] || 0) - (R.votes[a] || 0)) : list;
    const opts = code === 'CA' ? cands.filter(c => !list.includes(c.key)).map(c => `<option value="${esc(c.key)}">${esc(c.a)} vs ${esc(c.b)} · ${esc(c.comp)}</option>`)
      : [...(code === 'MC' ? [...S.values()].sort((a, b) => b.perf - a.perf).map(x => x.name) : [...fan.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]))].filter(n => !list.includes(n)).map(n => `<option>${esc(n)}</option>`);
    return `<section class="card cer"><div class="chead"><h2>${esc(A.lab)}</h2><span class="tag">${code}</span></div>
      <p class="muted sm" style="margin-bottom:8px">${list.length}/${A.n} nommés · vote de ${A.who}${R ? ` · ${N(R.total)} votants` : ''}</p>
      <div class="list">${rows.map((k, i) => { const v = R ? (R.votes[k] || 0) / R.total : 0, w = win(code) === k;
        return `<div class="li ${w ? 'win' : ''}"><span class="n muted">${i + 1}</span><div class="grow">${lab(code, k)}${R ? `<div class="vbar"><i style="width:${100 * v}%"></i></div>` : ''}</div>
          ${R ? `<b class="pct">${(100 * v).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</b>${CER.done || w ? '' : `<button class="btn ghost xs" data-pick="${code}" data-k="${esc(k)}" title="Désigner ce vainqueur">Désigner</button>`}`
            : CER.done ? '' : `<button class="btn ghost xs" data-rm="${code}" data-k="${esc(k)}" title="Retirer">✕</button>`}</div>`; }).join('')}</div>
      ${!R && !CER.done && list.length < A.n ? `<div class="fgrid mt"><label class="w4">Ajouter un nommé<select data-add="${code}"><option value="">—</option>${opts.join('')}</select></label></div>` : ''}
      ${R ? `<div class="winner mt"><span class="eyebrow">Lauréat</span> ${code === 'CA' ? caLab(win(code)) : fl(win(code))}</div>` : ''}</section>`;
  };
  const ready = Object.entries(AWARDS).every(([c, a]) => CER.nom[c].length === a.n);
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Cérémonie</div>
    <section class="hero"><div class="eyebrow">Étape ${step ? step.n : '?'} · Clôture · ${esc(season)}</div><h1>Cérémonie de fin de saison</h1>
      <div class="row"><span>${CER.done ? `Prix remis le ${esc(done.updated || '')} et inscrits dans Récompenses.` : 'Le viewer propose les nommés : tu peux en retirer ou en ajouter. Lance ensuite les votes simulés, refais-les si tu veux, ou désigne toi-même un lauréat avec « Désigner ».'}</span></div></section>
    <div class="grid g3 ast">${['MC', 'CF', 'CA'].map(card).join('')}</div>
    ${CER.done ? '' : `<section class="card mt"><div class="chead"><h2>Votes</h2></div>
      <p class="muted sm">Meilleur Combattant : chaque combattant de l’UAF vote pour un nommé (jamais pour lui-même). Poids : la saison du nommé (titres selon le prestige de la compétition, MVP, 1er du Classement, rang, bilan), un petit penchant pour son propre univers et pour celui qui l’a battu cette saison, plus une part de hasard.
      Favori des Fans : 10 000 fans, choix pondéré par la carrière (trophées, récompenses), la saison, la taille de l’univers et les anciens prix des fans. Combat de la Saison : 10 000 fans, choix pondéré par le prestige de la compétition, le tour (finale, demie), le suspense (score serré, combat long) et la popularité des deux combattants.</p>
      <div class="row mt" style="gap:10px">
        <button class="btn" id="cVote" ${ready ? '' : 'disabled'}>${CER.res ? 'Refaire les votes' : 'Lancer les votes'}</button>
        ${CER.res ? `<button class="btn big" id="cSave" ${can ? '' : 'disabled'}>Remettre les prix</button>` : ''}
        ${ready ? '' : '<span class="muted sm">Il faut 5 nommés (MC), 10 (CF) et 10 combats (CA).</span>'}
      </div></section>`}`, () => {
    $$('[data-rm]').forEach(b => b.onclick = () => { const c = b.dataset.rm; CER.nom[c] = CER.nom[c].filter(k => k !== b.dataset.k); route(); });
    $$('[data-add]').forEach(s => s.onchange = () => { if (s.value) { CER.nom[s.dataset.add].push(s.value); route(); } });
    $$('[data-pick]').forEach(b => b.onclick = () => { CER.pick[b.dataset.pick] = b.dataset.k; route(); });
    const v = $('#cVote'); if (v) v.onclick = () => { CER.seed = (Math.random() * 2 ** 32) >>> 0; CER.res = runVotes(season, CER.nom, CER.seed); CER.pick = {}; route(); };
    const sv = $('#cSave'); if (sv) sv.onclick = async () => {
      if (!sv.classList.contains('sure')) { sv.classList.add('sure'); sv.textContent = 'Confirmer ? (3 lignes dans Récompenses)'; return; }
      sv.disabled = true; sv.textContent = 'Écriture…';
      const pct = c => { const R = CER.res[c], w = win(c); return `Vote : ${(100 * (R.votes[w] || 0) / R.total).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %${CER.pick[c] ? ' (choix de l’organisateur)' : ''}`; };
      const ca = cBy[win('CA')];
      const rewards = [
        [season, 'MC', AWARDS.MC.lab, '', win('MC'), '', pct('MC'), '0'],
        [season, 'CF', AWARDS.CF.lab, '', win('CF'), '', pct('CF'), '0'],
        [season, 'CA', AWARDS.CA.lab, ca.comp, ca.a, ca.b, pct('CA'), '0'],
      ];
      const caInfo = Object.fromEntries(CER.nom.CA.map(k => [k, cBy[k]]).filter(x => x[1]));
      const nxt = step && +step.n === curStep() && (D.calendar.steps || []).some(s => +s.n === curStep() + 1) ? curStep() + 1 : null;
      try {
        await api('/api/ceremony', { id: orgaId('CER', season), season, rewards,
          data: { season, nom: CER.nom, res: CER.res, pick: CER.pick, seed: CER.seed, caInfo }, advance_to: nxt });
        CER = null; await load('/api/data'); toast('Prix remis et inscrits dans Récompenses.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); sv.disabled = false; sv.classList.remove('sure'); sv.textContent = 'Remettre les prix'; }
    };
  });
}

// ───────────── Assistant de fin de saison ─────────────
const splitNames = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
function seasonMoves(season) {
  const out = [], warn = [];
  const byLeague = {}; for (const d of D.divisions || []) (byLeague[d.league] = byLeague[d.league] || []).push(d);
  const nmr = (D.orga || []).find(o => o.id === orgaId('NMR', season));
  const pos = Object.fromEntries((nmr?.data?.ranking || []).map(x => [x.name, x.pos]));
  const rk = n => pos[n] || D.fBy.get(n)?.rank || 999;
  for (const [lg, divs] of Object.entries(byLeague)) {
    divs.sort((a, b) => a.div - b.div);
    const cur = Object.fromEntries(divs.map(d => [d.div, d.rows.map(r => r.name)]));
    if (divs.length < 2) { out.push({ league: lg, single: true, divs: divs.map(d => ({ div: d.div, title: `${lg} Div ${d.div}`, names: cur[d.div], up: [], down: [] })) }); continue; }
    const h = (D.leagues_history || []).find(x => String(x.Saison) === season && x.Ligue === lg);
    if (!h) { warn.push(`${lg} : pas de ligne ${season} dans Historique ligues, divisions laissées telles quelles.`); out.push({ league: lg, missing: true, divs: divs.map(d => ({ div: d.div, title: `${lg} Div ${d.div}`, names: cur[d.div], up: [], down: [] })) }); continue; }
    const mv = { 1: { down: splitNames(h['Relégués Div 1 → Div 2']) }, 2: { up: splitNames(h['Promus Div 2 → Div 1']), down: splitNames(h['Relégués Div 2 → Div 3']) }, 3: { up: splitNames(h['Promus Div 3 → Div 2']) } };
    const nw = {};
    for (const d of divs) {
      const k = d.div, m = mv[k] || {}, from = cur[k];
      for (const n of [...(m.up || []), ...(m.down || [])]) if (!from.includes(n)) warn.push(`${lg} : ${n} n’est pas dans la Div ${k}.`);
      const incoming = [...((mv[k - 1] || {}).down || []), ...((mv[k + 1] || {}).up || [])];
      nw[k] = { names: [...from.filter(n => !(m.up || []).includes(n) && !(m.down || []).includes(n)), ...incoming].sort((a, b) => rk(a) - rk(b)), in: incoming, upOut: m.up || [], downOut: m.down || [] };
    }
    out.push({ league: lg, divs: divs.map(d => ({ div: d.div, title: `${lg} Div ${d.div}`, ...nw[d.div], changed: true })) });
  }
  return { out, warn };
}

function endSeasonPage(can) {
  const season = D.meta.season, done = (D.orga || []).find(o => o.id === orgaId('FIN', season));
  const nmr = (D.orga || []).find(o => o.id === orgaId('NMR', season)), cer = (D.orga || []).find(o => o.id === orgaId('CER', season));
  const nxt = nmr?.data?.label || nextSeasonLabel();
  const { out, warn } = seasonMoves(season);
  const steps = D.calendar.steps || [], left = steps.filter(s => +s.n >= curStep() && stepType(s) !== 'ceremony').length;
  const ac = (D.orga || []).find(o => o.id === orgaId('AC', season));
  const acQ = ac?.data?.r16 ? ac.data.r16.flat() : [];
  const ok = (b, t, sub) => `<div class="li"><span class="tag ${b ? 'good' : 'bad'}">${b ? 'OK' : 'À faire'}</span><div class="grow">${t}${sub ? `<div class="sub">${sub}</div>` : ''}</div></div>`;
  const sample = [...D.F].sort((a, b) => (a.rank || 999) - (b.rank || 999)).slice(0, 3);
  const divCard = (L) => `<section class="card"><div class="chead"><h2>${esc(L.league)}</h2>${L.single ? '<span class="muted sm">une division : inchangée</span>' : L.missing ? '<span class="tag bad">à vérifier</span>' : ''}</div>
    ${L.single || L.missing ? `<p class="muted sm">${L.divs.map(d => `Div ${d.div} : ${d.names.length} combattants`).join(' · ')}</p>` :
      `<div class="grid g3">${L.divs.map(d => `<div><h3 class="sm" style="margin-bottom:6px">Div ${d.div} · ${d.names.length}</h3><ol class="mv">${d.names.map(n => `<li class="${d.in.includes(n) ? (L.divs.find(x => x.div === d.div - 1)?.downOut.includes(n) ? 'dn' : 'up') : ''}">${fl(n)}${d.in.includes(n) ? (L.divs.find(x => x.div === d.div - 1)?.downOut.includes(n) ? ' <span class="neg">▼</span>' : ' <span class="pos">▲</span>') : ''}</li>`).join('')}</ol></div>`).join('')}</div>`}</section>`;
  const R = done?.data?.report;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Fin de saison</div>
    <section class="hero"><div class="eyebrow">Clôture · ${esc(season)} → ${esc(nxt)}</div><h1>Fin de saison</h1>
      <div class="row"><span>${done ? `Saison ${esc(season)} clôturée le ${esc(done.updated || '')}. Prochaine étape : <a href="#/orga/plan">préparer le calendrier ${esc(nxt)}</a>.` : `Tout ce qu’il faut pour passer de ${esc(season)} à ${esc(nxt)}, en une fois, après une sauvegarde complète du Sheets.`}</span></div></section>
    ${R ? `<section class="card"><div class="chead"><h2>Compte rendu</h2></div><div class="list">
      <div class="li"><span class="tag good">OK</span><div class="grow">Sauvegarde<div class="sub">${esc(R.backup?.file || '')}</div></div></div>
      <div class="li"><span class="tag good">OK</span><div class="grow">Général Ranking : ${R.ranking?.fighters} combattants décalés (${esc(R.ranking?.columns || '')}), Saisons en UAF +1</div></div>
      ${Object.entries(R.formulas || {}).map(([k, v]) => `<div class="li"><span class="tag ${v ? 'good' : ''}">${v}</span><div class="grow">Formules modifiées : ${esc(k)}</div></div>`).join('')}
      ${Object.entries(R.divisions || {}).map(([k, v]) => `<div class="li"><span class="tag good">${v}</span><div class="grow">${esc(k)} : nouvel effectif, points remis à 0</div></div>`).join('')}
    </div></section>` : `
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Avant de clôturer</h2></div><div class="list">
        ${ok(!!nmr, 'New Main Ranking figé', nmr ? `Rangs de départ ${esc(nxt)} prêts (barème de la saison prochaine).` : 'Indispensable : il remplit la colonne ' + esc(nxt) + ' de Rangs de départ.')}
        ${ok(!!cer, 'Cérémonie faite', cer ? 'MC, CF et CA inscrits.' : 'Pas bloquant, mais à faire avant.')}
        ${ok(!left, 'Calendrier terminé', left ? `${left} étape(s) pas encore passée(s).` : 'Toutes les étapes sont passées.')}
        ${warn.map(w => `<div class="li"><span class="tag bad">!</span><div class="grow">${esc(w)}</div></div>`).join('')}
      </div></section>
      <section class="card"><div class="chead"><h2>Ce qui sera fait</h2></div><div class="list">
        <div class="li"><span class="tag">1</span><div class="grow">Sauvegarde complète<div class="sub">copie .xlsx du Sheets dans le dossier « sauvegardes » du viewer</div></div></div>
        <div class="li"><span class="tag">2</span><div class="grow">Général Ranking : les saisons glissent d’un cran<div class="sub">CCS/PCS ${esc(season)} → CSP/PSP, CSP/PSP → C2A/P2A … C4A/P4A → C5A/P5A ; l’ancienne C5A/P5A sort du ratio. Saisons en UAF +1.<br>Ex. ${sample.map(f => `${esc(f.name)} : ${N(f.ccs)} combats / ${N(f.pcs)} pts → CSP/PSP`).join(' · ')}</div></div></div>
        <div class="li"><span class="tag">3</span><div class="grow">Formules passées à ${esc(nxt)}<div class="sub">CCS/PCS comptent les combats ${esc(nxt)} ; « Évol. vs départ » lit Rangs de départ ${esc(nxt)} ; Rang A/B de l’Historique lisent Rangs de départ jusqu’à la colonne AZ.</div></div></div>
        <div class="li"><span class="tag">4</span><div class="grow">Montées et descentes<div class="sub">d’après Historique ligues ${esc(season)}, points remis à 0</div></div></div>
        <div class="li"><span class="tag">5</span><div class="grow">Qualifiés reportés<div class="sub">${acQ.length ? `Starting Cup ${esc(nxt)} : ${acQ.map(n => esc(n)).join(', ')} (Admiral Cup)` : 'Admiral Cup pas encore jouée dans le viewer : qualifiés à saisir à la création de la Starting Cup.'}</div></div></div>
      </div>
      <p class="muted sm mt">Rien n’est fait sur Confrontations, Journal TV, UAF TV, Sélections, Équipes ni Arènes. Le calendrier ${esc(nxt)} se prépare ensuite.</p>
      <button class="btn big mt" id="fEnd" ${can && nmr ? '' : 'disabled'}>Clôturer la saison ${esc(season)}</button></section>
    </div>`}
    <div class="sect"><h2>Divisions ${esc(nxt)}</h2><span>▲ promu · ▼ relégué · classées par rang du New Main Ranking</span></div>
    <div class="grid g2">${(done?.data?.leagues || out).map(divCard).join('')}</div>`, () => {
    const b = $('#fEnd'); if (!b) return;
    b.onclick = async () => {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer ? (sauvegarde puis modification du Sheets)'; return; }
      b.disabled = true; b.textContent = 'Sauvegarde et écriture… (≈ 1 min)';
      const divisions = {}; for (const L of out) if (L.divs.some(d => d.changed)) for (const d of L.divs) divisions[d.title] = d.names;
      try {
        await api('/api/season/end', { season, next: nxt, divisions, data: { season, next: nxt, leagues: out, ac_qualifiers: acQ } });
        await load('/api/data'); toast('Saison clôturée.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = `Clôturer la saison ${season}`; }
    };
  });
}

// ───────────── Planificateur de la saison suivante ─────────────
const CAT = {
  PSP: { event: 'PSP — Pre-Season Patch Note', code: '—', format: 'Événement', phase: 'Ouverture', desc: 'Régulation du niveau des combattants (BUFF, NERF, REWORK). Les nouveaux combattants deviennent licenciés juste avant.' },
  SC: { event: 'Starting Cup', format: 'Individuelle', phase: 'Ouverture', desc: 'Play-In des 16 nouveaux combattants, puis 4 poules de 4 avec les 8 qualifiés de poule de l’Admiral Cup.' },
  WC: { event: 'Winners Cup', format: 'Individuelle', phase: 'Ouverture' },
  ITC: { event: 'Inter Tag Cup', format: 'Duo', phase: 'Ouverture' },
  ISC: { event: 'Inter Synergy Cup', format: 'Équipe (4)', phase: 'Ouverture' },
  IGC: { event: 'Inter Gang Cup', format: 'Équipe (3)', phase: 'Ouverture' },
  LP: { event: 'League Phase', format: 'Individuelle (ligues)', phase: 'Ouverture' },
  LC: { event: 'League Cup', format: 'Individuelle (ligues)', phase: 'Ligues', desc: 'Une coupe par ligue, tirée au sort parmi tous ses combattants.' },
  LSC: { event: 'League Super Cup', format: 'Individuelle', phase: 'Ligues' },
  SEL: { event: x => `Annonce des Sélections pour la ${x === 'CCC' ? 'Crossverse Clash Cup' : 'Crossverse Dual Cup'}`, code: '—', format: 'Événement', phase: 'Sélections', desc: x => x === 'CCC' ? 'Chaque ligue compose son équipe de 10 et son ordre de passage.' : 'Le leader de chaque ligue (son mieux classé) choisit son duo.' },
  CC: { event: 'Champions Cup', format: 'Individuelle', phase: 'Coupes des champions' },
  CDC: { event: 'Crossverse Dual Cup', format: 'Duo', phase: 'Coupes des champions', desc: '1 duo par ligue.' },
  CCC: { event: 'Crossverse Clash Cup', format: 'Équipe (10)', phase: 'Coupes des champions', desc: '1 équipe de 10 par ligue, ordre de passage fixé à l’avance.' },
  NEW: { event: x => `Annonce des Nouveaux Combattants de la saison ${x}`, code: '—', format: 'Événement', phase: 'Annonce', desc: 'Les nouveaux combattants de la saison prochaine (statut « Prévu »).' },
  UAF: { event: 'Ultime Anime Fight', format: 'Individuelle', phase: 'Grandes compétitions', desc: 'Les 64 qualifiés de la League Phase.' },
  USF: { event: 'Ultimate Survival Fight', format: 'Individuelle', phase: 'Grandes compétitions' },
  UDP: { event: 'Ultimate Dark Path', format: 'Individuelle', phase: 'Grandes compétitions' },
  FF: { event: 'Final Fight', format: 'Individuelle', phase: 'Grandes compétitions' },
  NMR: { event: 'New Main Ranking', code: '—', format: 'Événement', phase: 'Classement', desc: 'Classement réel figé : Rangs de départ de la saison suivante et qualifiés des 4 coupes de classement.' },
  RC: { event: 'Royal Cup', format: 'Individuelle', phase: 'Coupes de classement', desc: 'Places 1 à 8 du New Main Ranking.' },
  PC: { event: 'Presidential Cup', format: 'Individuelle', phase: 'Coupes de classement', desc: 'Places 9 à 24 du New Main Ranking.' },
  FC: { event: 'Federal Cup', format: 'Individuelle', phase: 'Coupes de classement', desc: 'Places 25 à 56 du New Main Ranking.' },
  AC: { event: 'Admiral Cup', format: 'Individuelle', phase: 'Coupes de classement', desc: 'Places 57 à 120 du New Main Ranking. Ses 8 qualifiés de poule rejoignent la Starting Cup suivante.' },
  CER: { event: 'Cérémonie de Fin de Saison', code: '—', format: 'Événement', phase: 'Clôture', desc: 'Meilleur Combattant, Favori des Fans et Combat de la Saison.' },
};
const OPTIONAL = ['LC', 'LSC', 'UDP', 'FF'];
// rotation : CCC une saison sur 3 (après 2 CDC) ; coupe Inter : ITC une saison sur 2, sinon ISC et IGC en alternance
function rotation() {
  const pal = D.palmares, seasons = [...(D.meta.seasons || [])].sort();
  const had = (s, c) => pal.some(p => String(p.Saison) === s && p.Code === c) || (s === D.meta.season && (D.calendar.steps || []).some(x => x.code === c));
  const recent = seasons.slice(-2).reverse();                // saison en cours, puis la précédente
  const cdcRun = recent.filter((s, i) => recent.slice(0, i + 1).every(x => had(x, 'CDC') && !had(x, 'CCC'))).length;
  const clash = cdcRun >= 2 ? 'CCC' : 'CDC';
  const cur = recent[0];
  let inter;
  if (!had(cur, 'ITC')) inter = 'ITC';
  else {
    const last = c => seasons.filter(s => had(s, c)).pop() || '';
    inter = last('IGC') <= last('ISC') ? 'IGC' : 'ISC';
  }
  return { clash, inter, why: `${clash === 'CCC' ? 'Deux saisons de CDC d’affilée' : 'CCC trop récente'} → ${clash}. ${inter === 'ITC' ? 'Pas d’ITC cette saison' : 'ITC cette saison'} → ${inter}.` };
}
function planRules(rows) {
  const ix = c => rows.findIndex(r => r.key === c), errs = [];
  if (ix('PSP') !== 0) errs.push('Le PSP doit être la première étape.');
  if (ix('LP') >= 0 && ix('UAF') >= 0 && ix('LP') > ix('UAF')) errs.push('La League Phase doit venir avant l’UAF.');
  const n = ix('NMR');
  if (n >= 0 && rows.slice(n + 1, n + 5).map(r => r.key).sort().join() !== ['AC', 'FC', 'PC', 'RC'].join()) errs.push('Le New Main Ranking doit être juste avant les 4 coupes de classement (RC, PC, FC, AC).');
  if (ix('CER') !== rows.length - 1) errs.push('La Cérémonie doit être la dernière étape.');
  return errs;
}
let PLAN = null;
function planDefault(label) {
  const R = rotation(), prevDesc = Object.fromEntries((D.calendar.steps || []).filter(s => s.code && s.code !== '—').map(s => [s.code, s.desc]));
  const had = c => (D.calendar.steps || []).some(s => s.code === c);
  const [y, k] = label.split('.'), after = `${+y + 1}.${k}`;
  const keys = ['PSP', 'SC', 'WC', R.inter, 'LP', ...OPTIONAL.filter(c => had(c) && (c === 'LC' || c === 'LSC')), 'SEL', 'CC', R.clash, 'NEW', 'UAF', 'USF', ...OPTIONAL.filter(c => had(c) && (c === 'UDP' || c === 'FF')), 'NMR', 'RC', 'PC', 'FC', 'AC', 'CER'];
  const row = key => { const c = CAT[key], arg = key === 'SEL' ? R.clash : key === 'NEW' ? after : null, ev = typeof c.event === 'function' ? c.event(arg) : c.event;
    const comp = (D.comps?.competitions || []).find(x => x.Code === key);
    return { key, event: ev, code: c.code || key, format: c.format, phase: c.phase, desc: (typeof c.desc === 'function' ? c.desc(arg) : c.desc) || prevDesc[key] || comp?.['Qui y participe'] || '' }; };
  return { label, name: (/SAISON\s+(.+?)\s+—/i.exec(D.calendar.title || '') || [])[1] || '', rows: keys.map(row), why: R.why, row };
}
function planPage(can) {
  const season = D.meta.season, fin = (D.orga || []).find(o => o.id === orgaId('FIN', season));
  const label0 = fin?.data?.next || nextSeasonLabel();
  const done = (D.orga || []).find(o => o.id === orgaId('CAL', label0));
  if (!PLAN || PLAN.base !== season) PLAN = { ...planDefault(label0), base: season };
  const errs = planRules(PLAN.rows), keysIn = new Set(PLAN.rows.map(r => r.key));
  const addable = ['ITC', 'ISC', 'IGC', 'CDC', 'CCC', ...OPTIONAL].filter(k => !keysIn.has(k));
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Calendrier de la saison suivante</div>
    <section class="hero"><div class="eyebrow">Préparation · après ${esc(season)}</div><h1>Calendrier ${esc(PLAN.label)}</h1>
      <div class="row"><span>${done ? `Calendrier ${esc(label0)} déjà écrit (${esc(done.updated || '')}).` : fin ? 'Saison précédente clôturée : tu peux préparer la nouvelle.' : '⚠ La fin de saison n’a pas encore été faite : écrire le calendrier maintenant changerait la saison affichée par le viewer.'} ${esc(PLAN.why)}</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Étapes</h2><span class="muted sm">${PLAN.rows.length} étapes · ▲▼ pour déplacer</span></div>
        <table class="t plan cal"><thead><tr><th class="n">N°</th><th>Phase</th><th>Événement</th><th>Code</th><th>Format</th><th></th></tr></thead><tbody>
        ${PLAN.rows.map((r, i) => `<tr><td class="n">${i + 1}</td><td><input data-f="phase" data-i="${i}" value="${esc(r.phase)}"></td><td><input data-f="event" data-i="${i}" value="${esc(r.event)}"><div class="sub muted sm">${esc(r.desc).slice(0, 110)}</div></td><td><b>${esc(r.code)}</b></td><td class="muted sm">${esc(r.format)}</td>
          <td class="nowrap"><button class="btn ghost xs" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'}>▲</button><button class="btn ghost xs" data-mv="${i}" data-d="1" ${i < PLAN.rows.length - 1 ? '' : 'disabled'}>▼</button><button class="btn ghost xs" data-del="${i}" title="Retirer">✕</button></td></tr>`).join('')}
        </tbody></table>
        ${addable.length ? `<div class="fgrid mt"><label class="w4">Ajouter une compétition<select id="pAdd"><option value="">—</option>${addable.map(k => `<option value="${k}">${esc(typeof CAT[k].event === 'function' ? k : CAT[k].event)} (${k})</option>`).join('')}</select></label></div>` : ''}
      </section>
      <section class="card saisie"><div class="chead"><h2>Saison</h2></div>
        <div class="fgrid"><label class="w2">Numéro<input id="pLabel" value="${esc(PLAN.label)}"></label><label class="w2">Nom<input id="pName" value="${esc(PLAN.name)}" placeholder="ex. GENESIS"></label></div>
        <div class="list mt">
          <div class="li"><span class="tag ${errs.length ? 'bad' : 'good'}">${errs.length ? errs.length : 'OK'}</span><div class="grow">Règles d’ordre<div class="sub">PSP en premier · League Phase avant l’UAF · New Main Ranking juste avant RC/PC/FC/AC · Cérémonie en dernier</div></div></div>
          ${errs.map(e => `<div class="li"><span class="tag bad">!</span><div class="grow">${esc(e)}</div></div>`).join('')}
        </div>
        <p class="muted sm mt">Écrit dans l’onglet Calendrier : titre « SAISON ${esc((PLAN.name || '…').toUpperCase())} — ${esc(PLAN.label)} », toutes les étapes, statut et vainqueur (formules passées à ${esc(PLAN.label)}), étape en cours = 1.</p>
        <button class="btn big mt" id="pWrite" ${can && !errs.length && PLAN.name ? '' : 'disabled'}>Écrire le calendrier ${esc(PLAN.label)}</button>
        ${PLAN.name ? '' : '<p class="muted sm mt">Donne un nom à la saison.</p>'}</section>
    </div>`, () => {
    $$('[data-f]').forEach(inp => inp.onchange = () => { PLAN.rows[+inp.dataset.i][inp.dataset.f] = inp.value; route(); });
    $$('[data-mv]').forEach(b => b.onclick = () => { const i = +b.dataset.mv, j = i + +b.dataset.d, r = PLAN.rows; [r[i], r[j]] = [r[j], r[i]]; route(); });
    $$('[data-del]').forEach(b => b.onclick = () => { PLAN.rows.splice(+b.dataset.del, 1); route(); });
    const a = $('#pAdd'); if (a) a.onchange = () => { if (!a.value) return; const r = PLAN.row(a.value), at = PLAN.rows.findIndex(x => x.key === 'NMR'); PLAN.rows.splice(at < 0 ? PLAN.rows.length - 1 : at, 0, r); route(); };
    $('#pLabel').onchange = e => { PLAN.label = e.target.value.trim(); const nx = PLAN.rows.find(r => r.key === 'NEW'); if (nx && /^\d{4}\.\d$/.test(PLAN.label)) { const [y, k] = PLAN.label.split('.'); nx.event = CAT.NEW.event(`${+y + 1}.${k}`); } route(); };
    $('#pName').onchange = e => { PLAN.name = e.target.value.trim(); route(); };
    const w = $('#pWrite'); if (w) w.onclick = async () => {
      if (!w.classList.contains('sure')) { w.classList.add('sure'); w.textContent = 'Confirmer ? (remplace l’onglet Calendrier)'; return; }
      w.disabled = true; w.textContent = 'Écriture…';
      try {
        await api('/api/calendar/plan', { label: PLAN.label, name: PLAN.name, prev: season, rows: PLAN.rows.map(({ event, code, format, phase, desc }) => ({ event, code, format, phase, desc })) });
        PLAN = null; await load('/api/data'); toast('Calendrier écrit. Étape en cours : 1.'); location.hash = '#/orga';
      } catch (e) { toast('Échec : ' + e.message, true); w.disabled = false; w.classList.remove('sure'); w.textContent = 'Écrire le calendrier'; }
    };
  });
}

// ───────────── Nouveaux combattants : annonce puis licence ─────────────
const STATS_RE = /^\d+(?:[.,]\d+)?(?:\/\d+(?:[.,]\d+)?){4}$/;
const divTabs = () => (D.divisions || []).map(d => ({ title: `${d.league} Div ${d.div}`, league: d.league, n: d.rows.length }));
function arrivalLabel() {
  const s = (D.calendar.steps || []).find(x => stepType(x) === 'announce-new');
  return (/(\d{4}\.\d)/.exec(s?.event || '') || [])[1] || nextSeasonLabel();
}
let NEWS = null;
function newState(label) {
  const saved = (D.orga || []).find(o => o.id === orgaId('NEW', label));
  if (NEWS && NEWS.label === label) return NEWS;
  const det = Object.fromEntries((saved?.data?.fighters || []).map(f => [f.name, f]));
  const ann = (D.future || []).filter(f => f.Statut === 'Annoncé' && String(f["Saison d'arrivée"]) === label);
  const tabs = divTabs();
  const defTab = u => { const t = tabs.filter(x => x.league === u).sort((a, b) => b.title.localeCompare(a.title))[0]; return t ? t.title : ''; };
  NEWS = { label, done: saved?.status === 'Terminée', pending: [],
    list: ann.map(f => ({ name: f.Combattant, universe: f.Univers, stats: det[f.Combattant]?.stats || '', category: det[f.Combattant]?.category || '', tab: det[f.Combattant]?.tab || defTab(f.Univers) })) };
  return NEWS;
}
function newRowsTable(S, edit) {
  const tabs = divTabs();
  return `<table class="t plan"><thead><tr><th>Combattant</th><th>Univers</th><th>Stats (H/D/S/T/F)</th><th>Catégorie</th><th>Division</th></tr></thead><tbody>
    ${S.list.map((f, i) => `<tr><td><b>${esc(f.name)}</b>${S.pending.includes(f.name) ? ' <span class="tag gold">nouveau</span>' : ''}</td><td class="muted sm">${esc(f.universe)}</td>
      <td>${edit ? `<input data-nf="stats" data-i="${i}" value="${esc(f.stats)}" placeholder="10000/9/2/2/9" class="${f.stats && !STATS_RE.test(f.stats) ? 'bad' : ''}">` : esc(f.stats)}</td>
      <td>${edit ? `<input data-nf="category" data-i="${i}" value="${esc(f.category)}" placeholder="ex. Rapid Strong Punch">` : esc(f.category)}</td>
      <td>${edit ? `<select data-nf="tab" data-i="${i}"><option value="">—</option>${tabs.map(t => `<option ${t.title === f.tab ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select>` : esc(f.tab)}</td></tr>`).join('')}
    </tbody></table>`;
}
function divProjection(S) {
  const add = {}; for (const f of S.list) if (f.tab) add[f.tab] = (add[f.tab] || 0) + 1;
  return divTabs().filter(t => add[t.title]).map(t => { const n = t.n + add[t.title];
    return `<div class="li"><span class="tag ${n >= 15 ? 'gold' : ''}">${n}</span><div class="grow">${esc(t.title)} : ${t.n} + ${add[t.title]}<div class="sub">${n >= 15 ? 'Assez de monde pour ouvrir une nouvelle division si tu veux (onglet « … Div k » à créer).' : 'Reste en une division.'}</div></div></div>`; }).join('');
}
function bindNew(S) {
  $$('[data-nf]').forEach(el => el.onchange = () => { S.list[+el.dataset.i][el.dataset.nf] = el.value.trim(); route(); });
}
function announcePage(can) {
  const label = arrivalLabel(), S = newState(label), step = (D.calendar.steps || []).find(x => stepType(x) === 'announce-new');
  const pool = (D.future || []).filter(f => f.Statut === 'Prévu' && !S.list.some(x => x.name === f.Combattant));
  const byU = {}; for (const f of pool) (byU[f.Univers] = byU[f.Univers] || []).push(f.Combattant);
  const ready = S.list.filter(f => STATS_RE.test(f.stats) && f.category && f.tab).length;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Annonce des nouveaux combattants</div>
    <section class="hero"><div class="eyebrow">${step ? `Étape ${step.n} · ` : ''}Annonce · arrivée en ${esc(label)}</div><h1>Nouveaux combattants ${esc(label)}</h1>
      <div class="row"><span>${S.list.length} annoncés · ${ready}/${S.list.length} fiches complètes. Ils deviendront licenciés juste avant le PSP ${esc(label)}.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Annoncés pour ${esc(label)}</h2></div>
        ${S.list.length ? newRowsTable(S, !S.done) : '<p class="muted">Personne encore : ajoute des combattants « Prévu » depuis la liste à droite.</p>'}
        ${S.done ? '' : `<button class="btn big mt" id="nSave" ${can ? '' : 'disabled'}>Enregistrer l’annonce</button>
        ${step && +step.n === curStep() && (D.orga || []).some(x => x.id === orgaId('NEW', label)) ? `<button class="btn ghost mt" id="nNext">Annonce faite : étape suivante</button>` : ''}
        <p class="muted sm mt">Futurs licenciés : statut « Annoncé » et saison d’arrivée ${esc(label)} pour les nouveaux de la liste. Stats, catégorie et division sont gardées dans l’onglet Organisation jusqu’à la licence.</p>`}</section>
      <div>
        <section class="card"><div class="chead"><h2>Ajouter</h2><span class="muted sm">${pool.length} « Prévu »</span></div>
          <div class="fgrid"><label class="w4">Combattant prévu<select id="nAdd"><option value="">—</option>${Object.keys(byU).sort().map(u => `<optgroup label="${esc(u)}">${byU[u].map(n => `<option data-u="${esc(u)}">${esc(n)}</option>`).join('')}</optgroup>`).join('')}</select></label></div></section>
        <section class="card mt"><div class="chead"><h2>Divisions</h2></div><div class="list">${divProjection(S) || '<p class="muted sm">Choisis une division pour chacun.</p>'}</div></section>
      </div>
    </div>`, () => {
    bindNew(S);
    const a = $('#nAdd'); if (a) a.onchange = () => { const o = a.selectedOptions[0]; if (!o || !a.value) return; const u = o.dataset.u;
      const t = divTabs().filter(x => x.league === u).sort((x, y) => y.title.localeCompare(x.title))[0];
      S.list.push({ name: a.value, universe: u, stats: '', category: '', tab: t ? t.title : '' }); S.pending.push(a.value); route(); };
    const nx = $('#nNext'); if (nx) nx.onclick = async () => { nx.disabled = true; try { await api('/api/calendar/step', { step: curStep() + 1 }); await load('/api/data'); location.hash = '#/orga'; } catch (e) { toast('Échec : ' + e.message, true); nx.disabled = false; } };
    const b = $('#nSave'); if (b) b.onclick = async () => {
      b.disabled = true; b.textContent = 'Écriture…';
      try {
        await api('/api/new/save', { label, announce: S.pending, data: { label, fighters: S.list } });
        NEWS = null; await load('/api/data'); toast('Annonce enregistrée.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Enregistrer l’annonce'; }
    };
  });
}

// ───────────── PSP : licence des nouveaux + patch ─────────────
let PSPS = null;
function pspPage(can) {
  const season = D.meta.season, S = newState(season), done = (D.orga || []).find(o => o.id === orgaId('PSP', season));
  const step = (D.calendar.steps || []).find(x => stepType(x) === 'psp');
  const licensed = S.done || S.list.every(f => D.fBy.has(f.name));
  if (!PSPS || PSPS.season !== season) {
    const rows = (D.psp || []).filter(p => String(p.Saison) === season).map(p => ({ name: String(p.Combattant || '').trim(), type: p.Type || 'BUFF', before: p['Stats avant'] || (D.fBy.get(String(p.Combattant || '').trim())?.stats ? Object.values(D.fBy.get(String(p.Combattant || '').trim()).stats).join('/') : ''), after: p['Stats après'] || '', note: p.Note || '', fresh: false }));
    const patches = (D.psp || []).map(p => parseFloat(p.Patch)).filter(x => !isNaN(x));
    const patch = (D.psp || []).find(p => String(p.Saison) === season)?.Patch || String(Math.floor(Math.max(0, ...patches)) + 1);
    PSPS = { season, rows, patch };
  }
  const P = PSPS, ready = S.list.every(f => STATS_RE.test(f.stats) && f.category && f.tab);
  const bad = P.rows.filter(r => !D.fBy.has(r.name) && !S.list.some(f => f.name === r.name));
  const names = [...D.F.map(f => f.name)].sort();
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › PSP</div>
    <section class="hero"><div class="eyebrow">${step ? `Étape ${step.n} · ` : ''}Ouverture · ${esc(season)}</div><h1>PSP — Pre-Season Patch Note</h1>
      <div class="row"><span>${done ? `Patch ${esc(P.patch)} appliqué le ${esc(done.updated || '')}.` : `D’abord les nouveaux combattants deviennent licenciés, puis le patch ${esc(P.patch)} s’applique.`}</span></div></section>
    <section class="card"><div class="chead"><h2>1. Nouveaux licenciés ${esc(season)}</h2>${licensed && S.list.length ? '<span class="tag good">Fait</span>' : ''}</div>
      ${S.list.length ? newRowsTable(S, !licensed) : '<p class="muted">Aucun combattant annoncé pour cette saison.</p>'}
      ${!licensed && S.list.length ? `<p class="muted sm mt">Pour chacun : une ligne dans Général Ranking (formules recopiées, 1re saison, jamais patché), une place dans sa division (0 point), « Licencié » dans Futurs licenciés et +1 licencié pour son univers.</p>
        <button class="btn big mt" id="lGo" ${can && ready ? '' : 'disabled'}>Licencier ${S.list.length} combattants</button>${ready ? '' : '<span class="muted sm"> · il manque des stats, catégories ou divisions</span>'}` : ''}</section>
    <section class="card mt"><div class="chead"><h2>2. Patch ${esc(P.patch)}</h2><span class="muted sm">${P.rows.length} combattants · Historique PSP ${esc(season)}</span></div>
      <table class="t plan"><thead><tr><th>Combattant</th><th>Type</th><th>Stats avant</th><th>Stats après</th><th></th></tr></thead><tbody>
      ${P.rows.map((r, i) => `<tr><td><b>${esc(r.name)}</b>${r.fresh ? ' <span class="tag gold">ajout</span>' : ''}${!D.fBy.has(r.name) ? ' <span class="tag bad">pas licencié</span>' : ''}</td>
        <td>${done ? esc(r.type) : `<select data-pf="type" data-i="${i}">${['BUFF', 'NERF', 'REWORK'].map(t => `<option ${t === r.type ? 'selected' : ''}>${t}</option>`).join('')}</select>`}</td>
        <td class="muted sm">${esc(r.before || '')}</td>
        <td>${done ? esc(r.after) : `<input data-pf="after" data-i="${i}" value="${esc(r.after)}" placeholder="inchangées" class="${r.after && !STATS_RE.test(r.after) ? 'bad' : ''}">`}</td>
        <td>${done || !r.fresh ? '' : `<button class="btn ghost xs" data-pdel="${i}">✕</button>`}</td></tr>`).join('')}
      </tbody></table>
      ${done ? '' : `<div class="fgrid mt"><label class="w4">Ajouter un combattant au patch<select id="pAddF"><option value="">—</option>${names.filter(n => !P.rows.some(r => r.name === n)).map(n => `<option>${esc(n)}</option>`).join('')}</select></label></div>
      <p class="muted sm mt">Appliquer : les ajouts vont dans Historique PSP ; dans Général Ranking, Stats = stats après (si remplies), Dernier PSP = 0, Type PSP = type. ${bad.length ? `<b class="neg">${bad.length} combattant(s) pas encore licencié(s) : licencie d’abord.</b>` : ''}</p>
      <button class="btn big mt" id="pApply" ${can && licensed && !bad.length && P.rows.every(r => !r.after || STATS_RE.test(r.after)) ? '' : 'disabled'}>Appliquer le patch ${esc(P.patch)}</button>`}</section>`, () => {
    bindNew(S);
    $$('[data-pf]').forEach(el => el.onchange = () => { P.rows[+el.dataset.i][el.dataset.pf] = el.value.trim(); route(); });
    $$('[data-pdel]').forEach(b => b.onclick = () => { P.rows.splice(+b.dataset.pdel, 1); route(); });
    const a = $('#pAddF'); if (a) a.onchange = () => { if (!a.value) return; const f = D.fBy.get(a.value);
      P.rows.push({ name: a.value, type: 'BUFF', before: f?.stats ? Object.values(f.stats).join('/') : '', after: '', note: '', fresh: true }); route(); };
    const l = $('#lGo'); if (l) l.onclick = async () => {
      if (!l.classList.contains('sure')) { l.classList.add('sure'); l.textContent = 'Confirmer ? (Général Ranking, divisions, Futurs licenciés)'; return; }
      l.disabled = true; l.textContent = 'Écriture…';
      try { await api('/api/new/license', { label: season, fighters: S.list, data: { label: season, fighters: S.list } }); NEWS = null; await load('/api/data'); toast('Nouveaux combattants licenciés.'); route(); }
      catch (e) { toast('Échec : ' + e.message, true); l.disabled = false; l.classList.remove('sure'); l.textContent = 'Licencier'; }
    };
    const b = $('#pApply'); if (b) b.onclick = async () => {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = `Confirmer ? (${P.rows.length} combattants)`; return; }
      b.disabled = true; b.textContent = 'Écriture…';
      try {
        await api('/api/psp/apply', { label: season, patch: P.patch, items: P.rows.map(r => ({ name: r.name, type: r.type, after: r.after })),
          new_rows: P.rows.filter(r => r.fresh), data: { patch: P.patch, rows: P.rows }, advance_to: step && +step.n === curStep() ? curStep() + 1 : null });
        PSPS = null; await load('/api/data'); toast('Patch appliqué.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Appliquer le patch'; }
    };
  });
}


// Starting Cup : Play-In des nouveaux (BO3, tirage intégral) → 4 poules de 4 avec les qualifiés de l’Admiral Cup
let SC_DRAW = null;
function scInputs() {
  const season = D.meta.season, seasons = [...(D.meta.seasons || [])].sort(), prev = seasons.filter(s => s < season).pop();
  const nw = (D.orga || []).find(o => o.id === orgaId('NEW', season))?.data?.fighters?.map(f => f.name).filter(n => D.fBy.has(n));
  const news = nw?.length ? nw : D.F.filter(f => +f.seasons_uaf === 1).map(f => f.name);
  const ac = (D.orga || []).find(o => o.id === orgaId('AC', prev)), fin = (D.orga || []).find(o => o.id === orgaId('FIN', prev));
  const acq = (ac?.data?.r16 ? ac.data.r16.flat() : fin?.data?.ac_qualifiers || []).filter(n => D.fBy.has(n));
  return { news, acq, prev, src: ac ? `quarts de l’Admiral Cup ${prev}` : fin?.data?.ac_qualifiers?.length ? `mémorisés à la fin de saison ${prev}` : '' };
}
function newScPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const I = scInputs();
  if (!SC_DRAW || SC_DRAW.key !== season) SC_DRAW = { key: season, acq: [...I.acq], news: [...I.news], pairs: null };
  if (!SC_DRAW.pairs) SC_DRAW.pairs = playinDraw(SC_DRAW.news.map(n => ({ name: n, uni: D.fBy.get(n)?.universe, lvl: 0 }))) || [];
  const ok = SC_DRAW.news.length === 16 && SC_DRAW.acq.length === 8 && SC_DRAW.pairs.length === 8;
  const others = D.F.map(f => f.name).filter(x => !SC_DRAW.acq.includes(x) && !SC_DRAW.news.includes(x)).sort();
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · SC · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>Play-In en BO3 entre les ${SC_DRAW.news.length} nouveaux (tirage au sort, jamais deux du même univers), puis 4 poules de 4 : les ${SC_DRAW.pairs.length} vainqueurs + les 8 qualifiés de l’Admiral Cup. Chacun contre chacun, les 2 premiers en quarts (BO3).</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Play-In</h2><button class="btn ghost sm" id="scRedraw">Refaire le tirage</button></div>
        ${SC_DRAW.news.length === 16 ? '' : `<p class="neg sm" style="margin-bottom:8px">${SC_DRAW.news.length} nouveaux au lieu de 16 : complète ou retire (✕).</p>`}
        <div class="list">${SC_DRAW.pairs.map(([a, b], i) => `<div class="li"><span class="tag">${i + 1}</span><div class="grow">${fl(a)} <button class="btn ghost xs" data-rmn="${esc(a)}">✕</button> <span class="muted">vs</span> ${b ? `${fl(b)} <button class="btn ghost xs" data-rmn="${esc(b)}">✕</button>` : '<span class="muted">?</span>'}</div></div>`).join('')}</div>
        ${SC_DRAW.news.length < 16 ? `<div class="fgrid mt"><label class="w4">Ajouter un nouveau<select id="scAddN"><option value="">—</option>${others.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>` : ''}</section>
      <section class="card saisie"><div class="chead"><h2>Qualifiés de l’Admiral Cup</h2></div>
        <p class="muted sm" style="margin-bottom:8px">${I.src ? esc(I.src) : 'Pas trouvés automatiquement : ajoute-les.'} · ${SC_DRAW.acq.length}/8</p>
        <div class="list">${SC_DRAW.acq.map(x => `<div class="li"><div class="grow">${fl(x)}</div><button class="btn ghost xs" data-rmq="${esc(x)}">✕</button></div>`).join('')}</div>
        ${SC_DRAW.acq.length < 8 ? `<div class="fgrid mt"><label class="w4">Ajouter<select id="scAdd"><option value="">—</option>${others.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>` : ''}
        <div class="fgrid mt"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <button class="btn big mt" id="nCreate" ${can && ok ? '' : 'disabled'}>Créer la compétition</button></section>
    </div>`, () => {
    $('#scRedraw').onclick = () => { SC_DRAW.pairs = null; route(); };
    $$('[data-rmn]').forEach(b => b.onclick = () => { SC_DRAW.news = SC_DRAW.news.filter(x => x !== b.dataset.rmn); SC_DRAW.pairs = null; route(); });
    const an = $('#scAddN'); if (an) an.onchange = () => { if (an.value) { SC_DRAW.news.push(an.value); SC_DRAW.pairs = null; route(); } };
    $$('[data-rmq]').forEach(b => b.onclick = () => { SC_DRAW.acq = SC_DRAW.acq.filter(x => x !== b.dataset.rmq); route(); });
    const a = $('#scAdd'); if (a) a.onchange = () => { if (a.value) { SC_DRAW.acq.push(a.value); route(); } };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('SC', season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'pools', poolType: 'rr', season, comp: s.event, code: 'SC', step: n, arena: $('#nArena').value,
          playin: SC_DRAW.pairs.map(([x, y], i) => [x, y, `Play-In ${i + 1}`]), playoff: null, acq: SC_DRAW.acq, groups: {}, tours: 3, qual: 2, pairings: {}, koNames: koNames(8), r16: null } }, `${s.event} créée.`);
        SC_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}


// clôture d'une compétition par équipes : Palmarès (Équipe), Équipes (membres du vainqueur), BF et MVP individuels
function teamCloseCard(o, cfg, st, can) {
  const code = cfg.code, TL = cfg.teamLeague || {}, wl = TL[st.champion];
  const teamName = cfg.closed?.team || (cfg.team.duo ? `Duo ${members(st.champion).join(' & ')}` : wl ? `Team ${wl}` : `Team ${code} ${cfg.season}`);
  if (cfg.closed) {
    const c = cfg.closed;
    return `<section class="card mt next" style="border-left-color:var(--good)"><div class="chead"><h2>Compétition clôturée</h2><span class="muted sm">${esc(c.at || '')}</span></div>
      <div class="list"><div class="li"><span class="tag gold">Palmarès</span><div class="grow">${esc(c.team)}<div class="sub">${tName(st.champion)}</div></div></div>
      <div class="li"><span class="tag">BF</span><div class="grow">${fl(c.bf[0])} vs ${fl(c.bf[1])}<div class="sub">${esc(c.bf[2] || '')}</div></div></div>
      <div class="li"><span class="tag good">MVP</span><div class="grow">${fl(c.mvp[0])}<div class="sub">${esc(c.mvp[1] || '')}</div></div></div></div></section>`;
  }
  const champ = members(st.champion), all = [...new Set(st.fs.flatMap(f => [...members(f.a), ...members(f.b)]))].sort();
  const fs = st.fs.filter(f => f.winner).sort((a, b) => st.KO.indexOf(b.phase) - st.KO.indexOf(a.phase));
  const opt = (l, sel) => l.map(n => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const f0 = fs[0];
  return `<section class="card mt next" id="closeCard"><div class="chead"><h2>Clôturer la compétition</h2></div>
    <p class="muted sm" style="margin-bottom:12px">Palmarès au nom de l’équipe (type Équipe, univers Mixte), ses membres dans l’onglet Équipes (ils comptent le titre), puis le combat de la compétition et le MVP, combattant par combattant.</p>
    <div class="fgrid">
      <label class="w2">Nom de l’équipe<input id="tName" value="${esc(teamName)}"></label>
      <label class="w2">${code === 'CCC' ? 'Capitaine' : 'Leader'}<select id="tLead">${opt(champ, TL[st.champion] ? champ[0] : champ[champ.length - 1])}</select></label>
      <label class="w4">Membres<input value="${esc(champ.join(', '))}" disabled></label>
      <label class="w4">Combat de la compétition : affiche<select id="tBFf">${fs.map(f => `<option value="${f.i}">${esc(f.phase)} · ${esc(members(f.a).join(', '))} vs ${esc(members(f.b).join(', '))} · ${esc(f.score || '')}</option>`).join('')}</select></label>
      <label class="w2">Vainqueur du duel<select id="tBFa">${f0 ? opt(members(f0.winner)) : ''}</select></label>
      <label class="w2">Perdant du duel<select id="tBFb">${f0 ? opt(members(f0.winner === f0.a ? f0.b : f0.a)) : ''}</select></label>
      <label class="w4">Note du combat<input id="cBFNote" value="${f0 ? esc(f0.phase) : ''}"></label>
      <label class="w2">MVP<select id="cMVP">${opt(champ)}<option disabled>──────────</option>${opt(all.filter(n => !champ.includes(n)))}</select></label>
      <label class="w2">Note du MVP<input id="cMVPNote" placeholder="facultatif"></label>
      <label class="w4">Note du palmarès<input id="cPalNote" placeholder="facultatif"></label>
    </div>
    <div style="margin-top:14px"><button class="btn big" id="doClose" ${can ? '' : 'disabled'}>Inscrire au Palmarès, aux Équipes et aux Récompenses</button></div></section>`;
}
function bindTeamClose(o, cfg, st) {
  const ff = $('#tBFf');
  ff.onchange = () => { const f = D.fByI.get(+ff.value); if (!f) return;
    $('#tBFa').innerHTML = members(f.winner).map(n => `<option>${esc(n)}</option>`).join('');
    $('#tBFb').innerHTML = members(f.winner === f.a ? f.b : f.a).map(n => `<option>${esc(n)}</option>`).join('');
    $('#cBFNote').value = f.phase; };
  $('#doClose').onclick = async () => {
    const b = $('#doClose');
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer l’inscription ?'; return; }
    b.disabled = true; b.textContent = 'Inscription…';
    const name = $('#tName').value.trim() || `Team ${cfg.code} ${cfg.season}`, lead = $('#tLead').value, champ = members(st.champion);
    const TL = cfg.teamLeague || {};
    const fin = st.rounds[st.KO.length - 1][0], finalist = fin.fight.winner === fin.a ? fin.b : fin.a;
    const closed = { at: new Date().toLocaleString('fr-FR'), team: name, winner: st.champion, finalist,
      bf: [$('#tBFa').value, $('#tBFb').value, $('#cBFNote').value.trim()], mvp: [$('#cMVP').value, $('#cMVPNote').value.trim()] };
    const stepOf = (D.calendar.steps || []).find(x => x.code === cfg.code);
    try {
      await api('/api/orga/close', { id: o.id, season: o.season, comp: o.comp, data: { ...cfg, closed },
        advance_to: stepOf && +stepOf.n === curStep() ? curStep() + 1 : null,
        palmares: [cfg.season, cfg.code, cfg.comp, cfg.team.pal || 'Équipe', name, TL[finalist] ? (SHORT_LEAGUE[TL[finalist]] || TL[finalist]) : '', TL[st.champion] ? (UNIV_SHEET[TL[st.champion]] || TL[st.champion]) : 'Mixte', $('#cPalNote').value.trim(), '0'],
        selection: cfg.teamLeague ? { code: cfg.code, season: cfg.season, results: crossResults(cfg, st) } : null,
        rewards: [[cfg.season, 'BF', 'Combat de la Compétition', cfg.comp, closed.bf[0], closed.bf[1], closed.bf[2], '0'],
          [cfg.season, 'MVP', 'Meilleur Combattant de la Compétition', cfg.comp, closed.mvp[0], '', closed.mvp[1], '0']],
        teams: champ.map(n => [cfg.season, cfg.code, cfg.comp, name, n, 'Oui', n === lead ? (cfg.code === 'CCC' ? 'Capitaine' : 'Leader') : '', '0']) });
      await load('/api/data'); toast(`${name} : inscrit au palmarès.`); route();
    } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Inscrire'; }
  };
}

// Inter Gang Cup : 16 équipes de 3 d’univers différents (chapeaux par rang), ordre de passage fixé, tableau des 8es
const TEAM_COMPS = { IGC: { size: 3, teams: 16 } };
let TEAM_DRAW = null;
function drawTeams(list, nT, size) {
  const pots = Array.from({ length: size }, (_, k) => list.slice(k * nT, (k + 1) * nT));
  for (let tries = 0; tries < 400; tries++) {
    const teams = shuffle(pots[0]).map(n => [n]); let ok = true;
    for (let k = 1; k < size && ok; k++) {
      const pot = shuffle(pots[k]);
      for (const t of teams) {
        const us = new Set(t.map(n => D.fBy.get(n)?.universe));
        const i = pot.findIndex(n => !us.has(D.fBy.get(n)?.universe));
        if (i < 0) { ok = false; break; }
        t.push(pot.splice(i, 1)[0]);
      }
    }
    if (ok) return teams.map(t => [...t].reverse());   // ordre de passage : le moins bien classé ouvre, le leader finit
  }
  return null;
}
function newTeamPage(s, n, can) {
  const season = D.meta.season, P = TEAM_COMPS[s.code], arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const list = [...D.F].filter(f => typeof f.rank === 'number').sort((a, b) => a.rank - b.rank).slice(0, P.teams * P.size).map(f => f.name);
  if (!TEAM_DRAW || TEAM_DRAW.key !== s.code + season) TEAM_DRAW = { key: s.code + season, teams: drawTeams(list, P.teams, P.size) };
  const T = TEAM_DRAW.teams;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · ${esc(s.code)} · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>Les ${list.length} premiers du classement réel en ${P.teams} équipes de ${P.size} : un combattant par chapeau (places 1–${P.teams}, ${P.teams + 1}–${2 * P.teams}…), jamais deux du même univers. Ordre de passage fixé d’avance (▲▼). Chaque affiche se joue jusqu’à élimination de toute une équipe : le score est le nombre d’adversaires éliminés (ex. ${P.size}/1).</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Équipes</h2><button class="btn ghost sm" id="tRedraw">Refaire le tirage</button></div>
        ${T ? `<div class="grid g4">${T.map((t, i) => `<div class="brc"><h3>Équipe ${i + 1}</h3><ol style="columns:1">${t.map((m, j) => `<li>${fl(m)} <span class="muted sm">#${D.fBy.get(m)?.rank}</span> <button class="btn ghost xs" data-up="${i}" data-j="${j}" ${j ? '' : 'disabled'}>▲</button></li>`).join('')}</ol></div>`).join('')}</div>`
          : '<p class="neg">Tirage impossible avec la contrainte d’univers : refais-le.</p>'}</section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <p class="muted sm mt">Tableau des 8es tiré au sort après la création. Le titre est inscrit au nom de l’équipe, et ses ${P.size} membres dans l’onglet Équipes.</p>
        <button class="btn big mt" id="nCreate" ${can && T ? '' : 'disabled'}>Créer la compétition</button></section>
    </div>`, () => {
    $('#tRedraw').onclick = () => { TEAM_DRAW = null; route(); };
    $$('[data-up]').forEach(b => b.onclick = () => { const t = T[+b.dataset.up], j = +b.dataset.j; [t[j - 1], t[j]] = [t[j], t[j - 1]]; route(); });
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId(s.code, season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'ko', season, comp: s.event, code: s.code, step: n, arena: $('#nArena').value,
          team: { size: P.size }, participants: T.map(t => t.join(' / ')), groups: {}, koNames: koNames(P.teams), r16: null } }, `${s.event} créée.`);
        TEAM_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}

// ───────────── League Phase ─────────────
// ≥ 8 combattants : chacun rencontre les autres une fois ; moins : aller-retour. 3/1/0, départage au temps (diff = 60 − minutes).
// Places UAF : 56 au prorata de la taille des ligues (plus forts restes, égalités départagées par le palmarès de l’univers)
// + 8 bonus : l’univers de chaque finaliste UAF, RC, PC et USF de la saison précédente.
const LP_MOVES = 5;
function lpShort(league, div) {
  for (const f of D.fights) { const m = /^(.*) League Div (\d)$/.exec(f.comp || ''); if (!m || +m[2] !== div) continue;
    if (D.fBy.get(f.a)?.universe === league || D.fBy.get(f.b)?.universe === league) return `${m[1]} League Div ${div}`; }
  return `${league} League Div ${div}`;
}
function lpRounds(names) {
  const base = roundRobin(shuffle(names));
  return names.length >= 8 ? base : [...base, ...base.map(r => r.map(([a, b]) => [b, a]))];
}
function lpStandings(dv, fs) {
  const rows = Object.fromEntries(dv.names.map(n => [n, { name: n, pts: 0, diff: 0, w: 0, d: 0, l: 0, j: 0, res: {} }]));
  for (const f of fs.filter(f => f.comp === dv.comp && /^J\d+$/.test(f.phase || ''))) {
    const A = rows[f.a], B = rows[f.b]; if (!A || !B) continue;
    A.j++; B.j++;
    if (f.draw) { A.d++; B.d++; A.pts++; B.pts++; continue; }
    const W = f.winner === f.a ? A : B, L = W === A ? B : A, t = minutes(f.score), gap = t != null ? 60 - t : 0;
    W.w++; L.l++; W.pts += 3; W.diff += gap; L.diff -= gap; W.res[L.name] = (W.res[L.name] || 0) + 1;
  }
  const rk = n => D.fBy.get(n)?.rank || 999;
  return Object.values(rows).sort((x, y) => y.pts - x.pts || y.diff - x.diff || (y.res[x.name] || 0) - (x.res[y.name] || 0) || rk(x.name) - rk(y.name));
}
function lpPlaces(cfg) {
  const leagues = [...new Set(cfg.divisions.map(d => d.league))];
  const size = Object.fromEntries(leagues.map(l => [l, cfg.divisions.filter(d => d.league === l).reduce((s, d) => s + d.names.length, 0)]));
  const total = Object.values(size).reduce((a, b) => a + b, 0) || 1;
  const troph = l => +((D.universes || []).find(u => u.Nom === l)?.['Palmarès UAF'] || 0);
  const quota = Object.fromEntries(leagues.map(l => [l, 56 * size[l] / total]));
  const base = Object.fromEntries(leagues.map(l => [l, Math.floor(quota[l])]));
  let left = 56 - Object.values(base).reduce((a, b) => a + b, 0);
  const byRest = [...leagues].sort((a, b) => (quota[b] - Math.floor(quota[b])) - (quota[a] - Math.floor(quota[a])) || troph(b) - troph(a));
  for (const l of byRest) { if (left <= 0) break; base[l]++; left--; }
  const seasons = [...(D.meta.seasons || [])].sort(), prev = seasons.filter(s => s < cfg.season).pop();
  const bonus = Object.fromEntries(leagues.map(l => [l, 0])), bonusWhy = [];
  for (const c of ['UAF', 'RC', 'PC', 'USF']) {
    const p = D.palmares.find(x => String(x.Saison) === prev && x.Code === c); if (!p) continue;
    for (const n of [p.winner, p.Finaliste]) { const u = D.fBy.get(n)?.universe; if (u in bonus) { bonus[u]++; bonusWhy.push(`${c} : ${n} (${u})`); } }
  }
  const places = Object.fromEntries(leagues.map(l => [l, Math.min(size[l], base[l] + bonus[l])]));
  // bonus introuvables (finaliste absent) : places redistribuées au prorata, toujours par plus forts restes
  let miss = Math.min(64, Object.values(size).reduce((a, b) => a + b, 0)) - Object.values(places).reduce((a, b) => a + b, 0), extra = Object.fromEntries(leagues.map(l => [l, 0]));
  const q64 = Object.fromEntries(leagues.map(l => [l, 64 * size[l] / total]));
  while (miss > 0) {
    const l = [...leagues].filter(x => places[x] < size[x]).sort((a, b) => (q64[b] - places[b]) - (q64[a] - places[a]) || troph(b) - troph(a))[0];
    if (!l) break; places[l]++; extra[l]++; miss--;
  }
  return { leagues, size, quota, base, bonus, bonusWhy, places, prev, troph, extra };
}
function lpState(cfg) {
  const fs = D.fights.filter(f => f.season === cfg.season && /League Div \d$/.test(f.comp || ''));
  const divs = cfg.divisions.map(dv => {
    const table = lpStandings(dv, fs);
    const rounds = dv.rounds.map((r, k) => r.map(([a, b]) => ({ phase: `J${k + 1}`, a, b, fight: fs.find(f => f.comp === dv.comp && f.phase === `J${k + 1}` && pairKey(f.a, f.b) === pairKey(a, b)) })));
    const cur = rounds.findIndex(r => r.some(m => !m.fight));
    return { ...dv, table, rounds, cur, done: cur < 0 };
  });
  const P = lpPlaces(cfg), qual = {};
  for (const l of P.leagues) qual[l] = divs.filter(d => d.league === l).sort((a, b) => a.div - b.div).flatMap(d => d.table.map(r => r.name)).slice(0, P.places[l]);
  return { divs, P, qual, done: divs.every(d => d.done), played: divs.reduce((s, d) => s + d.rounds.flat().filter(m => m.fight).length, 0), total: divs.reduce((s, d) => s + d.rounds.flat().length, 0) };
}
function lpTag(st, dv, i) {
  const nDiv = st.divs.filter(d => d.league === dv.league).length, n = dv.table.length, name = dv.table[i].name;
  const t = [];
  if (dv.div === 1 && i === 0) t.push('<span class="tag gold">Champion</span>');
  if (st.qual[dv.league].includes(name)) t.push('<span class="tag good">UAF</span>');
  if (dv.div > 1 && i < LP_MOVES) t.push('<span class="tag pos">▲</span>');
  if (dv.div < nDiv && i >= n - LP_MOVES) t.push('<span class="tag bad">▼</span>');
  return t.join(' ');
}

let LP_NEW = null;
function newLpPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom);
  if (!LP_NEW || LP_NEW.key !== season) {
    const used = new Set();
    const pick = () => { const a = [...(D.arenas || [])].sort((x, y) => (+x["Nombre d'utilisation"] || 0) - (+y["Nombre d'utilisation"] || 0)).map(a => a.Nom).find(x => !used.has(x)) || arenas[0]; used.add(a); return a; };
    const leagues = [...new Set((D.divisions || []).map(d => d.league))];
    const arenaOf = Object.fromEntries(leagues.map(l => [l, pick()]));
    LP_NEW = { key: season, divisions: (D.divisions || []).map(d => { const names = d.rows.map(r => r.name); return { league: d.league, div: d.div, title: `${d.league} Div ${d.div}`, comp: lpShort(d.league, d.div), names, rounds: lpRounds(names), arena: arenaOf[d.league] }; }) };
  }
  const cfg = { season, divisions: LP_NEW.divisions }, P = lpPlaces(cfg);
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · LP · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>${LP_NEW.divisions.length} divisions. À partir de 8 combattants, chacun rencontre les autres une fois ; en dessous, aller-retour. Un combat par affiche (3/1/0), départage au temps.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Divisions</h2><button class="btn ghost sm" id="lpRedraw">Refaire les calendriers</button></div>
        <table class="t"><thead><tr><th>Division</th><th>Compétition (Historique)</th><th class="n">Combattants</th><th class="n">Journées</th><th>Format</th><th>Arène</th></tr></thead><tbody>
        ${LP_NEW.divisions.map((d, i) => `<tr><td><b>${esc(d.title)}</b></td><td class="muted sm">${esc(d.comp)}</td><td class="n">${d.names.length}</td><td class="n">${d.rounds.length}</td><td class="sm">${d.names.length >= 8 ? 'une rencontre' : 'aller-retour'}</td>
          <td><select style="max-width:170px" data-lpa="${i}">${arenas.map(a => `<option ${a === d.arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></section>
      <section class="card saisie"><div class="chead"><h2>Places UAF</h2><span class="muted sm">64</span></div>
        <table class="t"><thead><tr><th>Ligue</th><th class="n">Taille</th><th class="n">Prorata</th><th class="n">Bonus</th><th class="n">Places</th></tr></thead><tbody>
        ${P.leagues.map(l => `<tr><td>${esc(l)}</td><td class="n">${P.size[l]}</td><td class="n">${P.base[l]} <span class="muted sm">(${P.quota[l].toFixed(2)})</span></td><td class="n">${P.bonus[l] || ''}${P.extra[l] ? ` <span class="muted sm">+${P.extra[l]}</span>` : ''}</td><td class="n"><b>${P.places[l]}</b></td></tr>`).join('')}
        <tr><td><b>Total</b></td><td class="n">${Object.values(P.size).reduce((a, b) => a + b, 0)}</td><td class="n">56</td><td class="n">${Object.values(P.bonus).reduce((a, b) => a + b, 0)}</td><td class="n"><b>${Object.values(P.places).reduce((a, b) => a + b, 0)}</b></td></tr></tbody></table>
        <p class="muted sm mt">Bonus (finalistes ${esc(P.prev || '')}) : ${P.bonusWhy.length ? P.bonusWhy.map(esc).join(' · ') : 'aucun trouvé'}. ${Object.values(P.extra).some(Boolean) ? ' Bonus manquants (finaliste introuvable ou déjà compté) redistribués au prorata (petit +).' : ''} Les places vont dans l’ordre : Div 1 du 1er au dernier, puis Div 2…</p>
        <button class="btn big mt" id="nCreate" ${can ? '' : 'disabled'}>Créer la League Phase</button></section>
    </div>`, () => {
    $('#lpRedraw').onclick = () => { LP_NEW = null; route(); };
    $$('[data-lpa]').forEach(s2 => s2.onchange = () => { LP_NEW.divisions[+s2.dataset.lpa].arena = s2.value; });
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('LP', season);
      try { await saveCfg({ id, season, comp: s.event, data: { format: 'lp', season, comp: s.event, code: 'LP', step: n, divisions: LP_NEW.divisions } }, 'League Phase créée.'); LP_NEW = null; location.hash = `#/orga/${enc(id)}`; }
      catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la League Phase'; }
    };
  });
}

function lpPage(o, can, tab) {
  const cfg = o.data, st = lpState(cfg), leagues = st.P.leagues, L = leagues.includes(tab) ? tab : leagues[0];
  const divs = st.divs.filter(d => d.league === L);
  const pend = divs.flatMap(d => (d.cur >= 0 ? d.rounds[d.cur].filter(m => !m.fight).map(m => ({ ...m, comp: d.comp, arena: d.arena, title: d.title })) : []));
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › League Phase ${esc(o.season)}</div>
    <section class="hero"><div class="eyebrow">League Phase · ${esc(o.season)}</div><h1>${st.done ? 'Terminée' : 'En cours'}</h1>
      <div class="row"><span>${st.played} / ${st.total} combats joués · 64 places UAF</span></div></section>
    <div class="tabs">${leagues.map(l => { const ds = st.divs.filter(d => d.league === l), p = ds.reduce((s, d) => s + d.rounds.flat().filter(m => m.fight).length, 0), t = ds.reduce((s, d) => s + d.rounds.flat().length, 0);
      return `<a href="#/orga/${enc(o.id)}/${enc(l)}" class="tabl ${l === L ? 'on' : ''}">${esc(l)} <span class="muted sm">${p}/${t}</span></a>`; }).join('')}</div>
    <div class="grid g-12 ast">
      <div>${divs.map(d => `<section class="card" style="margin-bottom:16px"><div class="chead"><h2>${esc(d.title)}</h2><span class="muted sm">${d.done ? 'terminée' : `J${d.cur + 1} / ${d.rounds.length}`} · ${esc(d.arena || '')}</span></div>
        <table class="t pool"><thead><tr><th>#</th><th>Combattant</th><th class="n">J</th><th class="n">Pts</th><th class="n">Diff</th><th class="n">V-N-D</th><th></th></tr></thead><tbody>
        ${d.table.map((r, i) => `<tr><td>${i + 1}</td><td><div class="who">${av(r.name, 22)}${fl(r.name)}</div></td><td class="n">${r.j}</td><td class="n"><b>${r.pts}</b></td><td class="n">${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="n">${wdl(r.w, r.d, r.l)}</td><td>${lpTag(st, d, i)}</td></tr>`).join('')}
        </tbody></table>${pastRounds(d.rounds.map((ms, k) => ({ t: `J${k + 1}`, ms })).filter(r => r.ms.some(m => m.fight)))}</section>`).join('')}</div>
      <div>
        ${pend.length ? `<section class="card"><div class="chead"><h2>À jouer</h2></div><div class="matches" id="mlist">${pend.map(m => `${matchRow({ ...m, lab: `${m.title} · ${m.phase}` }, 'pool', can).replace('<div class="match', `<div data-comp="${esc(m.comp)}" data-arena="${esc(m.arena || '')}" class="match`)}`).join('')}</div>
          <p class="muted sm mt">Un combat par affiche : vainqueur ou nul, et la durée (diff = 60 − minutes). La journée suivante s’affiche quand celle-ci est complète.</p></section>` : ''}
        <section class="card ${pend.length ? 'mt' : ''}"><div class="chead"><h2>Qualifiés UAF · ${esc(L)}</h2><span class="tag">${st.P.places[L]}</span></div>
          <p class="muted sm">${st.P.base[L]} au prorata${st.P.bonus[L] ? ` + ${st.P.bonus[L]} bonus` : ''} · ${st.done ? 'définitif' : 'provisoire'}</p>
          <ol class="mv">${st.qual[L].map(n => `<li>${fl(n)}</li>`).join('')}</ol></section>
      </div>
    </div>
    ${st.done ? lpCloseCard(o, cfg, st, can) : ''}`, () => {
    const ml = $('#mlist');
    if (ml) ml.addEventListener('click', async e => {
      const seg = e.target.closest('.seg button');
      if (seg) { $$('button', seg.parentNode).forEach(b => b.classList.toggle('on', b === seg)); return; }
      const go = e.target.closest('.go'); if (!go) return;
      const box = go.closest('.match'), r = box.querySelector('.mres');
      const result = r.querySelector('.seg .on')?.dataset.v, mn = r.querySelector('.mmin').value;
      if (!result) return toast('Choisis le vainqueur (ou nul).', true);
      go.disabled = true; go.textContent = '…';
      try {
        await api('/api/fights/add', { season: cfg.season, comp: box.dataset.comp, phase: box.dataset.phase, date: today(), a: box.dataset.a, b: box.dataset.b, result, score: mn ? `${+mn}m` : '', arena: box.dataset.arena, note: '' });
        await load('/api/data'); toast(`Résultat enregistré : ${box.dataset.a} vs ${box.dataset.b}`); route();
      } catch (err) { toast('Échec : ' + err.message, true); go.disabled = false; go.textContent = 'OK'; }
    });
    bindLpClose(o, cfg, st);
  });
}
function lpCloseCard(o, cfg, st, can) {
  if (cfg.closed) return `<section class="card mt next" style="border-left-color:var(--good)"><div class="chead"><h2>League Phase clôturée</h2><span class="muted sm">${esc(cfg.closed.at || '')}</span></div>
    <p class="muted">${cfg.closed.leagues.map(x => `${esc(x.league)} : ${fl(x.champion)}`).join(' · ')}</p></section>`;
  const rows = st.P.leagues.map(l => {
    const ds = st.divs.filter(d => d.league === l).sort((a, b) => a.div - b.div), d1 = ds[0];
    const fs = D.fights.filter(f => f.season === cfg.season && ds.some(d => d.comp === f.comp) && f.winner && !f.draw);
    const pw = f => { const W = D.fBy.get(f.winner), Lo = D.fBy.get(f.winner === f.a ? f.b : f.a); return W && Lo ? proba(W, Lo).p : 0.5; };
    const surprise = [...fs].sort((a, b) => pw(a) - pw(b))[0];
    return { l, ds, d1, fs, surprise };
  });
  return `<section class="card mt next" id="lpClose"><div class="chead"><h2>Clôturer la League Phase</h2></div>
    <p class="muted sm" style="margin-bottom:10px">Pour chaque ligue : une ligne Palmarès (champion de Div 1, finaliste = 2e), le combat de la compétition et le MVP dans Récompenses, une ligne Historique ligues (podium, ${LP_MOVES} montées / descentes, qualifiés UAF en note) ; les onglets de division prennent le classement final.</p>
    <table class="t"><thead><tr><th>Ligue</th><th>Champion</th><th>Combat de la compétition</th><th>MVP</th></tr></thead><tbody>
    ${rows.map((x, i) => `<tr><td><b>${esc(x.l)}</b></td><td>${fl(x.d1.table[0].name)}</td>
      <td><select data-lbf="${i}">${x.fs.map(f => `<option value="${f.i}" ${f === x.surprise ? 'selected' : ''}>${esc(f.winner)} bat ${esc(f.winner === f.a ? f.b : f.a)} · ${esc(f.phase)}${f.score ? ' · ' + esc(f.score) : ''}</option>`).join('')}</select></td>
      <td><select data-lmvp="${i}">${x.ds.flatMap(d => d.table.map(r => r.name)).map(n => `<option>${esc(n)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
    <button class="btn big mt" id="lpGo" ${can ? '' : 'disabled'}>Clôturer la League Phase</button></section>`;
}
function bindLpClose(o, cfg, st) {
  const b = $('#lpGo'); if (!b) return;
  b.onclick = async () => {
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer ? (Palmarès, Récompenses, Historique ligues, divisions)'; return; }
    b.disabled = true; b.textContent = 'Écriture…';
    const pal = [], rew = [], hist = [], tabs = {}, closed = { at: new Date().toLocaleString('fr-FR'), leagues: [] };
    st.P.leagues.forEach((l, i) => {
      const ds = st.divs.filter(d => d.league === l).sort((a, b2) => a.div - b2.div), t1 = ds[0].table.map(r => r.name);
      const lname = ds[0].comp.replace(/ Div \d$/, '');
      const uni = UNIV_SHEET[l] || l;
      pal.push([cfg.season, 'LP', lname, 'Individuelle', t1[0], t1[1] || '', uni, '', '0']);
      const f = D.fByI.get(+$(`[data-lbf="${i}"]`).value);
      if (f) rew.push([cfg.season, 'BF', 'Combat de la Compétition', lname, f.winner, f.winner === f.a ? f.b : f.a, f.phase, '0']);
      rew.push([cfg.season, 'MVP', 'Meilleur Combattant de la Compétition', lname, $(`[data-lmvp="${i}"]`).value, '', '', '0']);
      const tb = k => ds.find(d => d.div === k)?.table.map(r => r.name) || [];
      const down = k => (ds.some(d => d.div === k + 1) ? tb(k).slice(-LP_MOVES) : []), up = k => (k > 1 ? tb(k).slice(0, LP_MOVES) : []);
      hist.push([cfg.season, l, t1[0], t1[1] || '', t1[2] || '', down(1).join(', '), up(2).join(', '), down(2).join(', '), up(3).join(', '), `Qualifiés UAF : ${st.qual[l].join(', ')}`]);
      for (const d of ds) tabs[d.title] = d.table.map(r => [r.name, r.pts]);
      closed.leagues.push({ league: l, champion: t1[0] });
    });
    closed.qualifiers = st.qual;
    const stepOf = (D.calendar.steps || []).find(x => x.code === 'LP');
    try {
      await api('/api/lp/close', { id: o.id, season: o.season, palmares: pal, rewards: rew, hist, tabs, data: { ...cfg, closed }, advance_to: stepOf && +stepOf.n === curStep() ? curStep() + 1 : null });
      await load('/api/data'); toast('League Phase clôturée.'); route();
    } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Clôturer la League Phase'; }
  };
}


// Play-In : jamais deux combattants du même univers ; on oppose des niveaux proches.
// lvl = place relative dans sa ligue (0 = le meilleur qualifié, 1 = le dernier). Parmi 400 tirages au hasard
// qui respectent la contrainte, on garde celui où les écarts de niveau sont les plus petits.
function playinDraw(entries) {
  let best = null, bestCost = Infinity;
  for (let t = 0; t < 400; t++) {
    const pool = shuffle(entries).sort((a, b) => a.lvl - b.lvl + (Math.random() - 0.5) * 0.04), pairs = [];
    let ok = true, cost = 0;
    while (pool.length) {
      const x = pool.shift();
      const cand = pool.map((y, i) => ({ y, i })).filter(c => c.y.uni !== x.uni).sort((a, b) => Math.abs(a.y.lvl - x.lvl) - Math.abs(b.y.lvl - x.lvl));
      if (!cand.length) { ok = false; break; }
      const k = cand[Math.random() < 0.8 || cand.length < 2 ? 0 : 1];
      pool.splice(k.i, 1); pairs.push([x.name, k.y.name]); cost += (k.y.lvl - x.lvl) ** 2;
    }
    if (ok && cost < bestCost) { best = shuffle(pairs); bestCost = cost; }
  }
  return best;
}

// UAF : les 64 qualifiés de la League Phase → Play-In (BO3) → 4 poules suisses de 8 → play-off → 8es
let UAF_DRAW = null;
function uafEntries(season) {
  const lp = (D.orga || []).find(o => o.id === orgaId('LP', season));
  const q = lp?.data?.closed?.qualifiers || (lp ? lpState(lp.data).qual : null);
  if (!q) return null;
  return Object.entries(q).flatMap(([l, names]) => names.map((n, i) => ({ name: n, uni: l, lvl: names.length > 1 ? i / (names.length - 1) : 0, pos: i + 1, of: names.length })));
}
function newUafPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const E = uafEntries(season), udp = (D.calendar.steps || []).some(x => x.code === 'UDP');
  if (!E) return setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>${head('Ultime Anime Fight', 'La League Phase de la saison n’est pas encore dans le viewer : crée-la et termine-la d’abord, ou reprends une UAF déjà commencée depuis le Calendrier.')}`);
  if (!UAF_DRAW || UAF_DRAW.key !== season) UAF_DRAW = { key: season, pairs: playinDraw(E) };
  const by = Object.fromEntries(E.map(e => [e.name, e])), P = UAF_DRAW.pairs;
  const who = x => `${fl(x)} <span class="muted sm">${esc(by[x].uni)} ${by[x].pos}e/${by[x].of}</span>`;
  const gap = P ? (P.reduce((s2, [a, b]) => s2 + Math.abs(by[a].lvl - by[b].lvl), 0) / P.length) : 0;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · UAF · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>${E.length} qualifiés de la League Phase. Play-In en BO3 : jamais deux combattants du même univers, et des niveaux proches (place relative dans sa ligue : le 1er de One Piece croise plutôt un 1er ou 2e d’une autre ligue). ${udp ? 'Les perdants vont en Ultimate Dark Path.' : 'Pas d’Ultimate Dark Path cette saison : une défaite en Play-In élimine.'} Ensuite 4 poules suisses de 8 (4 tours), play-off croisés, 8es.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Play-In</h2><button class="btn ghost sm" id="uRedraw">Refaire le tirage</button></div>
        ${P ? `<p class="muted sm" style="margin-bottom:8px">Écart moyen de niveau : ${(100 * gap).toFixed(0)} % de la liste d’une ligue.</p>
        <div class="list">${P.map(([a, b], i) => `<div class="li"><span class="tag">${i + 1}</span><div class="grow">${who(a)} <span class="muted">vs</span> ${who(b)}</div></div>`).join('')}</div>` : '<p class="neg">Tirage impossible avec la contrainte d’univers.</p>'}</section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <button class="btn big mt" id="nCreate" ${can && P ? '' : 'disabled'}>Créer l’UAF</button></section>
    </div>`, () => {
    $('#uRedraw').onclick = () => { UAF_DRAW = null; route(); };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('UAF', season);
      try {
        await saveCfg({ id, season, comp: 'Ultime Anime Fight', data: { format: 'uaf', season, comp: 'Ultime Anime Fight', code: 'UAF', step: n, arena: $('#nArena').value, tours: 4,
          udp, playin: P.map(([x, y], i) => [x, y, `Play-In ${i + 1}`]), groups: {}, pairings: {}, playoff: null, r16: null } }, 'UAF créée.');
        UAF_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer l’UAF'; }
    };
  });
}

// ───────────── Sélections (CDC / CCC) puis coupes Crossverse ─────────────
// Le leader d’une ligue = son combattant le mieux classé. CDC : il choisit son partenaire. CCC : capitaine + 9 membres, ordre de passage fixé.
const CROSS = { CDC: { size: 2, name: 'Crossverse Dual Cup', roles: ['Leader', 'Partenaire'], pal: 'Duo' },
                CCC: { size: 10, name: 'Crossverse Clash Cup', roles: ['Capitaine', ...Array.from({ length: 9 }, (_, i) => `Membre ${i + 2}`)], pal: 'Équipe' } };
const SHORT_LEAGUE = { 'Hunter X Hunter': 'HXH' };
function crossLeagues() {
  const order = D.selections?.bilan?.universes || [];
  const ls = [...new Set((D.divisions || []).map(d => d.league))];
  return [...order.filter(u => ls.includes(u)), ...ls.filter(u => !order.includes(u))];
}
const leagueFighters = l => (D.divisions || []).filter(d => d.league === l).flatMap(d => d.rows.map(r => r.name)).filter(n => D.fBy.has(n)).sort((a, b) => (D.fBy.get(a).rank || 999) - (D.fBy.get(b).rank || 999));
function selCode() {
  const s = (D.calendar.steps || []).find(x => stepType(x) === 'announce-sel');
  return /Clash/i.test(s?.event || '') ? 'CCC' : 'CDC';
}
let SELS = null;
function selPropose(code) {
  const C = CROSS[code], out = {};
  for (const l of crossLeagues()) {
    const fs = leagueFighters(l), lead = fs[0];
    if (code === 'CDC') { const pool = fs.slice(1, 5), w = [0.5, 0.25, 0.15, 0.1]; let r = Math.random(), k = 0; while (k < pool.length - 1 && (r -= w[k]) > 0) k++; out[l] = { members: [lead, pool[k]].filter(Boolean), note: '' }; }
    else out[l] = { members: fs.slice(0, C.size), note: '' };
  }
  return out;
}
function selectionsPage(can) {
  const season = D.meta.season, code = selCode(), C = CROSS[code], id = orgaId(`SEL-${code}`, season);
  const done = (D.orga || []).find(o => o.id === id), step = (D.calendar.steps || []).find(x => stepType(x) === 'announce-sel');
  if (done) SELS = { key: code + season, sel: done.data.sel, done: true };
  else if (!SELS || SELS.key !== code + season) SELS = { key: code + season, sel: selPropose(code) };
  const L = crossLeagues();
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Sélections</div>
    <section class="hero"><div class="eyebrow">${step ? `Étape ${step.n} · ` : ''}Annonce · ${esc(season)}</div><h1>Sélections · ${esc(C.name)}</h1>
      <div class="row"><span>${code === 'CDC' ? 'Le leader de chaque ligue (son mieux classé) choisit son partenaire : le viewer simule un choix parmi les 4 suivants (plus souvent le mieux classé), à toi de garder ou de changer.' : 'Chaque ligue envoie ses 10 mieux classés, capitaine en tête ; l’ordre de passage se règle avec ▲.'} ${done ? 'Sélections enregistrées.' : ''}</span></div></section>
    <div class="grid g4">${L.map(l => { const s = SELS.sel[l] || { members: [] }, fs = leagueFighters(l);
      return `<section class="card"><div class="chead"><h2>${esc(l)}</h2></div><ol class="mv">${s.members.map((m, j) => `<li>${SELS.done ? fl(m) : `<select data-sl="${esc(l)}" data-j="${j}">${fs.map(n => `<option ${n === m ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>${j ? ` <button class="btn ghost xs" data-sup="${esc(l)}" data-j="${j}">▲</button>` : ''}`} <span class="muted sm">${esc(C.roles[j])} · #${D.fBy.get(m)?.rank ?? '—'}</span></li>`).join('')}</ol>
        ${SELS.done ? (s.note ? `<p class="muted sm">${esc(s.note)}</p>` : '') : `<input class="mt" data-sn="${esc(l)}" value="${esc(s.note || '')}" placeholder="Note (refus, brassard…)" style="width:100%">`}</section>`; }).join('')}</div>
    ${SELS.done ? '' : `<div class="row mt" style="gap:10px">${code === 'CDC' ? '<button class="btn ghost" id="sRe">Simuler d’autres choix</button>' : ''}<button class="btn big" id="sSave" ${can ? '' : 'disabled'}>Annoncer les sélections</button></div>
      <p class="muted sm mt">Écrit un bloc « ${esc(C.name.toUpperCase())} · ${code} · ${esc(season)} » en haut de l’onglet Sélections (le résultat se remplira à la clôture), puis passe à l’étape suivante.</p>`}`, () => {
    $$('[data-sl]').forEach(s => s.onchange = () => { SELS.sel[s.dataset.sl].members[+s.dataset.j] = s.value; route(); });
    $$('[data-sup]').forEach(b => b.onclick = () => { const m = SELS.sel[b.dataset.sup].members, j = +b.dataset.j; [m[j - 1], m[j]] = [m[j], m[j - 1]]; route(); });
    $$('[data-sn]').forEach(i => i.onchange = () => { SELS.sel[i.dataset.sn].note = i.value.trim(); });
    const re = $('#sRe'); if (re) re.onclick = () => { SELS.sel = selPropose(code); route(); };
    const b = $('#sSave'); if (b) b.onclick = async () => {
      const dup = L.filter(l => new Set(SELS.sel[l].members).size !== SELS.sel[l].members.length);
      if (dup.length) return toast(`Doublon dans : ${dup.join(', ')}`, true);
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer ? (onglet Sélections)'; return; }
      b.disabled = true; b.textContent = 'Écriture…';
      const notes = L.filter(l => SELS.sel[l].note).map(l => `${SHORT_LEAGUE[l] || l} : ${SELS.sel[l].note}`).join(' ');
      const rows = C.roles.map((r, j) => [r, ...L.map(l => SELS.sel[l].members[j] || ''), j === 0 ? notes : '']);
      try {
        await api('/api/selections/save', { code, season, title: `${C.name.toUpperCase()}  ·  ${code}  ·  ${season}`, universes: L, rows, result_role: `Résultat ${code}`,
          data: { code, season, sel: SELS.sel }, advance_to: step && +step.n === curStep() ? curStep() + 1 : null });
        SELS = null; await load('/api/data'); toast('Sélections annoncées.'); route();
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Annoncer les sélections'; }
    };
  });
}
function newCrossPage(s, n, can) {
  const season = D.meta.season, code = s.code, C = CROSS[code], arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const sel = (D.orga || []).find(o => o.id === orgaId(`SEL-${code}`, season))?.data?.sel;
  if (!sel) return setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>${head(C.name, 'Les sélections de la saison ne sont pas encore annoncées : fais d’abord l’étape « Annonce des Sélections ».')}`);
  const L = crossLeagues().filter(l => sel[l]?.members?.length === C.size);
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · ${code} · ${esc(season)}</div><h1>${esc(C.name)}</h1><div class="row"><span>${L.length} ${code === 'CDC' ? 'duos (2 contre 2 en simultané, BO3)' : 'équipes de 10 (ordre de passage fixé, score = adversaires éliminés, ex. 10/5)'}. Tableau tiré au sort après la création.</span></div></section>
    <div class="grid g-12 ast"><section class="card"><div class="chead"><h2>Engagés</h2></div><div class="list">${L.map(l => `<div class="li"><span class="tag">${esc(SHORT_LEAGUE[l] || l)}</span><div class="grow">${sel[l].members.map(m => fl(m)).join(code === 'CDC' ? ' & ' : ' · ')}</div></div>`).join('')}</div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div><div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        ${L.length & (L.length - 1) ? `<p class="neg sm mt">${L.length} engagés complets : le tableau a besoin de 2, 4 ou 8 engagés.${crossLeagues().length > L.length ? ` Ligues sans sélection complète : ${crossLeagues().filter(l => !L.includes(l)).join(', ')}.` : ''}</p>` : ''}
        <button class="btn big mt" id="nCreate" ${can && L.length >= 2 && !(L.length & (L.length - 1)) ? '' : 'disabled'}>Créer la compétition</button></section></div>`, () => {
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const parts = L.map(l => sel[l].members.join(' / ')), id = orgaId(code, season);
      try {
        await saveCfg({ id, season, comp: C.name, data: { format: 'ko', season, comp: C.name, code, step: n, arena: $('#nArena').value,
          team: { size: C.size, duo: code === 'CDC', pal: C.pal }, teamLeague: Object.fromEntries(L.map((l, i) => [parts[i], l])),
          participants: parts, groups: {}, koNames: koNames(2 ** Math.ceil(Math.log2(L.length))), r16: null } }, `${C.name} créée.`);
        location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}

// résultat de chaque ligue dans le bloc Sélections
function crossResults(cfg, st) {
  const TL = cfg.teamLeague || {}, out = {}, lab = { 'Finale': 'Finaliste', 'Demi-finales': 'Demi-finale', 'Quarts de finale': 'Quart de finale', 'Huitièmes de finale': 'Huitième de finale' };
  st.rounds.forEach((ms, r) => ms.forEach(m => { if (!m.fight) return; const lo = m.fight.winner === m.a ? m.b : m.a; if (TL[lo]) out[TL[lo]] = lab[st.KO[r]] || st.KO[r]; }));
  if (TL[st.champion]) out[TL[st.champion]] = 'Vainqueur';
  return out;
}

// Inter Tag Cup : 32 combattants tirés au sort parmi tous, 16 duos au hasard, tableau des 8es (BO3)
let ITC_DRAW = null;
function newItcPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  if (!ITC_DRAW || ITC_DRAW.key !== season) { const p = shuffle(D.F.map(f => f.name)).slice(0, 32); ITC_DRAW = { key: season, duos: Array.from({ length: 16 }, (_, i) => [p[2 * i], p[2 * i + 1]]) }; }
  const T = ITC_DRAW.duos;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · ITC · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>32 combattants tirés au sort parmi les ${D.F.length} licenciés, associés au hasard en 16 duos. 2 contre 2 en simultané, BO3, tableau des 8es tiré au sort après la création.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Duos</h2><button class="btn ghost sm" id="iRedraw">Refaire le tirage</button></div>
        <div class="list">${T.map(([a, b], i) => `<div class="li"><span class="tag">${i + 1}</span><div class="grow">${fl(a)} <span class="muted">&</span> ${fl(b)} <span class="muted sm">${esc(D.fBy.get(a)?.universe || '')} · ${esc(D.fBy.get(b)?.universe || '')}</span></div></div>`).join('')}</div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <p class="muted sm mt">Le titre est inscrit au nom du duo (type Duo, univers Mixte) et ses deux membres vont dans l’onglet Équipes.</p>
        <button class="btn big mt" id="nCreate" ${can ? '' : 'disabled'}>Créer la compétition</button></section>
    </div>`, () => {
    $('#iRedraw').onclick = () => { ITC_DRAW = null; route(); };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('ITC', season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'ko', season, comp: s.event, code: 'ITC', step: n, arena: $('#nArena').value,
          team: { size: 2, duo: true, pal: 'Duo' }, participants: T.map(d => d.join(' / ')), groups: {}, koNames: koNames(16), r16: null } }, `${s.event} créée.`);
        ITC_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer la compétition'; }
    };
  });
}


// ───────────── League Cup / League Super Cup (une par ligue) ─────────────
// LC : tous les combattants de la ligue, élimination directe (BO3), exempts au 1er tour pour les mieux classés.
// LSC : champion de la ligue contre vainqueur de la League Cup ; si c’est le même, le 2e de la ligue le remplace.
const leagueCupId = (code, l, season) => `${code}-${l}-${season}`;
function seedOrder(size) { let s = [1, 2]; while (s.length < size) { const n = s.length * 2 + 1; s = s.flatMap(x => [x, n - x]); } return s; }
function lcBracket(names) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, names.length))), order = seedOrder(size), pairs = [];
  for (let i = 0; i < size; i += 2) pairs.push([names[order[i] - 1] || null, names[order[i + 1] - 1] || null]);
  return { size, pairs };
}
function lscPair(l, season) {
  const lpName = lpShort(l, 1).replace(/ Div \d$/, '');
  const h = (D.leagues_history || []).find(x => String(x.Saison) === season && x.Ligue === l);
  const champ = h?.Champion || D.palmares.find(p => String(p.Saison) === season && p.Code === 'LP' && p['Compétition'] === lpName)?.winner;
  const cup = (D.orga || []).find(o => o.id === leagueCupId('LC', l, season));
  const cupW = cup?.data?.closed?.winner || D.palmares.find(p => String(p.Saison) === season && p.Code === 'LC' && p['Compétition'] === `${lpName} Cup`)?.winner;
  if (!champ || !cupW) return { champ, cupW, pair: null };
  const second = h?.['2e'] || D.palmares.find(p => String(p.Saison) === season && p.Code === 'LP' && p['Compétition'] === lpName)?.Finaliste;
  return { champ, cupW, pair: champ === cupW ? [cupW, second] : [champ, cupW], swapped: champ === cupW };
}
function leagueCupHub(code, can) {
  const season = D.meta.season, step = (D.calendar.steps || []).find(x => x.code === code), arena = suggestArena();
  const L = crossLeagues(), name = code === 'LC' ? 'League Cup' : 'League Super Cup';
  const rows = L.map(l => {
    const o = (D.orga || []).find(x => x.id === leagueCupId(code, l, season));
    const fs = leagueFighters(l), comp = `${lpShort(l, 1).replace(/ Div \d$/, '')} ${code === 'LC' ? 'Cup' : 'Super Cup'}`;
    if (o) return `<div class="li"><span class="tag ${o.status === 'Terminée' ? 'good' : ''}">${o.status === 'Terminée' ? 'Fini' : 'En cours'}</span><div class="grow"><b>${esc(l)}</b> · ${esc(comp)}${o.data.closed ? ` · vainqueur ${fl(o.data.closed.winner)}` : ''}</div><a class="btn ghost sm" href="#/orga/${enc(o.id)}">${o.status === 'Terminée' ? 'Voir' : 'Ouvrir'}</a></div>`;
    if (code === 'LC') { const B = lcBracket(fs), byes = B.size - fs.length;
      return `<div class="li"><span class="tag">${fs.length}</span><div class="grow"><b>${esc(l)}</b> · ${esc(comp)}<div class="sub">tableau de ${B.size}${byes ? `, ${byes} exempt${byes > 1 ? 's' : ''} au 1er tour (${esc(fs.slice(0, Math.min(byes, 3)).join(', '))}${byes > 3 ? '…' : ''})` : ''}</div></div><button class="btn sm" data-mk="${esc(l)}" ${can && fs.length >= 2 ? '' : 'disabled'}>Créer</button></div>`; }
    const P = lscPair(l, season);
    return `<div class="li"><span class="tag">LSC</span><div class="grow"><b>${esc(l)}</b> · ${esc(comp)}<div class="sub">${P.pair ? `${fl(P.pair[0])} vs ${fl(P.pair[1])}${P.swapped ? ` (champion et vainqueur de coupe : ${esc(P.champ)} ; le 2e de la ligue le défie)` : ''}` : `il manque ${!P.champ ? 'le champion de ligue' : 'le vainqueur de la League Cup'}`}</div></div><button class="btn sm" data-mk="${esc(l)}" ${can && P.pair && P.pair[1] ? '' : 'disabled'}>Créer</button></div>`;
  });
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › ${name}</div>
    <section class="hero"><div class="eyebrow">${step ? `Étape ${step.n} · ` : ''}${code} · ${esc(season)}</div><h1>${name}</h1><div class="row"><span>${code === 'LC' ? 'Une coupe par ligue avec tous ses combattants, élimination directe en BO3. Les mieux classés sont exemptés du 1er tour (tableau à la puissance de 2 supérieure).' : 'Une finale par ligue en BO3 : le champion contre le vainqueur de la League Cup. Si c’est le même, le 2e de la ligue l’affronte.'} Le Calendrier passe à l’étape suivante quand toutes les ligues sont clôturées.</span></div></section>
    <section class="card"><div class="list">${rows.join('')}</div></section>`, () => {
    $$('[data-mk]').forEach(b => b.onclick = async () => {
      const l = b.dataset.mk; b.disabled = true; b.textContent = '…';
      const comp = `${lpShort(l, 1).replace(/ Div \d$/, '')} ${code === 'LC' ? 'Cup' : 'Super Cup'}`, id = leagueCupId(code, l, season);
      let data;
      if (code === 'LC') { const fs = leagueFighters(l), B = lcBracket(fs); data = { format: 'ko', participants: fs, koNames: koNames(B.size), r16: B.pairs }; }
      else { const P = lscPair(l, season); data = { format: 'ko', participants: P.pair, koNames: ['Finale'], r16: [P.pair] }; }
      try { await saveCfg({ id, season, comp, data: { ...data, season, comp, code, league: l, step: step ? +step.n : null, arena, groups: {} } }, `${comp} créée.`); location.hash = `#/orga/${enc(id)}`; }
      catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer'; }
    });
  });
}

// ───────────── Ultimate Dark Path (perdants du Play-In de l’UAF) et Final Fight ─────────────
let UDP_DRAW = null;
function udpEntrants(season) {
  const u = (D.orga || []).find(o => o.id === orgaId('UAF', season));
  if (!u) return { list: [], why: 'UAF de la saison introuvable dans le viewer.' };
  if (u.data.udpQualifiers?.length) return { list: u.data.udpQualifiers, why: 'Les perdants du Play-In de l’UAF.' };
  const st = compState(u.data);
  return st.piDone ? { list: st.piLosers, why: 'Les perdants du Play-In de l’UAF.' } : { list: [], why: 'Le Play-In de l’UAF n’est pas terminé.' };
}
function newUdpPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const E = udpEntrants(season), rk = x => D.fBy.get(x)?.rank || 999;
  const list = [...E.list].sort((a, b) => rk(a) - rk(b));
  if (!UDP_DRAW || UDP_DRAW.key !== season + list.length) UDP_DRAW = { key: season + list.length, groups: list.length ? potsDraw(list, 4) : [] };
  const L = 'ABCD';
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · UDP · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>${esc(E.why)} ${list.length} combattants. Même format que l’UAF sans Play-In : 4 poules suisses de 8 (4 tours, chapeaux par rang), play-off croisés, 8es, tableau en BO3.</span></div></section>
    ${list.length === 32 ? '' : `<div class="card" style="border-left:5px solid var(--bad);margin-bottom:16px">${list.length} combattants au lieu de 32 : impossible de créer l’UDP pour l’instant.</div>`}
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Poules</h2><button class="btn ghost sm" id="uRe">Refaire le tirage</button></div>
        <div class="grid g4">${UDP_DRAW.groups.map((g, i) => `<div class="brc"><h3>Poule ${L[i]}</h3><ol style="columns:1">${g.map(x => `<li>${fl(x)} <span class="muted sm">#${D.fBy.get(x)?.rank ?? '—'}</span></li>`).join('')}</ol></div>`).join('')}</div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(a => `<option ${a === arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <button class="btn big mt" id="nCreate" ${can && list.length === 32 ? '' : 'disabled'}>Créer l’UDP</button></section>
    </div>`, () => {
    $('#uRe').onclick = () => { UDP_DRAW = null; route(); };
    $('#nCreate').onclick = async () => {
      const b = $('#nCreate'); b.disabled = true; b.textContent = 'Création…';
      const id = orgaId('UDP', season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'uaf', season, comp: s.event, code: 'UDP', step: n, arena: $('#nArena').value, tours: 4,
          groups: Object.fromEntries(UDP_DRAW.groups.map((g, i) => [L[i], g])), pairings: {}, playoff: null, r16: null } }, `${s.event} créée.`);
        UDP_DRAW = null; location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.textContent = 'Créer l’UDP'; }
    };
  });
}
function newFfPage(s, n, can) {
  const season = D.meta.season, arenas = (D.arenas || []).map(a => a.Nom), arena = suggestArena();
  const w = code => { const o = (D.orga || []).find(x => x.id === orgaId(code, season)); return o?.data?.closed?.winner || D.palmares.find(p => String(p.Saison) === season && p.Code === code)?.winner || null; };
  const a = w('UAF'), b2 = w('UDP'), ok = a && b2 && a !== b2;
  setView(`<div class="crumbs"><a href="#/orga">Organisation</a> › Créer</div>
    <section class="hero"><div class="eyebrow">Étape ${n} · FF · ${esc(season)}</div><h1>${esc(s.event)}</h1><div class="row"><span>Le vainqueur de l’UAF contre le vainqueur de l’Ultimate Dark Path, en BO3.</span></div></section>
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>L’affiche</h2></div><div class="list">
        <div class="li"><span class="tag gold">UAF</span><div class="grow">${a ? fl(a) : '<span class="muted">pas encore de vainqueur</span>'}</div></div>
        <div class="li"><span class="tag">UDP</span><div class="grow">${b2 ? fl(b2) : '<span class="muted">pas encore de vainqueur</span>'}</div></div></div></section>
      <section class="card saisie"><div class="chead"><h2>Format</h2></div>
        <div class="fgrid"><label class="w4">Arène<select id="nArena">${arenas.map(x => `<option ${x === arena ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
        <button class="btn big mt" id="nCreate" ${can && ok ? '' : 'disabled'}>Créer la Final Fight</button></section>
    </div>`, () => {
    $('#nCreate').onclick = async () => {
      const bt = $('#nCreate'); bt.disabled = true; bt.textContent = 'Création…';
      const id = orgaId('FF', season);
      try {
        await saveCfg({ id, season, comp: s.event, data: { format: 'ko', season, comp: s.event, code: 'FF', step: n, arena: $('#nArena').value, participants: [a, b2], koNames: ['Finale'], r16: [[a, b2]], groups: {} } }, `${s.event} créée.`);
        location.hash = `#/orga/${enc(id)}`;
      } catch (e) { toast('Échec : ' + e.message, true); bt.disabled = false; bt.textContent = 'Créer la Final Fight'; }
    };
  });
}

// ───────────── Contrôle des données (lecture seule) ─────────────
function lev(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
  return d[b.length];
}
function closest(n) {
  let best = null, bd = 99;
  for (const f of D.F) { const d = lev(n, f.name); if (d < bd) { bd = d; best = f.name; } }
  return bd <= Math.max(2, Math.floor(n.length / 4)) ? best : null;
}
function dataChecks() {
  const C = [], known = n => D.fBy.has(n), sheetRow = f => (f.row ? `ligne ${f.row}` : '');
  const add = (id, title, sheet, why, items, level = 'bad') => C.push({ id, title, sheet, why, items, level });
  // 1. noms inconnus dans l'Historique
  const unk = new Map(), teamLabels = new Set([...(D.teams || []).map(t => t.team), ...D.palmares.filter(p => p.Type && p.Type !== 'Individuelle').map(p => p.winner)]);
  for (const f of D.fights) for (const s of [f.a, f.b]) if (/^(Team|Duo) /.test(s || '')) teamLabels.add(s);
  for (const f of D.fights) {
    const sides = [f.a, f.b, f.winner].filter(Boolean);
    for (const s of sides) for (const n of (isTeam(s) || f.team ? members(s) : [s])) if (n && !known(n) && !teamLabels.has(n)) { const e = unk.get(n) || { n, rows: [] }; e.rows.push(f.row); unk.set(n, e); }
  }
  add('names', 'Noms inconnus dans l’Historique', 'Historique combats', 'Combattant absent de Général Ranking (faute de frappe, espace, ancien nom…). Le combat n’est pas compté dans son bilan.',
    [...unk.values()].map(e => ({ what: `« ${e.n} »`, where: `${e.rows.length} combat(s) · lignes ${e.rows.slice(0, 6).join(', ')}${e.rows.length > 6 ? '…' : ''}`, fix: closest(e.n) ? `Voulais-tu dire « ${closest(e.n)} » ?` : '' })));
  // 2. scores
  const asDate = s => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(s)); return m ? `${+m[2]}/${+m[1]}` : null; };
  const badScore = D.fights.filter(f => f.score != null && f.score !== '' && !/^\d+\/\d+$|^\d+m$/.test(String(f.score)));
  add('score', 'Scores au mauvais format', 'Historique combats', 'Attendu « 2/0 » (manches ou éliminés) ou « 26m » (minutes). Une date (2026-02-04) est un score « 4/2 » que le Sheets a converti en date : le bouton le remet en texte.',
    badScore.map(f => ({ what: `« ${f.score} »`, where: `${sheetRow(f)} · ${f.season} · ${f.comp} · ${f.a} vs ${f.b}`, fix: asDate(f.score) ? `→ « ${asDate(f.score)} »` : '', auto: asDate(f.score) && f.row ? { row: f.row, a: f.a, b: f.b, score: asDate(f.score) } : null })));
  // 3. vainqueur incohérent
  add('winner', 'Vainqueur incohérent', 'Historique combats', 'Le vainqueur doit être A ou B, et vide si Nul est coché.',
    D.fights.filter(f => (f.draw && f.winner) || (!f.draw && f.winner !== f.a && f.winner !== f.b)).map(f => ({ what: f.draw ? `Nul coché mais vainqueur « ${f.winner} »` : f.winner ? `« ${f.winner} » n’est ni A ni B` : 'Ni vainqueur ni nul', where: `${sheetRow(f)} · ${f.comp} · ${f.phase || ''} · ${f.a} vs ${f.b}` })));
  // 4. doublons
  const seen = new Map(), dup = [];
  for (const f of D.fights) { const k = [f.season, f.comp, f.phase, pairKey(f.a, f.b)].join('|'); if (seen.has(k) && f.phase) dup.push({ what: `${f.a} vs ${f.b}`, where: `lignes ${seen.get(k)} et ${f.row} · ${f.comp} ${f.season} · ${f.phase}` }); else seen.set(k, f.row); }
  add('dup', 'Combats en double', 'Historique combats', 'Même saison, compétition, phase et affiche : probablement saisi deux fois.', dup);
  // 5. saisons mal écrites
  add('season', 'Saisons mal écrites', 'Historique combats', 'Une saison s’écrit « 2026.1 » (en texte).', D.fights.filter(f => !/^\d{4}\.\d$/.test(String(f.season || ''))).map(f => ({ what: `« ${f.season} »`, where: `${sheetRow(f)} · ${f.comp}` })));
  // 6. arènes
  const arenas = new Set((D.arenas || []).map(a => a.Nom)), ua = new Map();
  for (const f of D.fights) if (f.arena && !arenas.has(f.arena)) ua.set(f.arena, (ua.get(f.arena) || 0) + 1);
  add('arena', 'Arènes inconnues', 'Historique combats', 'Arène absente de l’onglet Arènes : son compteur d’utilisation ne bouge pas.', [...ua].map(([a, n]) => ({ what: `« ${a} »`, where: `${n} combat(s)` })), 'warn');
  // 7. Palmarès / Récompenses / Équipes
  const pal = D.palmares.filter(p => p.Type === 'Individuelle' && p.winner && !known(p.winner));
  add('pal', 'Palmarès : vainqueur inconnu', 'Palmarès', 'Titre individuel dont le vainqueur n’est pas dans Général Ranking : il ne compte pas dans ses trophées.', pal.map(p => ({ what: `« ${p.winner} »`, where: `ligne ${p._row} · ${p['Compétition']} ${p.Saison}`, fix: closest(p.winner) ? `« ${closest(p.winner)} » ?` : '' })));
  const rew = D.rewards.filter(r => r.Combattant && !known(String(r.Combattant).trim()));
  add('rew', 'Récompenses : combattant inconnu', 'Récompenses', 'La récompense ne compte pas dans son total.', rew.map(r => ({ what: `« ${r.Combattant} »`, where: `ligne ${r._row} · ${r.Code} ${r.Saison}`, fix: closest(String(r.Combattant)) ? `« ${closest(String(r.Combattant))} » ?` : '' })));
  const tm = (D.teams || []).filter(t => t.name && !known(t.name));
  add('teams', 'Équipes : membre inconnu', 'Équipes', 'Le titre d’équipe ne lui est pas crédité.', tm.map(t => ({ what: `« ${t.name} »`, where: `${t.team} · ${t.code} ${t.season}` })));
  const noEq = D.palmares.filter(p => p.Type && p.Type !== 'Individuelle' && p.Code !== 'LP' && !(D.teams || []).some(t => t.season === String(p.Saison) && t.code === p.Code));
  add('eq', 'Titres d’équipe sans membres', 'Palmarès / Équipes', 'Ligne de Palmarès « Duo » ou « Équipe » sans ses membres dans Équipes : personne n’est crédité.', noEq.map(p => ({ what: p.winner, where: `${p.Code} ${p.Saison}` })), 'warn');
  // 8. divisions
  const inDiv = new Map();
  for (const d of D.divisions || []) for (const r of d.rows) inDiv.set(r.name, [...(inDiv.get(r.name) || []), `${d.league} Div ${d.div}`]);
  add('div2', 'Combattants dans plusieurs divisions', 'Onglets « X Div n »', '', [...inDiv].filter(([, v]) => v.length > 1).map(([n, v]) => ({ what: n, where: v.join(' + ') })));
  add('divunk', 'Divisions : nom inconnu', 'Onglets « X Div n »', 'Nom de division absent de Général Ranking.', [...inDiv.keys()].filter(n => !known(n)).map(n => ({ what: `« ${n} »`, where: inDiv.get(n).join(', '), fix: closest(n) ? `« ${closest(n)} » ?` : '' })));
  add('nodiv', 'Licenciés sans division', 'Général Ranking', 'Combattant sans ligue : pas de League Phase, pas d’univers fiable.', D.F.filter(f => !inDiv.has(f.name)).map(f => ({ what: f.name, where: f.universe || '' })), 'warn');
  // 9. stats
  add('stats', 'Stats illisibles', 'Général Ranking', 'Format attendu 10000/9/2/2/9 (Health/Durability/Speed/Tempo/Strength) : sans elles, le pronostic perd une partie de sa précision.', D.F.filter(f => !f.stats).map(f => ({ what: f.name, where: 'colonne Stats' })), 'warn');
  // 10. Sélections sans résultat
  const sel = (D.selections?.blocks || []).filter(b => b.season && b.season < D.meta.season || (b.season === D.meta.season && (D.orga || []).some(o => o.id === orgaId(b.code, b.season) && o.status === 'Terminée')))
    .filter(b => { const r = b.rows.find(x => /^Résultat/.test(x.role)); const used = b.universes.filter((u, i) => b.rows.some(x => !/^Résultat/.test(x.role) && x.vals[i])); return r && used.some(u => !r.vals[b.universes.indexOf(u)]); });
  add('sel', 'Sélections sans résultat', 'Sélections', 'Ligue engagée sans son résultat : le bilan par ligue est faux.', sel.map(b => ({ what: b.title, where: 'ligne Résultat incomplète' })), 'warn');
  // 11. PSP
  const psp = (D.psp || []).filter(p => p.Combattant && !known(String(p.Combattant).trim()));
  add('psp', 'Historique PSP : combattant inconnu', 'Historique PSP', '', psp.map(p => ({ what: `« ${p.Combattant} »`, where: `ligne ${p._row} · patch ${p.Patch}`, fix: closest(String(p.Combattant).trim()) ? `« ${closest(String(p.Combattant).trim())} » ?` : '' })), 'warn');
  const sp = (D.psp || []).filter(p => p.Combattant && String(p.Combattant) !== String(p.Combattant).trim());
  add('pspsp', 'Espaces en trop', 'Historique PSP', 'Nom avec un espace au début ou à la fin : certaines formules ne le reconnaissent pas.', sp.map(p => ({ what: `« ${p.Combattant} »`, where: `ligne ${p._row}` })), 'warn');
  return C;
}
ROUTES.controle = () => {
  const C = dataChecks(), bad = C.filter(c => c.items.length && c.level === 'bad').reduce((s, c) => s + c.items.length, 0), warn = C.filter(c => c.items.length && c.level === 'warn').reduce((s, c) => s + c.items.length, 0);
  setView(`${head('Contrôle des données', `Vérifications du Sheets tel que chargé (${esc(D.meta.loaded_at || '')}). Rien n’est modifié : corrige dans le Sheets puis « Synchroniser ».`)}
    <div class="kpis">${kpi(C.filter(c => !c.items.length).length + ' / ' + C.length, 'contrôles sans problème')}${kpi(bad, 'erreurs', 'faussent un bilan, un classement ou un palmarès', bad ? 'bad' : '')}${kpi(warn, 'avertissements', 'à vérifier', '')}</div>
    <div class="list mt">${C.map(c => `<section class="card" style="margin-bottom:12px"><div class="chead"><h2>${esc(c.title)}</h2><span class="tag ${!c.items.length ? 'good' : c.level === 'bad' ? 'bad' : 'gold'}">${c.items.length ? c.items.length : 'OK'}</span></div>
      <p class="muted sm">${esc(c.sheet)}${c.why ? ' · ' + esc(c.why) : ''}</p>
      ${c.items.some(i => i.auto) ? `<button class="btn mt" data-fix="${c.id}">Corriger les ${c.items.filter(i => i.auto).length} dates en scores</button>` : ''}
      ${c.items.length ? `<table class="t mt"><tbody>${c.items.slice(0, 40).map(i => `<tr><td><b>${esc(i.what)}</b></td><td class="muted sm">${esc(i.where || '')}</td><td class="sm">${esc(i.fix || '')}</td></tr>`).join('')}</tbody></table>${c.items.length > 40 ? `<p class="muted sm">… et ${c.items.length - 40} autres.</p>` : ''}` : ''}</section>`).join('')}</div>`, () => {
    $$('[data-fix]').forEach(b => b.onclick = async () => {
      const items = C.find(c => c.id === b.dataset.fix).items.map(i => i.auto).filter(Boolean);
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = `Confirmer ? (${items.length} cellules, colonne I de l’Historique)`; return; }
      b.disabled = true; b.textContent = 'Écriture…';
      try { const r = await api('/api/fix/scores', { items }); await load('/api/data'); toast(`${r.fixed} score(s) corrigé(s)${r.skipped.length ? `, ${r.skipped.length} ligne(s) ignorée(s) (noms différents)` : ''}.`); route(); }
      catch (e) { toast('Échec : ' + e.message, true); b.disabled = false; b.classList.remove('sure'); b.textContent = 'Corriger'; }
    });
  });
};
PAGES.find(g => g.g === 'Gestion')?.items.push(['controle', '', 'Contrôle des données']);

// ───────────── Publication du site public (GitHub Pages) ─────────────
ROUTES.publier = async () => {
  setView(head('Publier le site', 'Chargement…'));
  let S = {}; try { S = await (await fetch('/api/site')).json(); } catch (e) { /* hors ligne */ }
  setView(`${head('Publier le site', 'Tes amis consultent une copie en lecture seule : classement, combattants, combats, compétitions, palmarès… Ni l’organisation, ni la saisie, ni ta clé Google, ni l’adresse du Sheets n’y sont.')}
    <div class="grid g-12 ast">
      <section class="card"><div class="chead"><h2>Publier maintenant</h2></div>
        <div class="list">
          <div class="li"><span class="tag ${S.configured ? 'good' : ''}">${S.configured ? 'OK' : 'Défaut'}</span><div class="grow">Dossier du site<div class="sub">${esc(S.dir || '')}${S.configured ? '' : ' · ajoute "site_dir" dans config.json pour choisir le dossier de ton dépôt'}</div></div></div>
          <div class="li"><span class="tag ${S.git ? 'good' : 'bad'}">${S.git ? 'git' : 'pas git'}</span><div class="grow">Dépôt GitHub<div class="sub">${S.git ? 'Le viewer fera add, commit et push tout seul.' : 'Le dossier n’est pas un clone de ton dépôt : les fichiers seront préparés mais pas envoyés.'}</div></div></div>
        </div>
        <button class="btn big mt" id="pubGo">Publier les données actuelles</button>
        <pre id="pubLog" class="muted sm mt" style="white-space:pre-wrap;max-height:260px;overflow:auto" hidden></pre></section>
      <section class="card"><div class="chead"><h2>Mise en place (une seule fois)</h2></div>
        <ol class="sm" style="padding-left:18px;line-height:1.7">
          <li>Sur github.com, crée un dépôt <b>public</b>, par exemple <code>uaf</code>.</li>
          <li>Settings › Pages : Source « Deploy from a branch », branche <code>main</code>, dossier <code>/ (root)</code>.</li>
          <li>Installe Git (ou GitHub Desktop), puis clone le dépôt, par exemple dans <code>C:\\Users\\gfrou\\Desktop\\uaf-site</code>.</li>
          <li>Dans <code>config.json</code> du viewer, ajoute <code>"site_dir": "C:/Users/gfrou/Desktop/uaf-site"</code> et relance le viewer.</li>
          <li>Clique sur « Publier » : le site est en ligne quelques minutes après, à l’adresse <code>https://ton-pseudo.github.io/uaf</code>.</li>
        </ol>
        <p class="muted sm">À refaire après chaque journée ou compétition : un clic sur « Publier ». Tes amis n’ont rien à installer.</p></section>
    </div>`, () => {
    $('#pubGo').onclick = async () => {
      const b = $('#pubGo'), log = $('#pubLog'); b.disabled = true; b.textContent = 'Publication…';
      try {
        const r = await api('/api/publish', {});
        log.hidden = false; log.textContent = `Fichiers écrits dans ${r.dir}\n\n${r.git ? r.git.log : ''}`;
        toast(r.git?.ok ? 'Site publié : en ligne dans quelques minutes.' : r.git ? 'Fichiers prêts, mais l’envoi git a échoué (voir le journal).' : 'Fichiers prêts.', !!(r.git && !r.git.ok));
      } catch (e) { toast('Échec : ' + e.message, true); }
      b.disabled = false; b.textContent = 'Publier les données actuelles';
    };
  });
};
PAGES.find(g => g.g === 'Gestion')?.items.push(['publier', '', 'Publier le site']);

// site public : « En direct » dans le menu Compétitions (l'Organisation reste réservée à l'admin)
if (STATIC) PAGES.find(g => g.g === 'Compétitions')?.items.unshift(['orga', '', 'En direct']);
