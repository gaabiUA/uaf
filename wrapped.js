/* UAF Viewer — Wrapped : le récap de fin de saison, à partager.
   #/wrapped/<saison>             la saison : champions, récompenses, records, chiffres marquants
   #/wrapped/<saison>/<combattant> la saison d'un combattant
   Tout est calculé depuis l'Historique, le Palmarès, les Récompenses et la Cérémonie. */
'use strict';

const wrSeasons = () => stBase().seasons;                       // du plus récent au plus ancien
const wrDefault = () => { const S = wrSeasons(); return S[0]; };
const wrNext = s => { const S = wrSeasons(), i = S.indexOf(s); return i > 0 ? S[i - 1] : null; };
const wrName = s => (String(s).startsWith('2026') ? 'Genesis' : 'Saison ' + s);
const wrTile = (v, l, c = '') => `<div class="wt ${c}"><b>${v}</b><span>${l}</span></div>`;
const wrPick = (route, cur) => `<select onchange="location.hash='#/${route}'.replace('%S',this.value)">${wrSeasons().map(s => `<option value="${esc(s)}" ${s === cur ? 'selected' : ''}>${String(s).startsWith('2026') ? 'Genesis · ' + esc(s) : 'Saison ' + esc(s)}</option>`).join('')}</select>`;
function wrFightsOf(name, s) { return (stBase().seq.get(name) || []).filter(x => x.f.season === s); }
function wrCeremony(s) { return (D.orga || []).find(o => o.id === `CER-${s}`)?.data || null; }

/* ═════════ un combattant ═════════ */
function wrappedFighter(s, name) {
  const F = D.fBy.get(name);
  if (!F) return setView(head('Combattant introuvable', '<a href="#/wrapped">← Wrapped</a>'));
  const L = wrFightsOf(name, s), cur = s === wrDefault();
  const w = L.filter(x => x.r === 'V').length, d = L.filter(x => x.r === 'N').length, l = L.filter(x => x.r === 'D').length;
  const pts = sum(L, x => +(x.f.a === name ? x.f.pa : x.f.pb) || 0);
  const start = F.rank_history.find(h => h.season === s)?.rank, nx = wrNext(s);
  const end = nx ? F.rank_history.find(h => h.season === nx)?.rank : F.rank;
  const titles = D.palmares.filter(p => String(p.Saison) === s && (p.winner === name || (F.titles || []).some(t => t.season === s && t.comp === p['Compétition'] && t.with && t.with === p.winner)));
  const awards = (F.awards || []).filter(a => String(a.season) === s);
  const finals = (F.finals || []).filter(a => String(a.season) === s);
  const wins = L.filter(x => x.r === 'V' && winP(x.f) != null).sort((a, b) => winP(a.f) - winP(b.f));
  const losses = L.filter(x => x.r === 'D' && winP(x.f) != null).sort((a, b) => winP(a.f) - winP(b.f));
  const opp = new Map(); for (const x of L) { const o = x.f.a === name ? x.f.b : x.f.a, c = opp.get(o) || { n: 0, w: 0, d: 0, l: 0 }; c.n++; c[x.r === 'V' ? 'w' : x.r === 'N' ? 'd' : 'l']++; opp.set(o, c); }
  const most = [...opp.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  const streak = runs(L, r => r === 'V').best;
  const fast = L.filter(x => x.r === 'V').map(x => ({ x, t: minutes(x.f.score) })).filter(y => y.t != null).sort((a, b) => a.t - b.t)[0];
  const comps = uniq(L.map(x => x.f.comp));
  // Cérémonie
  const C = wrCeremony(s), noms = [];
  if (C?.nom) {
    if ((C.nom.MC || []).includes(name)) noms.push(['Meilleur Combattant', C.res?.MC?.winner === name || C.pick?.MC === name]);
    if ((C.nom.CF || []).includes(name)) noms.push(['Favori des Fans', C.res?.CF?.winner === name || C.pick?.CF === name]);
    for (const k of C.nom.CA || []) { const i = C.caInfo?.[k]; if (String(k).includes(name) || i?.a === name || i?.b === name) noms.push([`Combat de la Saison${i ? ` (vs ${i.a === name ? i.b : i.a})` : ''}`, (C.res?.CA?.winner || C.pick?.CA) === k]); }
  }
  const moved = start && end ? start - end : null;
  const u = F.universe, col = uc(u);
  const cites = (AFTER?.items || []).filter(x => (x.names || []).includes(name) && (x.season === wrName(s) || x.season === s) && (STATIC || x.published));
  const fline2 = x => `${fline(x.f)}<div class="sub">${fdesc(x.f)} · cote ${pc(x.r === 'V' ? winP(x.f) : 1 - winP(x.f))}</div>`;
  setView(`<div class="crumbs"><a href="#/wrapped/${enc(s)}">Wrapped ${esc(wrName(s))}</a> › ${esc(name)}</div>
    <div class="filters">${wrPick(`wrapped/%S/${enc(name).replace(/'/g, '%27')}`, s)}<button class="btn ghost sm" id="wrShare">Copier le lien</button></div>
    <article class="wr" style="--c:${col}">
      <header class="wr-h"><div class="wr-av">${av(name, 96)}</div><div><div class="eyebrow">Wrapped · ${esc(wrName(s))} · ${esc(s)}</div><h1>${esc(name)}</h1><div class="wr-sub">${chip(u)} ${F.category ? `<span class="muted">${esc(F.category)}</span>` : ''}</div></div></header>
      ${L.length ? '' : '<p class="muted">Aucun combat 1 contre 1 cette saison.</p>'}
      <div class="wr-tiles">
        ${wrTile(L.length, 'combats')}${wrTile(`${w}<small>-${d}-${l}</small>`, 'victoires · nuls · défaites')}${wrTile(L.length ? Math.round(100 * w / L.length) + ' %' : '—', 'de victoires')}${wrTile(L.length ? (pts / L.length).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—', `ratio · ${pts > 0 ? '+' : ''}${pts} pts`)}
      </div>
      <section class="wr-big ${moved > 0 ? 'up' : moved < 0 ? 'down' : ''}"><span>Rang</span><b>${start ? '#' + start : 'NC'} <i>→</i> ${end ? '#' + end : '—'}</b><em>${moved == null ? (cur ? 'rang actuel' : '') : moved > 0 ? `+${moved} places${cur ? ' (en cours)' : ''}` : moved < 0 ? `${moved} places${cur ? ' (en cours)' : ''}` : 'même place'}</em></section>
      <div class="grid g2 wr-g">
        <section class="card wr-c gold"><div class="chead"><h2>🏆 Trophées</h2></div>${titles.length ? `<div class="list">${titles.map(p => `<div class="li"><b class="grow">${esc(p['Compétition'])}</b>${p.winner !== name ? `<span class="muted sm">avec ${esc(p.winner)}</span>` : ''}</div>`).join('')}</div>` : '<p class="muted">Pas de titre cette saison.</p>'}${finals.length ? `<p class="muted sm mt">Finale${finals.length > 1 ? 's' : ''} perdue${finals.length > 1 ? 's' : ''} : ${finals.map(f => esc(f.comp)).join(', ')}</p>` : ''}</section>
        <section class="card wr-c"><div class="chead"><h2>🏅 Récompenses & Cérémonie</h2></div>${awards.length || noms.length ? `<div class="list">${awards.map(a => `<div class="li"><b class="grow">${esc(a.label)}</b><span class="muted sm">${esc(a.comp || '')}${a.vs ? ' · vs ' + esc(a.vs) : ''}</span></div>`).join('')}${noms.filter(n => !awards.some(a => a.label.startsWith(n[0].split(' (')[0]))).map(([t, won]) => `<div class="li"><span class="grow">Nommé : ${esc(t)}</span>${won ? '<span class="tag gold">lauréat</span>' : '<span class="tag">nommé</span>'}</div>`).join('')}</div>` : '<p class="muted">Rien cette saison.</p>'}</section>
        <section class="card wr-c"><div class="chead"><h2>⚡ Plus belle victoire</h2></div>${wins[0] ? fline2(wins[0]) : '<p class="muted">—</p>'}</section>
        <section class="card wr-c"><div class="chead"><h2>💥 Pire défaite</h2></div>${losses[0] ? fline2(losses[0]) : '<p class="muted">Aucune défaite !</p>'}</section>
        <section class="card wr-c"><div class="chead"><h2>🤝 Adversaire le plus affronté</h2></div>${most ? `<div class="li">${av(most[0], 36)}<div class="grow">${fl(most[0])}<div class="sub">${most[1].n} combats</div></div>${wdl(most[1].w, most[1].d, most[1].l)}</div>` : '<p class="muted">—</p>'}</section>
        <section class="card wr-c"><div class="chead"><h2>🔥 Séries & vitesse</h2></div><div class="list">
          <div class="li"><span class="grow">Plus longue série de victoires</span><b>${streak.n || 0}</b></div>
          <div class="li"><span class="grow">Victoire la plus rapide</span><b>${fast ? fast.t + ' min' : '—'}</b></div>
          <div class="li"><span class="grow">Compétitions disputées</span><b>${comps.length}</b></div></div></section>
      </div>
      ${cites.length ? `<section class="card mt wr-c"><div class="chead"><h2>🎙️ Dans l’After UAF</h2><span class="muted sm">cité dans ${cites.length} émission${cites.length > 1 ? 's' : ''}</span></div><div class="list">${cites.slice(0, 5).map(x => `<a class="li" href="#/after/${enc(x.id)}"><span class="grow">${esc(x.title)}</span><span class="tag">${esc(AK[x.kind] || x.kind)}</span></a>`).join('')}</div></section>` : ''}
      <footer class="wr-f"><a href="#/f/${enc(name)}">Fiche complète →</a><span>@ultime_anime_fight</span></footer>
    </article>`, () => { $('#wrShare').onclick = async () => { try { await navigator.clipboard.writeText(location.href); toast('Lien copié.'); } catch (e) { toast(location.href); } }; });
}

/* ═════════ la saison ═════════ */
function wrappedSeason(s) {
  const B = stBase(), fs = B.one.filter(f => f.season === s), all = D.fights.filter(f => f.season === s);
  const champs = D.palmares.filter(p => String(p.Saison) === s && p.winner);
  const rw = c => D.rewards.filter(r => String(r.Saison) === s && r.Code === c);
  const mc = rw('MC')[0], cf = rw('CF')[0], ca = rw('CA')[0], first = rw('1st')[0];
  const upset = fs.filter(f => winP(f) != null).sort((a, b) => winP(a) - winP(b))[0];
  const timed = fs.map(f => ({ f, t: minutes(f.score) })).filter(x => x.t != null && !x.f.draw);
  const longest = timed.slice().sort((a, b) => b.t - a.t)[0], fastest = timed.slice().sort((a, b) => a.t - b.t)[0];
  let streak = { n: 0 }; for (const [n, L0] of B.seq) { const r = runs(L0.filter(x => x.f.season === s), q => q === 'V').best; if (r.n > streak.n) streak = { ...r, name: n }; }
  const per = new Map(); for (const f of fs) for (const [me, p] of [[f.a, f.pa], [f.b, f.pb]]) { const o = per.get(me) || { name: me, n: 0, pts: 0, w: 0 }; o.n++; o.pts += +p || 0; if (f.winner === me) o.w++; per.set(me, o); }
  const busiest = [...per.values()].sort((a, b) => b.n - a.n)[0];
  const bestRatio = [...per.values()].filter(o => o.n >= 15).sort((a, b) => b.pts / b.n - a.pts / a.n)[0];
  const tc = new Map(); for (const p of champs) if (D.fBy.has(p.winner)) tc.set(p.winner, (tc.get(p.winner) || 0) + 1);
  const topT = [...tc.entries()].sort((a, b) => b[1] - a[1]);
  const uni = new Map(); for (const p of champs) { const u = p['Univers crédité'] || D.fBy.get(p.winner)?.universe; if (u) uni.set(u, (uni.get(u) || 0) + 1); }
  const topU = [...uni.entries()].sort((a, b) => b[1] - a[1])[0];
  const dec = fs.filter(f => favWon(f) != null), ok = dec.filter(favWon).length;
  const nx = wrNext(s);
  const climbers = D.F.map(F => { const a = F.rank_history.find(h => h.season === s)?.rank, b = nx ? F.rank_history.find(h => h.season === nx)?.rank : F.rank; return a && b ? { name: F.name, a, b, d: a - b } : null; }).filter(Boolean).sort((x, y) => y.d - x.d).slice(0, 5);
  const award = (lab, r, extra = '') => `<div class="wr-aw"><span>${lab}</span>${r ? `<b>${D.fBy.has(r.Combattant) ? fl(r.Combattant) : esc(r.Combattant)}</b>${extra || (r['Adversaire (combats)'] ? `<em>vs ${esc(r['Adversaire (combats)'])}</em>` : '')}` : '<b class="muted">à décerner</b>'}</div>`;
  const rec = (lab, html) => `<div class="li"><span class="grow muted sm">${lab}</span><span style="text-align:right">${html}</span></div>`;
  setView(`<div class="filters">${wrPick('wrapped/%S', s)}<input type="search" list="wrNames" id="wrFind" placeholder="Le Wrapped d’un combattant…" style="min-width:260px"><datalist id="wrNames">${[...per.keys()].sort().map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
    <article class="wr season" style="--c:var(--accent)">
      <header class="wr-h"><div><div class="eyebrow">Wrapped · saison ${esc(s)}</div><h1>${esc(wrName(s))}</h1><div class="wr-sub muted">${s === wrDefault() ? 'Saison en cours : le récap bouge à chaque combat.' : 'Le récap de la saison.'}</div></div></header>
      <div class="wr-tiles">${wrTile(N(all.length), 'combats')}${wrTile(champs.length, 'trophées décernés')}${wrTile(fs.length ? Math.round(100 * fs.filter(f => f.draw).length / fs.length) + ' %' : '—', 'de nuls')}${wrTile(dec.length ? Math.round(100 * ok / dec.length) + ' %' : '—', 'des favoris ont gagné')}</div>
      <section class="card wr-c gold mt"><div class="chead"><h2>🏅 Les récompenses</h2></div><div class="wr-aws">
        ${award('Meilleur Combattant', mc)}${award('Favori des Fans', cf)}${award('Combat de la Saison', ca)}${award('1er du classement', first)}</div></section>
      <section class="card wr-c mt"><div class="chead"><h2>🏆 Les champions</h2><span class="muted sm">${topU ? `univers le plus titré : ${esc(topU[0])} (${topU[1]})` : ''}</span></div>
        <div class="wr-champs">${champs.map(p => `<div class="wr-ch" style="--u:${uc(D.fBy.get(p.winner)?.universe || p['Univers crédité'])}"><span>${esc(p['Compétition'])}</span>${D.fBy.has(p.winner) ? `<a href="#/wrapped/${enc(s)}/${enc(p.winner)}">${av(p.winner, 26)}<b>${esc(p.winner)}</b></a>` : `<b>${esc(p.winner)}</b>`}</div>`).join('') || '<p class="muted">Aucun trophée pour l’instant.</p>'}</div>
        ${topT[0] && topT[0][1] > 1 ? `<p class="mt sm">Le plus titré : ${fl(topT[0][0])} avec <b>${topT[0][1]} trophées</b>.</p>` : ''}</section>
      <div class="grid g2 wr-g mt">
        <section class="card wr-c"><div class="chead"><h2>📈 Les records de la saison</h2></div><div class="list">
          ${rec('Plus gros upset', upset ? `${fline(upset)}<div class="sub">cote ${pc(winP(upset))}</div>` : '—')}
          ${rec('Plus longue série', streak.n ? `${fl(streak.name)} · <b>${streak.n} victoires</b>` : '—')}
          ${rec('Victoire la plus rapide', fastest ? `${fline(fastest.f)} · <b>${fastest.t} min</b>` : '—')}
          ${rec('Combat le plus long', longest ? `${fline(longest.f)} · <b>${longest.t} min</b>` : '—')}
          ${rec('Le plus actif', busiest ? `${fl(busiest.name)} · <b>${busiest.n} combats</b>` : '—')}
          ${rec('Meilleur ratio (15 combats min.)', bestRatio ? `${fl(bestRatio.name)} · <b>${(bestRatio.pts / bestRatio.n).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}</b>` : '—')}</div></section>
        <section class="card wr-c"><div class="chead"><h2>🚀 Les plus belles montées</h2><span class="muted sm">rang de départ → ${nx ? 'fin de saison' : 'actuel'}</span></div><div class="list">
          ${climbers.map(c => `<a class="li" href="#/wrapped/${enc(s)}/${enc(c.name)}">${av(c.name, 30)}<span class="grow">${esc(c.name)}</span><span class="muted sm">#${c.a} → #${c.b}</span><b class="pos">+${c.d}</b></a>`).join('') || '<p class="muted">—</p>'}</div></section>
      </div>
      <footer class="wr-f"><span>Le Wrapped de chaque combattant : cherche son nom en haut, ou clique sur un champion.</span><span>@ultime_anime_fight</span></footer>
    </article>`, () => {
    const i = $('#wrFind'); i.onchange = () => { if (D.fBy.has(i.value)) location.hash = `#/wrapped/${enc(s)}/${enc(i.value)}`; };
  });
}

ROUTES.wrapped = async ([s, name]) => {
  if (!s || !wrSeasons().includes(s)) s = wrDefault();
  if (name) { try { await afterList(); } catch (e) { /* pas d'émissions */ } return wrappedFighter(s, name); }
  wrappedSeason(s);
};

/* lien depuis la fiche combattant */
{
  const orig = ROUTES.f;
  ROUTES.f = (p, q) => {
    orig(p, q);
    const F = D.fBy.get(p[0]); if (!F) return;
    const seasons = wrSeasons().filter(s => (F.by_season || {})[s]);
    if (seasons.length) VIEW.insertAdjacentHTML('beforeend', `<div class="sect"><h2>Wrapped</h2><span>son récap saison par saison</span></div><div class="wr-links">${seasons.map(s => `<a class="btn ${s === wrDefault() ? '' : 'ghost'} sm" href="#/wrapped/${enc(s)}/${enc(F.name)}">${esc(wrName(s))}${wrName(s) !== s ? ' · ' + esc(s) : ''}</a>`).join('')}</div>`);
  };
}
PAGES.find(g => g.g === 'Stats')?.items.unshift(['wrapped', '', 'Wrapped de la saison']);
