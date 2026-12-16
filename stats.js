/* UAF Viewer — Stats : Records, Rivalités, Univers contre univers, Effets des patchs,
   « Le viewer avait-il raison ? », ajouts à la fiche combattant et à la page Arènes.
   Tout est calculé depuis l'Historique des combats déjà chargé (combats 1 contre 1). */
'use strict';

/* ───────── base commune ───────── */
let ST = null;
function stBase() {
  if (ST && ST.D === D) return ST;
  const asc = D.fights.slice().reverse();                 // D.fights est du plus récent au plus ancien
  asc.forEach((f, k) => { f.ord = k; });
  const one = asc.filter(f => !f.team && f.a && f.b && D.fBy.has(f.a) && D.fBy.has(f.b));
  const seq = new Map();
  for (const f of one) for (const me of [f.a, f.b]) {
    if (!seq.has(me)) seq.set(me, []);
    seq.get(me).push({ f, r: f.draw ? 'N' : f.winner === me ? 'V' : 'D' });
  }
  const seasons = uniq(one.map(f => f.season)).sort(cmpSeason);
  ST = { D, one, seq, seasons };
  return ST;
}
const winP = f => (f.pre == null || f.draw ? null : f.winner === f.a ? f.pre : 1 - f.pre);   // cote du vainqueur avant le combat
const favWon = f => (f.pre == null || f.draw || f.pre === 0.5 ? null : (f.pre > 0.5) === (f.winner === f.a));
const sets = f => { const m = /^(\d+)\/(\d+)$/.exec(String(f.score || '')); return m ? [+m[1], +m[2]] : null; };
const fdesc = f => `${esc(f.season)} · ${esc(f.comp)}${f.phase ? ' · ' + esc(f.phase) : ''}`;
const fline = f => (f.draw ? `${fl(f.a)} <span class="muted">nul</span> ${fl(f.b)}` : `<b>${fl(f.winner)}</b> <span class="muted">bat</span> ${fl(f.winner === f.a ? f.b : f.a)}`) + (f.score ? ` <span class="muted">· ${esc(f.score)}</span>` : '');
const pc = p => (p == null ? '—' : Math.round(100 * p) + ' %');
function seasonFilter(route, cur, all = true) {
  const S = stBase().seasons;
  return `<div class="filters"><select onchange="location.hash='#/${route}'+(this.value?'?s='+encodeURIComponent(this.value):'')">${all ? `<option value="">Toutes les saisons</option>` : ''}${S.map(s => `<option ${s === cur ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>`;
}
const tbl = (heads, rows, empty = 'Rien à afficher.') => rows.length
  ? `<div class="twrap"><table class="t"><thead><tr>${heads.map(h => `<th${/^n:/.test(h) ? ' class="n"' : ''}>${h.replace(/^n:/, '')}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
  : `<p class="muted">${empty}</p>`;
const inSeason = s => f => !s || f.season === s;

/* ───────── séries ───────── */
function runs(list, ok) {   // plus longue suite d'éléments vérifiant ok, + suite en cours (à la fin)
  let best = { n: 0 }, cur = { n: 0 };
  for (const x of list) {
    if (ok(x.r)) { if (!cur.n) cur = { n: 0, from: x.f }; cur.n++; cur.to = x.f; if (cur.n > best.n) best = { ...cur }; }
    else cur = { n: 0 };
  }
  return { best, cur };
}

/* ═════════ RECORDS ═════════ */
ROUTES.records = (_, q) => {
  const s = q.get('s') || '', B = stBase(), fs = B.one.filter(inSeason(s));
  const top = (arr, n = 10) => arr.slice(0, n);
  // séries
  const streaks = [], unbeaten = [], current = [];
  for (const [name, list0] of B.seq) {
    const list = list0.filter(x => inSeason(s)(x.f)); if (!list.length) continue;
    const w = runs(list, r => r === 'V'), u = runs(list, r => r !== 'D');
    if (w.best.n >= 3) streaks.push({ name, ...w.best });
    if (u.best.n >= 3) unbeaten.push({ name, ...u.best });
    if (w.cur.n >= 3) current.push({ name, ...w.cur });
  }
  streaks.sort((a, b) => b.n - a.n); unbeaten.sort((a, b) => b.n - a.n); current.sort((a, b) => b.n - a.n);
  const runRow = (x, i) => `<tr><td class="n">${i + 1}</td><td>${fl(x.name)}</td><td class="n"><b>${x.n}</b></td><td class="muted sm">${esc(x.from.season)} ${esc(x.from.comp)} → ${esc(x.to.season)} ${esc(x.to.comp)}</td></tr>`;
  // durées
  const timed = fs.map(f => ({ f, t: minutes(f.score) })).filter(x => x.t != null);
  const fastest = timed.filter(x => !x.f.draw).sort((a, b) => a.t - b.t || a.f.ord - b.f.ord);
  const longest = timed.filter(x => !x.f.draw).sort((a, b) => b.t - a.t || a.f.ord - b.f.ord);
  const tRow = (x, i) => `<tr><td class="n">${i + 1}</td><td>${fline(x.f)}</td><td class="n"><b>${x.t} min</b></td><td class="muted sm">${fdesc(x.f)}</td></tr>`;
  // upsets et dominations
  const ups = fs.filter(f => winP(f) != null).sort((a, b) => winP(a) - winP(b));
  const upRow = (f, i) => `<tr><td class="n">${i + 1}</td><td>${fline(f)}</td><td class="n"><b>${pc(winP(f))}</b></td><td class="muted sm">${fdesc(f)}</td></tr>`;
  const dom = fs.map(f => ({ f, s: sets(f) })).filter(x => x.s && !x.f.draw && Math.max(...x.s) <= 3 && Math.max(...x.s) >= 2).map(x => ({ ...x, gap: Math.abs(x.s[0] - x.s[1]) })).sort((a, b) => b.gap - a.gap || Math.max(...b.s) - Math.max(...a.s) || a.f.ord - b.f.ord);
  const domRow = (x, i) => `<tr><td class="n">${i + 1}</td><td>${fline(x.f)}</td><td class="n"><b>${x.f.winner === x.f.a ? x.s[0] : x.s[1]} – ${x.f.winner === x.f.a ? x.s[1] : x.s[0]}</b></td><td class="muted sm">${fdesc(x.f)}</td></tr>`;
  // saisons
  const per = new Map();
  for (const f of fs) for (const [me, pts] of [[f.a, f.pa], [f.b, f.pb]]) {
    const k = me + '¦' + f.season, o = per.get(k) || { name: me, season: f.season, n: 0, pts: 0 }; o.n++; o.pts += +pts || 0; per.set(k, o);
  }
  const most = [...per.values()].sort((a, b) => b.n - a.n);
  const ratio = [...per.values()].filter(o => o.n >= 15).map(o => ({ ...o, r: o.pts / o.n })).sort((a, b) => b.r - a.r);
  const seasRow = v => (x, i) => `<tr><td class="n">${i + 1}</td><td>${fl(x.name)}</td><td>${esc(x.season)}</td><td class="n"><b>${v(x)}</b></td></tr>`;
  // titres d'affilée (éditions consécutives d'une même compétition)
  const byComp = new Map();
  for (const p of D.palmares) if (p.winner && p['Compétition']) { const k = p.Code && p.Code !== '—' ? p.Code : p['Compétition']; (byComp.get(k) || byComp.set(k, []).get(k)).push(p); }
  const titleRuns = [];
  for (const [k, list] of byComp) {
    const ed = list.slice().sort((a, b) => String(a.Saison).localeCompare(String(b.Saison)));
    let cur = null;
    for (const p of ed) {
      if (cur && cur.name === p.winner) { cur.n++; cur.to = p.Saison; } else { if (cur && cur.n >= 2) titleRuns.push(cur); cur = { name: p.winner, comp: p['Compétition'], n: 1, from: p.Saison, to: p.Saison }; }
    }
    if (cur && cur.n >= 2) titleRuns.push(cur);
  }
  titleRuns.sort((a, b) => b.n - a.n || String(b.to).localeCompare(String(a.to)));
  const trRow = (x, i) => `<tr><td class="n">${i + 1}</td><td>${D.fBy.has(x.name) ? fl(x.name) : esc(x.name)}</td><td>${esc(x.comp)}</td><td class="n"><b>${x.n}</b></td><td class="muted sm">${esc(x.from)} → ${esc(x.to)}</td></tr>`;
  setView(`${head('Records', `Les records de l’UAF, calculés sur les combats 1 contre 1${s ? ' de la saison ' + esc(s) : ', toutes saisons'}.`)}${seasonFilter('records', s)}
    <div class="grid g2">
      ${card('Plus longue série de victoires', tbl(['n:#', 'Combattant', 'n:Victoires', 'Période'], top(streaks).map(runRow)), '<span class="muted sm">un nul coupe la série</span>')}
      ${card('Séries de victoires en cours', tbl(['n:#', 'Combattant', 'n:Victoires', 'Depuis'], top(current).map(runRow), 'Aucune série de 3 victoires ou plus en cours.'))}
      ${card('Plus longue série d’invincibilité', tbl(['n:#', 'Combattant', 'n:Combats', 'Période'], top(unbeaten).map(runRow)), '<span class="muted sm">victoires et nuls</span>')}
      ${card('Plus gros upsets', tbl(['n:#', 'Combat', 'n:Cote du vainqueur', 'Où'], top(ups).map(upRow)), '<span class="muted sm">cote d’avant combat</span>')}
      ${card('Victoires les plus rapides', tbl(['n:#', 'Combat', 'n:Durée', 'Où'], top(fastest).map(tRow)))}
      ${card('Combats les plus longs', tbl(['n:#', 'Combat', 'n:Durée', 'Où'], top(longest).map(tRow)))}
      ${card('Plus larges dominations', tbl(['n:#', 'Combat', 'n:Manches', 'Où'], top(dom).map(domRow)), '<span class="muted sm">BO3 / BO5</span>')}
      ${card('Plus de combats sur une saison', tbl(['n:#', 'Combattant', 'Saison', 'n:Combats'], top(most).map(seasRow(x => x.n))))}
      ${card('Meilleur ratio sur une saison', tbl(['n:#', 'Combattant', 'Saison', 'n:Ratio'], top(ratio).map(seasRow(x => x.r.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ` <span class="muted sm">(${x.n} c.)</span>`)), 'Personne n’a 15 combats sur cette période.'), '<span class="muted sm">points / combats, 15 combats min.</span>')}
      ${card('Titres d’affilée dans une compétition', tbl(['n:#', 'Vainqueur', 'Compétition', 'n:Titres', 'Saisons'], top(titleRuns).map(trRow), 'Aucun doublé.'), '<span class="muted sm">éditions consécutives, toutes saisons</span>')}
    </div>`);
};

/* ═════════ RIVALITÉS ═════════ */
function pairsOf(fs) {
  const m = new Map();
  for (const f of fs) {
    const [x, y] = [f.a, f.b].sort(), k = x + '¦' + y, o = m.get(k) || { a: x, b: y, wa: 0, wb: 0, d: 0, n: 0, last: null };
    o.n++; if (f.draw) o.d++; else if (f.winner === x) o.wa++; else o.wb++; o.last = f; m.set(k, o);
  }
  return [...m.values()];
}
ROUTES.rivalites = (_, q) => {
  const s = q.get('s') || '', P_ = pairsOf(stBase().one.filter(inSeason(s)));
  const most = P_.slice().sort((a, b) => b.n - a.n || b.last.ord - a.last.ord).slice(0, 20);
  const close = P_.filter(p => p.n >= 4 && Math.abs(p.wa - p.wb) <= 1).sort((a, b) => b.n - a.n).slice(0, 20);
  const rkOf = n => (typeof D.fBy.get(n)?.rank === 'number' ? D.fBy.get(n).rank : 999);
  const nem = [];
  for (const p of P_) for (const [top, low, wt, wl] of [[p.a, p.b, p.wa, p.wb], [p.b, p.a, p.wb, p.wa]]) {
    if (rkOf(top) < rkOf(low) && wt === 0 && wl >= 3) nem.push({ top, low, l: wl, d: p.d, gap: rkOf(low) - rkOf(top) });
  }
  nem.sort((a, b) => b.l - a.l || b.gap - a.gap);
  const row = (p, i) => `<tr><td class="n">${i + 1}</td><td>${fl(p.a)} <span class="muted">vs</span> ${fl(p.b)}</td><td class="n"><b>${p.n}</b></td><td class="n">${p.wa} – ${p.d} – ${p.wb}</td><td class="sm">${fline(p.last)}<div class="muted">${fdesc(p.last)}</div></td><td><a class="btn ghost xs" href="#/h2h/${enc(p.a)}/${enc(p.b)}">Face-à-face</a></td></tr>`;
  const heads = ['n:#', 'Duel', 'n:Combats', 'n:V – N – D', 'Dernier résultat', ''];
  setView(`${head('Rivalités', 'Les duels qui reviennent le plus, les plus serrés, et les bêtes noires.')}${seasonFilter('rivalites', s)}
    ${card('Les 20 duels les plus joués', tbl(heads, most.map(row)))}
    <div class="grid g2 mt">
      ${card('Les rivalités les plus serrées', tbl(heads.slice(0, 5), close.map((p, i) => row(p, i).replace(/<td><a class="btn[^]*?<\/td><\/tr>$/, '</tr>'))), '<span class="muted sm">4 combats min., écart de 0 ou 1</span>')}
      ${card('Bêtes noires marquantes', tbl(['n:#', 'Mieux classé', 'Sa bête noire', 'n:Défaites'], nem.slice(0, 20).map((x, i) => `<tr><td class="n">${i + 1}</td><td>${fl(x.top)} <span class="muted sm">#${rkOf(x.top)}</span></td><td>${fl(x.low)} <span class="muted sm">#${rkOf(x.low) === 999 ? 'NC' : rkOf(x.low)}</span></td><td class="n"><b>0 – ${x.l}</b>${x.d ? ` <span class="muted sm">(${x.d} N)</span>` : ''}</td></tr>`), 'Aucune bête noire (3 défaites sans victoire) sur cette période.'), '<span class="muted sm">jamais battu, 3 défaites min.</span>')}
    </div>`);
};

/* ═════════ UNIVERS CONTRE UNIVERS ═════════ */
window.uvGo = (s, inter) => { location.hash = '#/univers-vs' + ((inter || s) ? '?' + [inter ? 'f=inter' : '', s ? 's=' + encodeURIComponent(s) : ''].filter(Boolean).join('&') : ''); };
ROUTES['univers-vs'] = (_, q) => {
  const s = q.get('s') || '', inter = q.get('f') === 'inter', U = Object.keys(U_COL);
  const fs = stBase().one.filter(inSeason(s)).filter(f => !inter || !/League|^League Phase$/.test(f.comp || ''));
  const M = {}; for (const u of U) { M[u] = {}; for (const v of U) M[u][v] = { w: 0, d: 0, l: 0 }; }
  for (const f of fs) {
    const ua = D.fBy.get(f.a).universe, ub = D.fBy.get(f.b).universe; if (ua === ub || !M[ua] || !M[ub]) continue;
    if (f.draw) { M[ua][ub].d++; M[ub][ua].d++; } else if (f.winner === f.a) { M[ua][ub].w++; M[ub][ua].l++; } else { M[ub][ua].w++; M[ua][ub].l++; }
  }
  const tot = u => U.reduce((o, v) => ({ w: o.w + M[u][v].w, d: o.d + M[u][v].d, l: o.l + M[u][v].l }), { w: 0, d: 0, l: 0 });
  const cell = c => { const n = c.w + c.d + c.l; if (!n) return '<td class="n muted">—</td>'; const p = c.w / n, h = Math.round(120 * p);
    return `<td class="n" style="background:hsla(${h},70%,45%,${0.12 + 0.5 * Math.abs(p - 0.5)})" title="${c.w} V · ${c.d} N · ${c.l} D"><b>${Math.round(100 * p)} %</b><div class="muted sm">${c.w}-${c.d}-${c.l}</div></td>`; };
  const S = stBase().seasons;
  const sel = `<div class="filters"><select onchange="uvGo(this.value, ${inter})"><option value="">Toutes les saisons</option>${S.map(x => `<option ${x === s ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <div class="seg"><button class="${inter ? '' : 'on'}" onclick="uvGo('${esc(s)}', false)">Toutes les compétitions</button><button class="${inter ? 'on' : ''}" onclick="uvGo('${esc(s)}', true)">Sans les ligues</button></div></div>`;
  setView(`${head('Univers contre univers', 'Taux de victoire de l’univers en ligne contre l’univers en colonne (combats entre deux univers différents).')}${sel}
    <section class="card"><div class="twrap"><table class="t uvu"><thead><tr><th></th>${U.map(u => `<th class="n">${chip(u)}</th>`).join('')}<th class="n">Total</th></tr></thead>
    <tbody>${U.map(u => { const t = tot(u); return `<tr><th>${chip(u)}</th>${U.map(v => (u === v ? '<td class="n muted">·</td>' : cell(M[u][v]))).join('')}${cell(t)}</tr>`; }).join('')}</tbody></table></div>
    <p class="muted sm mt">Survole une case pour le détail V · N · D. ${fs.length} combats pris en compte.</p></section>`);
};

/* ═════════ EFFETS DES PATCHS ═════════ */
function pspEffect(e) {
  const seq = stBase().seq.get(e.Combattant) || [], S = String(e.Saison);
  const bef = seq.filter(x => String(x.f.season) < S).slice(-10), aft = seq.filter(x => String(x.f.season) >= S).slice(0, 10);
  const rate = l => (l.length ? l.filter(x => x.r === 'V').length / l.length : null);
  const rb = rate(bef), ra = rate(aft);
  return { e, bef, aft, rb, ra, delta: rb != null && ra != null ? ra - rb : null };
}
const rec = l => { const c = r => l.filter(x => x.r === r).length; return l.length ? `${c('V')}-${c('N')}-${c('D')}` : '—'; };
ROUTES['psp-effets'] = (_, q) => {
  const s = q.get('s') || '', E = D.psp.filter(e => e.Combattant && (!s || String(e.Saison) === s)).map(pspEffect);
  const types = ['BUFF', 'NERF', 'REWORK'];
  const avg = t => { const l = E.filter(x => String(x.e.Type).toUpperCase() === t && x.delta != null); return l.length ? { n: l.length, rb: mean(l.map(x => x.rb)), ra: mean(l.map(x => x.ra)) } : null; };
  const tag = t => `<span class="tag ${t === 'BUFF' ? 'good' : t === 'NERF' ? 'bad' : ''}">${esc(t)}</span>`;
  const big = E.filter(x => x.delta != null && x.bef.length >= 3 && x.aft.length >= 3).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 12);
  const dl = d => (d == null ? '—' : `<b class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d > 0 ? '+' : ''}${Math.round(100 * d)} pts</b>`);
  const row = x => `<tr><td>${esc(x.e.Saison)}</td><td>${esc(x.e.Patch ?? '')}</td><td>${tag(String(x.e.Type).toUpperCase())}</td><td>${fl(x.e.Combattant)}</td><td class="sm">${esc(x.e['Stats avant'] || '—')}</td><td class="sm">${esc(x.e['Stats après'] || '—')}</td>
    <td class="n">${rec(x.bef)} <span class="muted sm">${pc(x.rb)}</span></td><td class="n">${rec(x.aft)} <span class="muted sm">${pc(x.ra)}</span></td><td class="n">${dl(x.delta)}</td></tr>`;
  setView(`${head('Effets des patchs', 'Taux de victoire sur les 10 combats avant et les 10 combats après chaque patch (BUFF, NERF, REWORK).')}${seasonFilter('psp-effets', s)}
    <div class="grid g3">${types.map(t => { const a = avg(t); return `<section class="card"><div class="chead"><h2>${tag(t)} en moyenne</h2></div>${a ? `<div class="stbig">${pc(a.rb)} → ${pc(a.ra)}</div><div class="stsub">${dl(a.ra - a.rb)} · ${a.n} patch${a.n > 1 ? 's' : ''}</div>` : '<p class="muted">Pas assez de combats.</p>'}</section>`; }).join('')}</div>
    ${card('Les patchs qui ont le plus changé un combattant', tbl(['Saison', 'Patch', 'Type', 'Combattant', 'Stats avant', 'Stats après', 'n:10 avant', 'n:10 après', 'n:Écart'], big.map(row)), '<span class="muted sm">3 combats min. de chaque côté</span>', 'mt')}
    ${card('Tous les patchs', tbl(['Saison', 'Patch', 'Type', 'Combattant', 'Stats avant', 'Stats après', 'n:10 avant', 'n:10 après', 'n:Écart'], E.slice().sort((a, b) => String(b.e.Saison).localeCompare(String(a.e.Saison))).map(row)), '', 'mt')}`);
};

/* ═════════ LE VIEWER AVAIT-IL RAISON ? ═════════ */
ROUTES.pronos = (_, q) => {
  const B = stBase(), s = q.get('s') || '';
  const dec = B.one.filter(f => favWon(f) != null);
  const stat = l => ({ n: l.length, ok: l.filter(favWon).length, brier: l.length ? mean(l.map(f => (f.pre - (f.winner === f.a ? 1 : 0)) ** 2)) : null });
  const bySeason = B.seasons.map(x => ({ k: x, ...stat(dec.filter(f => f.season === x)) })).filter(x => x.n);
  const cur = dec.filter(inSeason(s));
  const comps = uniq(cur.map(f => f.comp)).map(c => ({ k: c, ...stat(cur.filter(f => f.comp === c)) })).filter(x => x.n >= 10).sort((a, b) => b.ok / b.n - a.ok / a.n);
  const bins = [.5, .6, .7, .8, .9].map(lo => {
    const l = cur.map(f => ({ q: Math.max(f.pre, 1 - f.pre), y: favWon(f) ? 1 : 0 })).filter(x => x.q >= lo && (lo === .9 ? true : x.q < lo + .1));
    return { lo, n: l.length, pred: mean(l.map(x => x.q)), real: mean(l.map(x => x.y)) };
  }).filter(b => b.n);
  const missSeason = s || B.seasons[0];
  const miss = dec.filter(f => f.season === missSeason).sort((a, b) => winP(a) - winP(b)).slice(0, 12);
  const all = stat(cur);
  const row = x => `<tr><td>${esc(x.k)}</td><td class="n">${x.n}</td><td class="n"><b>${pc(x.ok / x.n)}</b></td><td style="min-width:120px">${miniBar(100 * x.ok / x.n)}</td><td class="n muted">${x.brier != null ? x.brier.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) : '—'}</td></tr>`;
  setView(`${head('Le viewer avait-il raison ?', 'Chaque combat est pronostiqué avec les seules données d’avant le combat (rang de départ, forme, duel, stats). Un bon pronostic = le favori a gagné ; les nuls ne comptent pas.')}${seasonFilter('pronos', s)}
    <div class="grid g3">
      <section class="card"><div class="chead"><h2>Bons pronostics</h2></div><div class="stbig">${pc(all.ok / all.n)}</div><div class="stsub">${N(all.ok)} sur ${N(all.n)} combats${s ? ' en ' + esc(s) : ''}</div></section>
      <section class="card"><div class="chead"><h2>Score de Brier</h2></div><div class="stbig">${all.brier != null ? all.brier.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) : '—'}</div><div class="stsub">0 = parfait · 0,25 = pile ou face</div></section>
      <section class="card"><div class="chead"><h2>Favoris très nets</h2></div>${(() => { const b = bins.find(x => x.lo === .8 || x.lo === .9); return b ? `<div class="stbig">${pc(b.real)}</div><div class="stsub">de victoires quand la cote dépasse ${Math.round(100 * b.lo)} %</div>` : '<p class="muted">—</p>'; })()}</section>
    </div>
    <div class="grid g2 mt">
      ${card('Calibration', `<p class="muted sm">Quand le viewer donne X % au favori, combien de fois gagne-t-il vraiment ?</p>${tbl(['Cote du favori', 'n:Combats', 'n:Annoncé', 'n:Réel', ''], bins.map(b => `<tr><td>${Math.round(100 * b.lo)} – ${b.lo === .9 ? 100 : Math.round(100 * b.lo) + 10} %</td><td class="n">${b.n}</td><td class="n">${pc(b.pred)}</td><td class="n"><b>${pc(b.real)}</b></td><td style="min-width:140px"><div class="calib"><i style="left:${100 * b.pred}%"></i><b style="width:${100 * b.real}%"></b></div></td></tr>`))}`)}
      ${card('Par saison', tbl(['Saison', 'n:Combats', 'n:Bons', '', 'n:Brier'], bySeason.map(row)))}
      ${card('Par compétition', tbl(['Compétition', 'n:Combats', 'n:Bons', '', 'n:Brier'], comps.map(row), 'Pas de compétition avec 10 combats.'), '<span class="muted sm">10 combats min.</span>')}
      ${card(`Les pronostics les plus ratés · ${esc(missSeason)}`, tbl(['Combat', 'n:Cote du vainqueur', 'Où'], miss.map(f => `<tr><td>${fline(f)}</td><td class="n"><b>${pc(winP(f))}</b></td><td class="muted sm">${fdesc(f)}</td></tr>`)))}
    </div>`);
};

/* ═════════ FICHE COMBATTANT : ajouts ═════════ */
function fighterExtra(F) {
  const B = stBase(), seq = B.seq.get(F.name) || []; if (!seq.length) return '';
  const last = seq[seq.length - 1].r; let k = seq.length - 1, n = 0; while (k >= 0 && seq[k].r === last) { n++; k--; }
  const w = runs(seq, r => r === 'V'), u = runs(seq, r => r !== 'D');
  const curTxt = { V: 'victoire', N: 'nul', D: 'défaite' }[last] + (n > 1 ? 's' : '');
  // arènes, univers
  const agg = key => { const m = new Map(); for (const x of seq) { const kk = key(x); if (!kk) continue; const o = m.get(kk) || { k: kk, w: 0, d: 0, l: 0 }; o[x.r === 'V' ? 'w' : x.r === 'N' ? 'd' : 'l']++; m.set(kk, o); } return [...m.values()].map(o => ({ ...o, n: o.w + o.d + o.l })); };
  const arenas = agg(x => x.f.arena).filter(o => o.n >= 3).sort((a, b) => b.w / b.n - a.w / a.n || b.n - a.n);
  const vsU = agg(x => D.fBy.get(x.f.a === F.name ? x.f.b : x.f.a)?.universe).sort((a, b) => b.n - a.n);
  const brow = o => `<tr><td>${o.k in U_COL ? chip(o.k) : esc(o.k)}</td><td class="n">${o.n}</td><td>${wdl(o.w, o.d, o.l)}</td><td style="min-width:100px">${stack(o.w, o.d, o.l)}</td><td class="n">${P(o.w, o.n, 0)}</td></tr>`;
  const bh = ['', 'n:Combats', 'V – N – D', '', 'n:% V'];
  // upsets
  const wins = seq.filter(x => x.r === 'V' && winP(x.f) != null).sort((a, b) => winP(a.f) - winP(b.f)).slice(0, 3);
  const losses = seq.filter(x => x.r === 'D' && winP(x.f) != null).sort((a, b) => winP(a.f) - winP(b.f)).slice(0, 3);
  const urow = x => `<div class="li"><div class="grow">${fline(x.f)}<div class="sub">${fdesc(x.f)}</div></div><span class="tag">${pc(x.r === 'V' ? winP(x.f) : 1 - winP(x.f))}</span></div>`;
  // PSP
  const psp = D.psp.filter(e => e.Combattant === F.name).map(pspEffect);
  // saison par saison
  const ss = uniq(seq.map(x => x.f.season)).sort(cmpSeason).map(s => {
    const l = seq.filter(x => x.f.season === s), pts = sum(l, x => +(x.f.a === F.name ? x.f.pa : x.f.pb) || 0);
    const idx = B.seasons.indexOf(s), next = B.seasons[idx - 1];
    const endRank = next ? F.rank_history.find(h => h.season === next)?.rank : F.rank;
    const titles = D.palmares.filter(p => p.winner === F.name && String(p.Saison) === s).length;
    return `<tr><td>${esc(s)}</td><td class="n">${l.length}</td><td>${wdl(l.filter(x => x.r === 'V').length, l.filter(x => x.r === 'N').length, l.filter(x => x.r === 'D').length)}</td><td class="n">${pts}</td><td class="n">${l.length ? (pts / l.length).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—'}</td><td class="n">${endRank != null ? '#' + endRank : '—'}</td><td class="n">${titles ? '🏆 ' + titles : ''}</td></tr>`;
  });
  return `<div class="sect"><h2>Stats avancées</h2><span>combats 1 contre 1</span></div>
    <div class="grid g3">
      <section class="card"><div class="chead"><h2>Série en cours</h2></div><div class="stbig ${last === 'V' ? 'pos' : last === 'D' ? 'neg' : ''}">${n} ${curTxt}</div><div class="stsub">d’affilée</div></section>
      <section class="card"><div class="chead"><h2>Meilleure série</h2></div><div class="stbig">${w.best.n} victoire${w.best.n > 1 ? 's' : ''}</div><div class="stsub">${w.best.n ? `${esc(w.best.from.season)} → ${esc(w.best.to.season)}` : ''}</div></section>
      <section class="card"><div class="chead"><h2>Invincibilité record</h2></div><div class="stbig">${u.best.n} combat${u.best.n > 1 ? 's' : ''}</div><div class="stsub">sans défaite</div></section>
    </div>
    <div class="grid g2 mt">
      ${card('Plus belles victoires', wins.length ? `<div class="list">${wins.map(urow).join('')}</div>` : '<p class="muted">—</p>', '<span class="muted sm">cote d’avant combat</span>')}
      ${card('Pires défaites', losses.length ? `<div class="list">${losses.map(urow).join('')}</div>` : '<p class="muted">—</p>', '<span class="muted sm">cote d’avant combat</span>')}
      ${card('Contre chaque univers', tbl(bh, vsU.map(brow)))}
      ${card('Par arène', tbl(bh, arenas.map(brow), 'Aucune arène avec 3 combats.'), '<span class="muted sm">3 combats min.</span>')}
      ${psp.length ? card('Effet des patchs', tbl(['Saison', 'Type', 'n:10 avant', 'n:10 après'], psp.map(x => `<tr><td>${esc(x.e.Saison)}</td><td>${esc(x.e.Type)}</td><td class="n">${rec(x.bef)} <span class="muted sm">${pc(x.rb)}</span></td><td class="n">${rec(x.aft)} <span class="muted sm">${pc(x.ra)}</span></td></tr>`))) : ''}
      ${card('Saison par saison', tbl(['Saison', 'n:Combats', 'V – N – D', 'n:Points', 'n:Ratio', 'n:Rang de fin', 'n:Titres'], ss))}
    </div>`;
}
{
  const orig = ROUTES.f;
  ROUTES.f = (p, q) => { orig(p, q); const F = D.fBy.get(p[0]); if (F) try { VIEW.insertAdjacentHTML('beforeend', fighterExtra(F)); } catch (e) { console.error(e); } };
}

/* ═════════ ARÈNES : ajouts ═════════ */
{
  const orig = ROUTES.arenas;
  ROUTES.arenas = (p, q) => {
    orig(p, q);
    const fs = stBase().one.filter(f => f.arena), m = new Map();
    for (const f of fs) { const o = m.get(f.arena) || { k: f.arena, n: 0, t: [], dr: 0, fav: 0, dec: 0 }; o.n++; if (f.draw) o.dr++; const t = minutes(f.score); if (t != null) o.t.push(t); const fw = favWon(f); if (fw != null) { o.dec++; if (fw) o.fav++; } m.set(f.arena, o); }
    const A = [...m.values()].sort((a, b) => b.n - a.n), allDec = sum(A, a => a.dec), allUp = sum(A, a => a.dec - a.fav), avgUp = allDec ? allUp / allDec : 0;
    const row = a => { const up = a.dec ? (a.dec - a.fav) / a.dec : null, hot = a.dec >= 8 && up != null && up >= avgUp + 0.1;
      return `<tr><td><b>${esc(a.k)}</b>${hot ? ' <span class="tag bad">à surprises</span>' : ''}</td><td class="n">${a.n}</td><td class="n">${a.t.length ? Math.round(mean(a.t)) + ' min' : '—'}</td><td class="n">${pc(a.dec ? a.fav / a.dec : null)}</td><td class="n">${pc(up)}</td><td class="n">${pc(a.n ? a.dr / a.n : null)}</td></tr>`; };
    VIEW.insertAdjacentHTML('beforeend', `<div class="sect"><h2>Ce qui se passe dans chaque arène</h2><span>combats 1 contre 1 · upset moyen : ${pc(avgUp)}</span></div>
      ${card('Stats par arène', tbl(['Arène', 'n:Combats', 'n:Durée moyenne', 'n:Le favori gagne', 'n:Upsets', 'n:Nuls'], A.map(row), 'Aucun combat avec une arène renseignée.'), '<span class="muted sm">« à surprises » : 10 points d’upsets au-dessus de la moyenne, 8 combats min.</span>')}`);
  };
}

/* ───────── menu ───────── */
{
  const at = PAGES.findIndex(g => g.g === 'Coulisses');
  PAGES.splice(at < 0 ? PAGES.length : at, 0, { g: 'Stats', items: [['records', '', 'Records'], ['rivalites', '', 'Rivalités'], ['univers-vs', '', 'Univers contre univers'], ['psp-effets', '', 'Effets des patchs'], ['pronos', '', 'Le viewer avait-il raison ?']] });
}
