/* UAF Viewer — front (vanilla JS, aucune dépendance) */
'use strict';

/* ───────────── utilitaires ───────────── */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const N = n => (n == null || n === '' ? '—' : typeof n === 'number' ? n.toLocaleString('fr-FR') : esc(n));
const P = (a, b, d = 1) => (b ? (100 * a / b).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %' : '—');
const pv = (a, b) => (b ? 100 * a / b : null);
const enc = encodeURIComponent;
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (f(x) || 0), 0);
const uniq = a => [...new Set(a)];
const by = (f, dir = 1) => (a, b) => { const x = f(a), y = f(b); if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir; };
const cmpSeason = (a, b) => String(b).localeCompare(String(a));
const members = s => String(s || '').split('/').map(x => x.trim()).filter(Boolean);

const U_COL = {
  'One Piece': '#e8473b', 'Naruto': '#f2862b', 'My Hero Academia': '#2fb36c', 'Dragon Ball': '#2f7cf0',
  'Demon Slayer': '#15b3c2', 'Jujutsu Kaisen': '#8b5cf0', 'Hunter X Hunter': '#9acb2c', 'Fairy Tail': '#e9489b',
};
const uc = u => U_COL[u] || '#8c99ab';
const chip = u => `<span class="chip" style="--c:${uc(u)}"><i></i>${esc(u)}</span>`;

// site public (GitHub Pages) : lecture seule, données dans data.json, pas d'organisation
const STATIC = !!window.UAF_STATIC;
const ADMIN_ROUTES = ['saisie', 'controle', 'publier', 'visuels'];
let D = null;           // données
let VIEW = null;        // conteneur

const fl = (name, cls = '') => {
  if (!name) return '—';
  return D.fBy.has(name) ? `<a class="fl ${cls}" href="#/f/${enc(name)}">${esc(name)}</a>` : esc(name);
};
const flList = str => (str ? String(str).split(/\s*,\s*/).map(x => fl(x)).join(', ') : '');
const rk = r => (r == null || r === '' ? '<span class="muted">—</span>' : `<span class="rk ${r <= 3 ? 'r' + r : ''}">${esc(r)}</span>`);
const wdl = (w, d, l) => `<span class="wdl"><b class="w">${w}</b> – <b class="d">${d}</b> – <b class="l">${l}</b></span>`;
const stack = (w, d, l, big = false) => {
  const t = w + d + l; if (!t) return '';
  return `<div class="stack ${big ? 'big' : ''}" title="${w} V · ${d} N · ${l} D"><i class="w" style="width:${100 * w / t}%"></i><i class="d" style="width:${100 * d / t}%"></i><i class="l" style="width:${100 * l / t}%"></i></div>`;
};
const miniBar = (p, max = 100) => `<span class="mini"><i style="width:${Math.max(0, Math.min(100, 100 * p / max))}%"></i></span>`;
const evol = e => (e == null ? '<span class="muted">—</span>' : e > 0 ? `<span class="pos">▲ ${e}</span>` : e < 0 ? `<span class="neg">▼ ${-e}</span>` : '<span class="muted">=</span>');

function bars(items, o = {}) {
  const max = o.max ?? Math.max(1, ...items.map(i => i.value));
  return `<div class="bars">${items.map(i => `
    <div class="br"><span class="lab" title="${esc(i.label)}">${i.html ?? esc(i.label)}</span>
    <span class="tr"><i style="width:${100 * i.value / max}%;--c:${i.color || 'var(--accent)'};${i.color ? 'background:' + i.color : ''}"></i></span>
    <span class="vl">${i.text ?? `<b>${N(i.value)}</b>`}</span></div>`).join('')}</div>`;
}

function columnsChart(items) {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<div class="cols">${items.map(i => `<div class="col" title="${esc(i.label)} : ${N(i.value)}"><b>${N(i.value)}</b><i style="height:${Math.max(2, 100 * i.value / max * .78)}%"></i><span>${esc(/^20\d\d\.\d$/.test(i.label) ? i.label.slice(2) : i.label)}</span></div>`).join('')}</div>`;
}

function rankLine(pts) {
  if (pts.length < 2) return '<p class="muted">Pas assez de saisons classées pour tracer une évolution.</p>';
  const W = 640, H = 200, l = 36, r = 16, t = 14, b = 26;
  const maxR = Math.max(...pts.map(p => p.rank)), ymax = Math.max(10, Math.ceil(maxR / 10) * 10);
  const x = i => l + i * (W - l - r) / (pts.length - 1);
  const y = v => t + (v - 1) / (ymax - 1) * (H - t - b);
  const best = Math.min(...pts.map(p => p.rank));
  const ticks = uniq([1, Math.round(ymax / 4), Math.round(ymax / 2), Math.round(3 * ymax / 4), ymax]);
  return `<svg class="line" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution du rang">
    ${ticks.map(v => `<line class="grid" x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('')}
    <polyline class="ln" points="${pts.map((p, i) => `${x(i)},${y(p.rank)}`).join(' ')}"/>
    ${pts.map((p, i) => `<circle class="dot ${p.rank === best ? 'best' : ''}" cx="${x(i)}" cy="${y(p.rank)}" r="4"><title>${esc(p.label)} : #${p.rank}</title></circle>
      <text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(p.label)}</text>`).join('')}
  </svg>`;
}


// rang réel combat par combat sur la saison en cours (échelle log : le haut du classement reste lisible)
function seasonCurve(f) {
  const c = (f.rank_curve || []).filter(p => p.rank != null);
  if (c.length < 2) return '<p class="muted">Pas encore de combat classé cette saison.</p>';
  const W = 680, H = 250, l = 40, r = 18, t = 16, b = 30;
  const maxR = Math.max(...c.map(p => p.rank)), lo = Math.log(1), hi = Math.log(Math.max(10, maxR * 1.1));
  const x = i => l + i * (W - l - r) / (c.length - 1);
  const y = v => t + (Math.log(v) - lo) / (hi - lo) * (H - t - b);
  const ticks = [1, 2, 3, 5, 10, 20, 30, 50, 100, 150, 200].filter(v => Math.log(v) <= hi);
  const best = Math.min(...c.map(p => p.rank));
  const tip = (p, k) => {
    if (p.i == null) return `Début de saison : rang ${p.rank} (ratio ${N(p.ratio)})`;
    if (p.i === 'now') return `Aujourd'hui : rang ${p.rank} (ratio ${N(p.ratio)})\nle rang a bougé depuis son dernier combat, à cause des combats des autres`;
    const g = D.fByI.get(p.i), opp = g ? (members(g.a).includes(f.name) ? g.b : g.a) : '?';
    const res = !g ? '' : g.draw ? 'Nul' : members(g.winner || '').includes(f.name) ? 'Victoire' : 'Défaite';
    return `Combat ${k} · ${res} vs ${opp}${g ? ` · ${g.comp} ${g.phase || ''}` : ''}\n${p.pts > 0 ? '+' : ''}${p.pts} pts → rang ${p.rank}, ratio ${N(p.ratio)}`;
  };
  const xt = c.length > 12 ? Math.ceil((c.length - 1) / 10) : 1;
  return `<svg class="line curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rang réel pendant la saison">
    ${ticks.map(v => `<line class="grid" x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l - 7}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    ${c.map((p, k) => (k % xt === 0 || k === c.length - 1) ? `<text x="${x(k)}" y="${H - 9}" text-anchor="middle">${c[k].i == null ? 'départ' : c[k].i === 'now' ? 'auj.' : (c[0].i == null ? k : k + 1)}</text>` : '').join('')}
    <polyline class="ln" points="${c.map((p, k) => `${x(k)},${y(p.rank)}`).join(' ')}"/>
    ${c.map((p, k0) => { const k = c[0].i == null ? k0 : k0 + 1; return `<circle class="dot ${p.i == null ? 'st' : p.i === 'now' ? 'now' : p.pts > 0 ? 'up' : p.pts < 0 ? 'dn' : 'eq'} ${p.rank === best && p.i != null && p.i !== 'now' ? 'best' : ''}" cx="${x(k0)}" cy="${y(p.rank)}" r="${c.length > 40 ? 3 : 4.5}"><title>${esc(tip(p, k))}</title></circle>`; }).join('')}
  </svg>
  <div class="rleg"><span><i style="background:var(--good)"></i>points gagnés</span><span><i style="background:var(--bad)"></i>points perdus</span><span><i style="background:var(--draw)"></i>0 point</span><span class="muted">survole un point pour le détail · meilleur rang : ${best}</span></div>`;
}

/* ───────────── table générique ───────────── */
// cols: [{k,l,v(r) valeur de tri/recherche, h(r) rendu html, n numérique, c classe td, t titre}]
function mkTable(host, o) {
  const st = { q: '', sort: o.sort ? o.sort.k : null, dir: o.sort ? o.sort.dir : 1, page: 0 };
  let rows = o.rows, view = rows;
  const ps = o.pageSize || 30;
  const cache = new WeakMap();
  const text = r => { let s = cache.get(r); if (s == null) { s = norm(o.text ? o.text(r) : o.cols.map(c => c.v ? c.v(r) : '').join(' ')); cache.set(r, s); } return s; };
  host.innerHTML = `<div class="tbar">${o.search === false ? '' : '<input type="search" class="tq" placeholder="Filtrer ce tableau…">'}<span class="tcount"></span>${o.extra || ''}</div>
    <div class="twrap"><table class="t"><thead><tr>${o.cols.map(c => `<th class="${c.n ? 'n' : ''}" data-k="${c.k}" title="${esc(c.t || '')}">${esc(c.l)}</th>`).join('')}</tr></thead><tbody></tbody></table></div><div class="pager"></div>`;
  const tb = $('tbody', host), pager = $('.pager', host), cnt = $('.tcount', host);
  function draw() {
    let v = rows;
    if (st.q) { const q = norm(st.q).split(/\s+/); v = v.filter(r => q.every(w => text(r).includes(w))); }
    if (st.sort) {
      const c = o.cols.find(c => c.k === st.sort);
      if (c) v = [...v].sort(by(r => { const x = c.v ? c.v(r) : null; return typeof x === 'string' ? norm(x) : x; }, st.dir));
    }
    view = v;
    const pages = Math.max(1, Math.ceil(v.length / ps));
    if (st.page >= pages) st.page = pages - 1;
    const slice = v.slice(st.page * ps, st.page * ps + ps);
    tb.innerHTML = slice.length ? slice.map(r => `<tr ${o.href ? `data-href="${esc(o.href(r))}"` : ''}>${o.cols.map(c => `<td class="${c.n ? 'n' : ''} ${c.c || ''}">${c.h ? c.h(r) : N(c.v(r))}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${o.cols.length}" class="empty">Aucun résultat</td></tr>`;
    cnt.textContent = `${N(v.length)} ligne${v.length > 1 ? 's' : ''}${v.length !== rows.length ? ` sur ${N(rows.length)}` : ''}`;
    pager.innerHTML = pages > 1 ? `<button data-p="-1" ${st.page === 0 ? 'disabled' : ''}>←</button><span>Page ${st.page + 1} / ${pages}</span><button data-p="1" ${st.page >= pages - 1 ? 'disabled' : ''}>→</button>` : '';
    $$('th', host).forEach(th => th.setAttribute('aria-sort', th.dataset.k === st.sort ? (st.dir > 0 ? 'ascending' : 'descending') : 'none'));
  }
  host.addEventListener('click', e => {
    const th = e.target.closest('th');
    if (th && host.contains(th)) { const k = th.dataset.k; if (st.sort === k) st.dir *= -1; else { st.sort = k; st.dir = o.cols.find(c => c.k === k).n ? -1 : 1; } st.page = 0; draw(); return; }
    const b = e.target.closest('.pager button');
    if (b) { st.page += +b.dataset.p; draw(); return; }
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a')) location.hash = tr.dataset.href;
  });
  const q = $('.tq', host);
  if (q) q.addEventListener('input', () => { st.q = q.value; st.page = 0; draw(); });
  draw();
  return { set(r) { rows = r; st.page = 0; draw(); }, get view() { return view; } };
}

/* ───────────── préparation des données ───────────── */
function prep(data) {
  D = data;
  D.F = D.fighters;
  D.fBy = new Map(D.F.map(f => [f.name, f]));
  D.fights = D.fights.map(a => Object.fromEntries(D.fcols.map((c, i) => [c, a[i]])));
  D.fByI = new Map(D.fights.map(f => [f.i, f]));
  D.fightsBy = new Map();
  for (const f of D.fights) {
    const names = f.team ? [...members(f.a), ...members(f.b)] : [f.a, f.b];
    for (const n of names) { if (!D.fightsBy.has(n)) D.fightsBy.set(n, []); D.fightsBy.get(n).push(f); }
  }
  D.compName = {};
  for (const c of D.comps.competitions) if (c.Code && c.Code !== '—') D.compName[c.Code] = c['Compétition'];
  for (const p of D.palmares) if (p.Code && !D.compName[p.Code]) D.compName[p.Code] = p['Compétition'];
  D.importance = Object.fromEntries(D.comps.competitions.filter(c => typeof c['Classement Importance'] === 'number').map(c => [c.Code, c['Classement Importance']]));
  D.universesList = Object.entries(D.F.reduce((m, f) => (m[f.universe] = (m[f.universe] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  // matrice inter-univers
  const M = {};
  for (const f of D.fights) {
    if (f.team || f.draw || !f.winner) continue;
    const ua = D.fBy.get(f.a)?.universe, ub = D.fBy.get(f.b)?.universe;
    if (!ua || !ub) continue;
    const wu = D.fBy.get(f.winner)?.universe;
    for (const [x, y] of [[ua, ub], [ub, ua]]) {
      const k = x + '|' + y; M[k] = M[k] || { w: 0, n: 0 }; M[k].n++; if (wu === x) M[k].w++;
    }
  }
  D.uMatrix = M;
}

/* ───────────── composants visuels ───────────── */
const CCOL = ['#e3b23c', '#2f7cf0', '#e8473b', '#2fb36c', '#8b5cf0', '#f2862b', '#15b3c2', '#e9489b', '#9acb2c', '#d9622b', '#4d9de0', '#c04fd6', '#3fbf9f', '#f25c6e'];
const initials = n => {
  const w = String(n || '?').replace(/[^\p{L}\s-]/gu, '').split(/[\s-]+/).filter(Boolean);
  return (((w[0] || '?')[0] || '') + ((w.length > 1 ? w[w.length - 1][0] : (w[0] || '')[1]) || '')).toUpperCase();
};
const av = (name, s = 36) => `<span class="av" style="--c:${uc(D.fBy.get(name)?.universe)};--s:${s}px" title="${esc(name)}">${esc(initials(name))}</span>`;
const fchip = (name, extra = '', cls = '') => (D.fBy.has(name)
  ? `<a class="fchip ${cls}" href="#/f/${enc(name)}">${av(name, 26)}<span>${esc(name)}${extra}</span></a>`
  : `<span class="fchip ${cls}"><span class="av" style="--c:#64748b;--s:26px">${esc(initials(name))}</span><span>${esc(name)}${extra}</span></span>`);
const who = (name, sub = '', s = 38) => `<div class="who">${av(name, s)}<div style="min-width:0">${fl(name)}${sub ? `<div class="sub">${sub}</div>` : ''}</div></div>`;
const compKey = c => (c.Code && c.Code !== '—' ? c.Code : c['Compétition']);
const compColor = c => CCOL[Math.max(0, D.comps.competitions.indexOf(c)) % CCOL.length];
const compEmoji = c => (/Duo/.test(c.Format || '') ? 'DUO' : /Équipe/.test(c.Format || '') ? 'EQ' : String(c['Compétition'] || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase());
const findComp = key => D.comps.competitions.find(c => compKey(c) === key);

function donut(items, o = {}) {
  const tot = sum(items, i => i.value) || 1, r = 70, C = 2 * Math.PI * r; let off = 0;
  const arcs = items.map(i => {
    const len = C * i.value / tot, s = `<circle cx="100" cy="100" r="${r}" fill="none" stroke="${i.color}" stroke-width="30" stroke-dasharray="${Math.max(0.1, len - 2)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 100 100)"><title>${esc(i.label)} : ${N(i.value)} (${P(i.value, tot, 0)})</title></circle>`;
    off += len; return s;
  }).join('');
  return `<div class="donut"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="${r}" fill="none" stroke="var(--panel2)" stroke-width="30"/>${arcs}
    <text class="t1" x="100" y="104">${N(o.center ?? tot)}</text><text class="t2" x="100" y="122">${esc(o.sub || 'total')}</text></svg>
    <ul class="legend">${items.map(i => `<li><i style="--c:${i.color}"></i><span>${i.html ?? esc(i.label)}</span><b>${N(i.value)}</b><span class="p">${P(i.value, tot, 0)}</span></li>`).join('')}</ul></div>`;
}

const STATS = ['Health', 'Durability', 'Speed', 'Tempo', 'Strength'];
function statMax() {
  if (D._smax) return D._smax;
  D._smax = {}; D._savg = {};
  for (const k of STATS) {
    const v = D.F.map(f => f.stats?.[k]).filter(x => x != null);
    D._smax[k] = Math.max(...v); D._savg[k] = sum(v) / v.length;
  }
  return D._smax;
}
// series: [{label,color,stats,dashed}]  — pentagone normalisé sur le max du roster
function radar(series, o = {}) {
  const mx = statMax(), cx = 160, cy = 150, R = 100, n = 5;
  const pt = (i, v, r = R) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * r * v, cy + Math.sin(a) * r * v]; };
  const poly = (vals, r) => vals.map((v, i) => pt(i, v, r).join(',')).join(' ');
  const rings = [0.25, 0.5, 0.75, 1].map(k => `<polygon class="ring" points="${poly(STATS.map(() => k), R)}"/>`).join('');
  const axes = STATS.map((_, i) => `<line class="ax" x1="${cx}" y1="${cy}" x2="${pt(i, 1)[0]}" y2="${pt(i, 1)[1]}"/>`).join('');
  const single = series.length === 1 || o.values;
  const labels = STATS.map((k, i) => {
    const [x, y] = pt(i, 1.2);
    const vals = o.values ? series.filter(s => !s.dashed).map(s => N(s.stats[k])).join(' · ') : '';
    return `<text class="lb" x="${x}" y="${y - 2}">${k}</text>${vals ? `<text class="vl" x="${x}" y="${y + 11}">${vals}</text>` : ''}`;
  }).join('');
  const shapes = series.map(s => {
    const vals = STATS.map(k => (s.stats?.[k] || 0) / mx[k]);
    return `<polygon points="${poly(vals, R)}" fill="${s.dashed ? 'none' : s.color}" fill-opacity="${s.dashed ? 0 : 0.24}" stroke="${s.color}" stroke-width="${s.dashed ? 1.5 : 2.6}" ${s.dashed ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round"/>${s.dashed ? '' : vals.map((v, i) => `<circle cx="${pt(i, v)[0]}" cy="${pt(i, v)[1]}" r="3.6" fill="${s.color}"><title>${esc(s.label)} · ${STATS[i]} : ${N(s.stats[STATS[i]])}</title></circle>`).join('')}`;
  }).join('');
  return `<svg class="radar" viewBox="-10 0 340 300" role="img" aria-label="Pentagone de stats">${rings}${axes}${shapes}${labels}</svg>
    <div class="rleg">${series.map(s => `<span><i style="background:${s.color};${s.dashed ? 'opacity:.5' : ''}"></i>${esc(s.label)}</span>`).join('')}</div>`;
}
const avgStats = () => { statMax(); return { ...D._savg }; };

// podium + lignes (liste de {f, value, text, sub})
function podium(list, o = {}) {
  const top = list.slice(0, 3), order = [1, 0, 2].filter(i => top[i]);
  const med = ['1', '2', '3'];
  return `<div class="podium">${order.map(i => { const x = top[i], f = x.f; return `<a class="pod p${i + 1}" style="--c:${uc(f.universe)};order:${i === 1 ? 0 : i === 0 ? 1 : 2}" href="#/f/${enc(f.name)}">
    <span class="medal">${med[i]}</span>${av(f.name, i === 0 ? 74 : 60)}<div class="nm">${esc(f.name)}</div>${chip(f.universe)}
    <div class="big">${x.text ?? N(x.value)}</div><div class="sub">${x.sub || ''}</div></a>`; }).join('')}</div>`;
}
function rowbars(list, o = {}) {
  const max = Math.max(1, ...list.map(x => x.value));
  return `<div>${list.map((x, k) => { const f = x.f; return `<div class="rowbar" style="--c:${uc(f.universe)}"><span class="rk ${(o.start || 1) + k <= 3 ? 'r' + ((o.start || 1) + k) : ''}">${(o.start || 1) + k}</span>${av(f.name, 36)}
    <div style="min-width:0">${fl(f.name)}<div class="sub muted sm">${x.sub || esc(f.universe)}</div></div><div class="tr"><i style="width:${100 * x.value / max}%"></i></div><span class="val">${x.text ?? N(x.value)}</span></div>`; }).join('')}</div>`;
}


/* ───────────── temps des manches (combats en BO) ─────────────
   Stockés dans la note du combat : « Manches : A 12' · B 34' · A 20' » (A / B = vainqueur de la manche). */
function parseManches(note) {
  const m = /Manches?\s*:\s*([^|]*)/i.exec(note || ''); if (!m) return [];
  return [...m[1].matchAll(/\b([AB])\s*(\d+)/g)].map(x => ({ w: x[1], t: +x[2] }));
}
const manchesNote = list => (list.length ? 'Manches : ' + list.map(x => `${x.w} ${x.t}'`).join(' · ') : '');
const mancheRow = (a, b) => `<div class="mrow"><span class="muted sm mi"></span><div class="seg sm"><button type="button" data-w="A">${esc(a)}</button><button type="button" data-w="B">${esc(b)}</button></div><input type="number" min="1" max="300" placeholder="min" class="mtm"><button type="button" class="mdel" title="Retirer cette manche" aria-label="Retirer cette manche">×</button></div>`;
const mancheEditor = (a, b, n = 3) => `<details class="mtimes"><summary>⏱ Temps des manches</summary><div class="mrows">${Array.from({ length: n }, () => mancheRow(a, b)).join('')}</div><button type="button" class="btn ghost xs madd" data-a="${esc(a)}" data-b="${esc(b)}">+ manche</button></details>`;
function readManches(root) {
  if (!root) return [];
  const rows = $$('.mrow', root).map(r => ({ w: r.querySelector('.seg .on')?.dataset.w, t: r.querySelector('.mtm').value })).filter(r => r.w || r.t);
  if (rows.some(r => !r.w || !r.t)) throw new Error('Chaque manche notée doit avoir un vainqueur et une durée.');
  return rows.map(r => ({ w: r.w, t: +r.t }));
}
// clic dans un éditeur de manches : choix du vainqueur, ajout d'une ligne ; renvoie true si le clic a été traité
function mancheClick(e, onChange) {
  const ed = e.target.closest('.mtimes'); if (!ed) return false;
  const btn = e.target.closest('.mrow .seg button');
  if (btn) { $$('button', btn.parentNode).forEach(b => b.classList.toggle('on', b === btn)); onChange && onChange(ed); return true; }
  const del = e.target.closest('.mdel');
  if (del) { del.closest('.mrow').remove(); onChange && onChange(ed); return true; }
  const add = e.target.closest('.madd');
  if (add) { $('.mrows', ed).insertAdjacentHTML('beforeend', mancheRow(add.dataset.a, add.dataset.b)); return true; }
  return e.target.closest('summary') ? false : true;
}
const manchesLine = f => { const l = parseManches(f?.note); return l.length ? `<div class="muted sm mtl">⏱ ${l.map(x => `${esc((x.w === 'A' ? f.a : f.b).split(' ')[0])} ${x.t}′`).join(' · ')}</div>` : ''; };

/* ───────────── pronostic & barème ───────────── */
const mean = a => (a && a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const h2hOf = (a, b) => {
  const fs = (D.fightsBy.get(a) || []).filter(f => !f.team && ((f.a === a && f.b === b) || (f.a === b && f.b === a)));
  return { fs, wa: fs.filter(f => f.winner === a).length, wb: fs.filter(f => f.winner === b).length, d: fs.filter(f => f.draw).length };
};
function proba(A, B) {
  const M = D.model, w = M.weights, U = M.unranked;
  const ra = typeof A.rank === 'number' ? A.rank : U, rb = typeof B.rank === 'number' ? B.rank : U;
  const h = h2hOf(A.name, B.name);
  const fa = mean(A.form) ?? 0.5, fb = mean(B.form) ?? 0.5;
  const x = [Math.log(rb) - Math.log(ra), fa - fb, (h.wa - h.wb) / (h.wa + h.wb + h.d + 2)];
  for (const s of STATS) x.push(A.stats && B.stats ? ((A.stats[s] || 0) - (B.stats[s] || 0)) / M.sd[s] : 0);
  const sig = z => 1 / (1 + Math.exp(-z));
  const z = x.reduce((s, v, i) => s + v * w[i], 0), p = sig(z);
  // poids de chaque facteur = variation de la proba si on le neutralise
  const parts = M.features.map((k, i) => ({ k, d: p - sig(z - x[i] * w[i]) }));
  const grp = { 'Rang réel': parts[0].d, 'Forme (5 derniers)': parts[1].d, 'Historique du duel': parts[2].d, 'Stats': parts.slice(3).reduce((s, q) => s + q.d, 0) };
  return { p, grp, h, fa, fb };
}
// barème UAF sur les rangs de départ de la saison (±3 si non classé)
function bareme(ra, rb, aWins) {
  if (ra == null || rb == null) return 3;
  const d = Math.abs(rb - ra);
  if (d <= 10) return 3;
  const favWins = aWins ? ra < rb : rb < ra;
  return favWins ? (d <= 20 ? 2 : 1) : 3 + Math.ceil((d - 10) / 10);
}
const formBox = f => `<span class="form">${(f.form || []).map(r => `<i class="${r === 1 ? 'w' : r === 0 ? 'l' : 'd'}" title="${r === 1 ? 'Victoire' : r === 0 ? 'Défaite' : 'Nul'}">${r === 1 ? 'V' : r === 0 ? 'D' : 'N'}</i>`).join('') || '<span class="muted">—</span>'}</span>`;
const avgT = a => (a && a.length ? Math.round(mean(a)) + ' min' : '—');
const pct0 = p => Math.round(100 * p) + ' %';

/* ───────────── pages ───────────── */
const PAGES = [
  { g: 'Vue d’ensemble', items: [['', '', 'Accueil']] },
  { g: 'Combattants', items: [['fighters', '', 'Combattants'], ['h2h', '', 'Face-à-face'], ['fights', '', 'Historique des combats']] },
  { g: 'Compétitions', items: [['calendar', '', 'Calendrier'], ['competitions', '', 'Compétitions'], ['palmares', '', 'Palmarès'], ['awards', '', 'Récompenses'], ['leagues', '', 'Ligues']] },
  { g: 'Univers & équipes', items: [['universes', '', 'Univers'], ['teams', '', 'Équipes & sélections'], ['future', '', 'Futurs licenciés']] },
  { g: 'Coulisses', items: [['psp', '', 'Patchs (PSP)'], ['arenas', '', 'Arènes']] },
  { g: 'Gestion', items: [['saisie', '', 'Saisie des combats']] },
];
const ROUTES = {};

function setView(html, after) {
  if (STATIC) html = html.replace(/>Organisation<\/a>/g, '>En direct</a>').replace(/Le résultat est écrit dans l’Historique des combats[^.]*\.\s*/g, '');
  VIEW.innerHTML = html;
  window.scrollTo(0, 0);
  if (after) after();
}
const head = (title, sub, crumbs = '') => `<div class="ph"><div>${crumbs ? `<div class="crumbs">${crumbs}</div>` : ''}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div></div>`;
const card = (title, body, extra = '', cls = '') => `<section class="card ${cls}"><div class="chead"><h2>${title}</h2>${extra}</div>${body}</section>`;
const kpi = (v, l, small = '', cls = '') => `<div class="kpi ${cls}"><b>${v}</b><span>${l}</span>${small ? `<small>${small}</small>` : ''}</div>`;
const tabsHtml = (tabs, cur) => `<div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const sel = (id, label, opts, cur = '') => `<select id="${id}" aria-label="${esc(label)}"><option value="">${esc(label)}</option>${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;
const lastFights = (name, n = 12) => (D.fightsBy.get(name) || []).slice(0, n);

function fightLine(f, me) {
  const mine = f.team ? (members(f.a).includes(me) ? f.a : f.b) : me;
  const opp = f.a === mine ? f.b : f.a;
  const res = f.draw ? ['Nul', 'draw'] : f.winner === mine ? ['Victoire', 'good'] : ['Défaite', 'bad'];
  const mate = f.team ? members(mine).filter(x => x !== me) : [];
  const vs = f.team ? members(opp).map(x => fl(x)).join(' & ') : fl(opp);
  return `<div class="li"><span class="tag ${res[1]}" style="min-width:68px;text-align:center">${res[0]}</span>
    <div class="grow"><div>vs ${vs}${mate.length ? ` <span class="muted sm">· avec ${mate.map(x => fl(x)).join(', ')}</span>` : ''}</div><div class="sub">${esc(f.comp)} · ${esc(f.phase || '')} · ${esc(f.season)}${f.score ? ' · ' + esc(f.score) : ''}</div></div></div>`;
}

/* ═════════ ACCUEIL ═════════ */
ROUTES[''] = () => {
  const m = D.meta, steps = D.calendar.steps;
  const done = steps.filter(s => /Termin/.test(s.status || '')).length;
  const next = steps.find(s => /Prochaine/.test(s.status || ''));
  const top = [...D.F].filter(f => typeof f.rank === 'number').sort(by(f => f.rank)).slice(0, 10);
  const leaders = D.F.filter(f => f.played >= 30).sort(by(f => f.winpct, -1)).slice(0, 8);
  const titled = [...D.F].sort(by(f => f.titles_total, -1)).slice(0, 8);
  const latestSeason = uniq(D.palmares.map(p => p.Saison)).sort(cmpSeason)[0];
  const latest = D.palmares.filter(p => p.Saison === latestSeason);
  const latestMain = latest.filter(p => p.Code !== 'LP').sort(by(p => D.importance[p.Code] ?? 99));
  const nLP = latest.length - latestMain.length;
  const tu = {}; for (const p of D.palmares) { const u = p['Univers crédité']; if (u && u !== 'Mixte') tu[u] = (tu[u] || 0) + 1; }
  const nonLP = D.palmares.filter(p => p.Code !== 'LP').length;
  const recents = D.fights.filter(f => !f.team).slice(0, 8);
  const tlist = x => x.map(f => ({ f, value: f.ratio, text: N(f.ratio), sub: `${P(f.w, f.played)} V · <i class="ico ico-tro"></i>${f.titles_total}` }));
  const tl = tlist(top);

  setView(`
  <section class="hero">
    <div class="eyebrow">Saison en cours</div>
    <h1>${esc(D.calendar.title || 'Saison ' + m.season).replace(/^📆\s*/, '')}</h1>
    <div class="segs">${steps.map((s, i) => `<i class="${i < done ? 'on' : s === next ? 'nx' : ''}" title="${esc(s.n + '. ' + s.event)}"></i>`).join('')}</div>
    <div class="row"><span>${done} étapes terminées sur ${steps.length} (${P(done, steps.length, 0)})</span>
      <span>${next ? `Prochaine étape : <b style="color:var(--text)">${esc(next.event)}</b> (n°${next.n})` : ''}</span></div>
    ${liveStrip()}
  </section>
  <div class="kpis">
    ${kpi(N(m.n_fighters), 'combattants licenciés', `${D.universesList.length} univers`)}
    ${kpi(N(m.n_fights_1v1), 'combats 1 contre 1', `+ ${N(m.n_fights - m.n_fights_1v1)} par équipes`)}
    ${kpi(N(m.seasons.length), 'saisons enregistrées', `${m.seasons[m.seasons.length - 1]} → ${m.seasons[0]}`)}
    ${kpi(P(m.n_draws, m.n_fights_1v1), 'de matchs nuls', `${N(m.n_draws)} nuls`)}
    ${kpi(N(m.fav_win_pct).replace(/ |\s/g, '') + ' %', 'le mieux classé gagne', `sur ${N(m.fav_n)} combats`, 'gold')}
    ${kpi(N(nonLP), 'titres hors ligues', `+ ${N(D.palmares.length - nonLP)} titres de ligue`)}
  </div>

  <div class="grid g-12 mt ast">
    ${card('Top 10 du classement', podium(tl) + rowbars(tl.slice(3), { start: 4 }), '<a href="#/fighters" class="sm">Tout le classement →</a>')}
    <div class="grid" style="align-content:start">
      ${card('Titres par univers', donut(Object.entries(tu).sort((a, b) => b[1] - a[1]).map(([u, v]) => ({ label: u, html: chip(u), value: v, color: uc(u) })), { sub: 'titres' }), '<span class="muted sm">palmarès complet</span>')}
    </div>
  </div>

  <div class="grid g2 mt ast">
    ${card('Meilleurs % de victoires', rowbars(leaders.slice(0, 6).map(f => ({ f, value: f.winpct, text: P(f.w, f.played), sub: `${wdl(f.w, f.d, f.l)}` }))), '<span class="muted sm">min. 30 combats</span>')}
    ${card('Les plus titrés', rowbars(titled.slice(0, 6).map(f => ({ f, value: f.titles_total, text: '<i class="ico ico-tro"></i>' + f.titles_total, sub: `${f.awards_total} récompenses` }))))}
  </div>
  <div class="grid g3 mt ast">
    ${card(`Derniers titres · ${esc(latestSeason)}`, `<div class="list">${latestMain.slice(0, 6).map(p => `<div class="li"><span class="tag gold" style="min-width:44px;text-align:center">${esc(p.Code)}</span><div class="grow">${fl(p.winner)}<div class="sub">${esc(p['Compétition'])}</div></div></div>`).join('')}${nLP ? `<div class="li"><span class="tag" style="min-width:44px;text-align:center">LP</span><div class="grow">${nLP} champions de ligue<div class="sub"><a href="#/leagues">Voir les ligues</a></div></div></div>` : ''}</div>`, '<a href="#/palmares" class="sm">Palmarès →</a>')}
    ${card('Rivalités les plus jouées', `<div class="list">${D.rivalries.slice(0, 5).map(r => `<div class="li">${av(r.a, 30)}<div class="grow"><a class="fl" href="#/h2h/${enc(r.a)}/${enc(r.b)}">${esc(r.a)} <span class="muted">vs</span> ${esc(r.b)}</a><div class="sub">${r.n} combats</div></div><span class="val">${r.wa}–${r.wb}</span>${av(r.b, 30)}</div>`).join('')}</div>`)}
    ${card('Derniers combats', `<div class="list">${recents.slice(0, 5).map(f => `<div class="li"><div class="grow"><div>${f.winner === f.a ? '<b>' + fl(f.a) + '</b>' : fl(f.a)} <span class="muted">vs</span> ${f.winner === f.b ? '<b>' + fl(f.b) + '</b>' : fl(f.b)}</div><div class="sub">${esc(f.comp)} · ${esc(f.phase || '')}</div></div>${f.draw ? '<span class="tag draw">Nul</span>' : ''}</div>`).join('')}</div>`, '<a href="#/fights" class="sm">Tout →</a>')}
  </div>  </div>`);
};

/* ═════════ COMBATTANTS ═════════ */
ROUTES.fighters = () => {
  let preset = 'rank', uni = '';
  const tcodes = ['UAF', 'RC', 'PC', 'FC', 'AC', 'WC', 'SC', 'CC', 'LP', 'CCC', 'CDC', 'ITC', 'ISC', 'USF', 'FF', 'UDP', 'LC', 'LSC', 'IGC']
    .filter(c => D.F.some(f => f.title_counts[c]));
  const acodes = ['MC', '1st', 'CF', 'CA', 'MVP', 'BF'];
  const aLab = { MC: 'Meilleur combattant', '1st': '1er du classement', CF: 'Favori des fans', CA: 'Combat de la saison', MVP: 'MVP de compétition', BF: 'Meilleur combat de compétition' };
  const maxT = c => Math.max(1, ...D.F.map(f => f.title_counts[c] || 0)), maxA = c => Math.max(1, ...D.F.map(f => f.award_counts[c] || 0));
  const heat = (n, max, col) => (n ? `<span class="hc" style="--a:${n / max};--hc:${col}">${n}</span>` : '<span class="hc z">·</span>');
  const base = [
    { k: 'name', l: 'Combattant', v: r => r.name, h: r => `<div class="who">${av(r.name, 30)}<a class="fl" href="#/f/${enc(r.name)}">${esc(r.name)}</a></div>`, c: 'nw' },
    { k: 'uni', l: 'Univers', v: r => r.universe, h: r => chip(r.universe) },
  ];
  const rk0 = { k: 'rank', l: '#', n: 1, v: r => r.rank, h: r => rk(r.rank) };
  const presets = {
    rank: ['Classement', [rk0, ...base,
      { k: 'ratio', l: 'Ratio', n: 1, v: r => r.ratio, h: r => `<b>${N(r.ratio)}</b>` },
      { k: 'ccs', l: 'CCS', n: 1, v: r => r.ccs }, { k: 'pcs', l: 'PCS', n: 1, v: r => r.pcs },
      { k: 'rc', l: 'Combats classés', n: 1, v: r => r.ranked_fights },
      { k: 'ev', l: 'Évol. vs départ', n: 1, v: r => r.evol, h: r => evol(r.evol) },
      { k: 'live', l: 'Rang live', n: 1, v: r => (typeof r.rank_live === 'number' ? r.rank_live : null), h: r => (r.rank_live ?? '—') },
      { k: 'cat', l: 'Catégorie', v: r => r.category, c: 'nw' }]],
    bilan: ['Bilan des combats', [rk0, ...base,
      { k: 'p', l: 'Combats', n: 1, v: r => r.played },
      { k: 'wdl', l: 'V – N – D', v: r => r.w, h: r => wdl(r.w, r.d, r.l) },
      { k: 'bar', l: '', v: r => r.winpct, h: r => stack(r.w, r.d, r.l), c: 'nw' },
      { k: 'wp', l: '% victoires', n: 1, v: r => r.winpct, h: r => `<b>${P(r.w, r.played)}</b>` },
      { k: 'dp', l: '% nuls', n: 1, v: r => pv(r.d, r.played), h: r => P(r.d, r.played) },
      { k: 'fin', l: 'Finales perdues', n: 1, v: r => r.finals.length }]],
    titres: ['Titres & récompenses', [rk0, ...base,
      { k: 'tt', l: 'Titres', n: 1, v: r => r.titles_total, h: r => (r.titles_total ? `<span class="tag gold" style="font-size:13px"><i class="ico ico-tro"></i>${r.titles_total}</span>` : '<span class="muted">—</span>') },
      { k: 'fin', l: 'Finales', n: 1, v: r => r.finals.length, h: r => (r.finals.length ? `<span class="tag"><i class="ico ico-sil"></i>${r.finals.length}</span>` : '<span class="muted">—</span>') },
      ...tcodes.map(c => ({ k: 't' + c, l: c, t: D.compName[c] || c, n: 1, v: r => r.title_counts[c] || 0, h: r => heat(r.title_counts[c], maxT(c), '#f59e0b') })),
      { k: 'aw', l: 'Récomp.', n: 1, v: r => r.awards_total, h: r => (r.awards_total ? `<span class="tag good" style="font-size:13px"><i class="ico ico-med"></i>${r.awards_total}</span>` : '<span class="muted">—</span>') },
      ...acodes.map(c => ({ k: 'a' + c, l: c, t: aLab[c], n: 1, v: r => r.award_counts[c] || 0, h: r => heat(r.award_counts[c], maxA(c), '#10b981') }))]],
    stats: ['Stats de combat', [rk0, ...base,
      ...STATS.map(s => ({ k: s, l: s, n: 1, v: r => r.stats?.[s], h: r => (r.stats ? N(r.stats[s]) : '—') })),
      { k: 'cat', l: 'Catégorie', v: r => r.category, c: 'nw' },
      { k: 'psp', l: 'Dernier PSP', v: r => r.psp_type, h: r => (r.psp_type && r.psp_type !== 'NONE' ? `<span class="tag">${esc(r.psp_type)}</span> <span class="muted sm">${esc(r.psp_last)}</span>` : '<span class="muted">—</span>') }]],
  };
  const draw = () => {
    const rows = D.F.filter(f => !uni || f.universe === uni);
    $('#fpod').innerHTML = preset === 'titres'
      ? `<div class="grid g2" style="margin-bottom:16px">${card('Les plus titrés', podium([...rows].sort(by(f => f.titles_total, -1)).slice(0, 3).map(f => ({ f, value: f.titles_total, text: '<i class="ico ico-tro"></i>' + f.titles_total, sub: `${f.finals.length} finales perdues` }))))}${card('Les plus récompensés', podium([...rows].sort(by(f => f.awards_total, -1)).slice(0, 3).map(f => ({ f, value: f.awards_total, text: '<i class="ico ico-med"></i>' + f.awards_total, sub: `${f.titles_total} titres` }))))}</div>` : '';
    mkTable($('#ft'), { rows, cols: presets[preset][1], pageSize: 40, sort: preset === 'titres' ? { k: 'tt', dir: -1 } : { k: 'rank', dir: 1 }, href: r => '/f/' + enc(r.name), text: r => `${r.name} ${r.universe} ${r.category || ''}` });
  };
  setView(`${head('Combattants', 'Les 160 combattants licenciés : classement, bilans, trophées et stats. Clique sur une ligne pour ouvrir sa fiche.')}
    ${tabsHtml(Object.entries(presets).map(([k, v]) => [k, v[0]]), preset)}
    <div class="filters"><button class="pill on" data-u="">Tous les univers</button>${D.universesList.map(u => `<button class="pill" data-u="${esc(u)}" style="--c:${uc(u)}">${esc(u)}</button>`).join('')}</div>
    <div id="fpod"></div><div id="ft"></div>`, () => {
    draw();
    $$('.tabs button').forEach(b => b.onclick = () => { preset = b.dataset.tab; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
    $$('.filters .pill').forEach(b => b.onclick = () => { uni = b.dataset.u; $$('.filters .pill').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  });
};

/* ═════════ FICHE COMBATTANT ═════════ */
ROUTES.f = ([name]) => {
  const f = D.fBy.get(name);
  if (!f) return setView(head('Combattant introuvable', `« ${esc(name)} » n’existe pas dans le classeur.`) + '<a href="#/fighters">← Retour aux combattants</a>');
  const pts = f.rank_history.map(h => ({ label: h.season, rank: h.rank }));
  if (typeof f.rank === 'number') pts.push({ label: 'Actuel', rank: f.rank });
  const opps = f.opponents.map(o => ({ ...o, n: o.w + o.d + o.l, p: pv(o.w, o.w + o.d + o.l) }));
  const best = opps.filter(o => o.n >= 3).sort((a, b) => b.p - a.p || b.n - a.n).slice(0, 5);
  const worst = opps.filter(o => o.n >= 3).sort((a, b) => a.p - b.p || b.n - a.n).slice(0, 5);
  const most = [...opps].sort((a, b) => b.n - a.n).slice(0, 5);
  const oppLine = o => `<div class="li">${av(o.name, 30)}<div class="grow">${fl(o.name)}</div><span class="wdl">${wdl(o.w, o.d, o.l)}</span><span class="muted sm" style="min-width:48px;text-align:right">${P(o.w, o.n, 0)}</span></div>`;
  const comps = Object.entries(f.by_comp).map(([k, v]) => ({ k, ...v, n: v.w + v.d + v.l })).sort(by(x => x.n, -1));
  const seasons = Object.entries(f.by_season).map(([k, v]) => ({ k, ...v, n: v.w + v.d + v.l })).sort((a, b) => cmpSeason(a.k, b.k));
  const rowBilan = x => `<tr><td>${esc(x.k)}</td><td class="n">${x.n}</td><td>${wdl(x.w, x.d, x.l)}</td><td style="min-width:110px">${stack(x.w, x.d, x.l)}</td><td class="n">${P(x.w, x.n, 0)}</td></tr>`;
  const mini = rows => `<div class="twrap"><table class="t"><thead><tr><th>&nbsp;</th><th class="n">Combats</th><th>V – N – D</th><th></th><th class="n">% V</th></tr></thead><tbody>${rows.map(rowBilan).join('')}</tbody></table></div>`;
  const chipsT = f.titles.slice().sort((a, b) => cmpSeason(a.season, b.season)).map(t => `<span class="tag gold" title="${esc(t.comp)}${t.with ? ' — avec ' + esc(t.with) : ''}">${esc(t.season)} · ${esc(t.code)}</span>`).join('');
  const chipsF = f.finals.slice().sort((a, b) => cmpSeason(a.season, b.season)).map(t => `<span class="tag" title="${esc(t.comp)}">${esc(t.season)} · ${esc(t.code)}</span>`).join('');
  const chipsA = f.awards.slice().sort((a, b) => cmpSeason(a.season, b.season)).map(a => `<span class="tag good" title="${esc(a.label)}${a.comp ? ' — ' + esc(a.comp) : ''}${a.vs ? ' vs ' + esc(a.vs) : ''}">${esc(a.season)} · ${esc(a.code)}</span>`).join('');
  const lg = f.leagues.slice().sort((a, b) => cmpSeason(a.season, b.season)).map(l => `<div class="li"><span class="tag ${l.result === 'Champion' ? 'gold' : /Promu/.test(l.result) ? 'good' : /Relégu/.test(l.result) ? 'bad' : ''}" style="min-width:104px;text-align:center">${esc(l.result)}</span><div class="grow">${esc(l.league)}<div class="sub">${esc(l.season)}</div></div></div>`).join('');
  const tm = f.teams.slice().sort((a, b) => cmpSeason(a.season, b.season)).map(t => `<div class="li"><span class="tag">${esc(t.code)}</span><div class="grow">${esc(t.team)}<div class="sub">${esc(t.season)}${t.note ? ' · ' + esc(t.note) : ''}${t.played === 'Non' ? ' · n’a pas joué' : ''}</div></div></div>`).join('');
  const ps = f.psp.map(p => `<div class="li"><span class="tag">${esc(p.Type || '?')}</span><div class="grow">Patch ${esc(p.Patch)} · ${esc(p.Saison)}<div class="sub">${esc(p['Stats avant'] ? p['Stats avant'] + ' → ' + p['Stats après'] : p.Note || '')}</div></div></div>`).join('');
  const c = uc(f.universe);
  setView(`
  <div class="crumbs"><a href="#/fighters">Combattants</a> › ${esc(f.name)}</div>
  <section class="banner" style="--c:${c}"><div class="row">
    <div class="lead">${av(f.name, 84)}<div><h1 style="margin:0 0 8px">${esc(f.name)}</h1>
      <div class="tags">${chip(f.universe)}${f.division ? `<span class="tag">Division ${f.division}</span>` : ''}${f.category ? `<span class="tag">${esc(f.category)}</span>` : ''}${f.psp_type && f.psp_type !== 'NONE' ? `<span class="tag">Dernier PSP : ${esc(f.psp_type)} (${esc(f.psp_last)})</span>` : ''}</div></div></div>
    <div class="bigrank"><div><b>${N(f.rank)}</b><span>Rang réel</span></div><div><b>${esc(f.rank_live ?? '—')}</b><span>Rang live</span></div><div><b class="${f.evol > 0 ? 'pos' : f.evol < 0 ? 'neg' : ''}">${f.evol == null ? '—' : (f.evol > 0 ? '+' : '') + f.evol}</b><span>Évol. départ</span></div></div>
  </div></section>
  <div class="kpis">
    ${kpi(N(f.played), 'combats', wdl(f.w, f.d, f.l) + (f.played_team ? `<div style="margin-top:4px">dont ${f.played_team} en duo / équipe</div>` : ''))}
    ${kpi(P(f.w, f.played), 'de victoires', stack(f.w, f.d, f.l, true), 'gold')}
    ${kpi(N(f.titles_total), 'titres', f.finals.length ? `${f.finals.length} finale${f.finals.length > 1 ? 's' : ''} perdue${f.finals.length > 1 ? 's' : ''}` : '')}
    ${kpi(N(f.awards_total), 'récompenses')}
    ${kpi(N(f.ratio), 'ratio', `CCS ${N(f.ccs)} · PCS ${N(f.pcs)}`)}
    ${kpi(N(f.seasons_uaf), 'saisons en UAF')}
    ${kpi(avgT(f.times?.w), 'victoire moyenne', f.times?.w?.length ? `sur ${f.times.w.length} victoires chronométrées · défaite moy. ${avgT(f.times.l)}` : 'aucune victoire chronométrée')}
    ${kpi(formBox(f), 'forme', '5 derniers combats 1v1')}
  </div>
  <div class="grid g2 mt">
    ${card('Stats de combat', f.stats ? radar([{ label: f.name, color: c, stats: f.stats }, { label: 'Moyenne du roster', color: '#8f8f99', stats: avgStats(), dashed: true }], { values: true }) : '<p class="muted">Stats non renseignées.</p>', '<span class="muted sm">relatif au meilleur du roster</span>')}
    ${card(`Rang réel · saison ${esc(D.meta.season || '')}`, seasonCurve(f), `<span class="muted sm">après chaque combat</span>`)}
  </div>
  <div class="grid g3 mt">
    ${card('Adversaires les plus affrontés', `<div class="list">${most.map(oppLine).join('') || '<p class="muted">—</p>'}</div>`)}
    ${card('Meilleurs bilans <span class="muted sm">(≥ 3 combats)</span>', `<div class="list">${best.map(oppLine).join('') || '<p class="muted">—</p>'}</div>`)}
    ${card('Pires bilans <span class="muted sm">(≥ 3 combats)</span>', `<div class="list">${worst.map(oppLine).join('') || '<p class="muted">—</p>'}</div>`)}
  </div>
  <div class="grid g2 mt">${card('Bilan par compétition', mini(comps))}${card('Bilan par saison', mini(seasons))}</div>
  ${pts.length >= 2 ? `<div class="mt">${card('Rang de départ, saison après saison', rankLine(pts))}</div>` : ''}
  <div class="grid g2 mt">
    ${card(`Titres (${f.titles.length})`, chipsT ? `<div class="tags">${chipsT}</div>` : '<p class="muted">Aucun titre.</p>')}
    ${card(`Récompenses (${f.awards.length})`, chipsA ? `<div class="tags">${chipsA}</div>` : '<p class="muted">Aucune récompense.</p>')}
  </div>
  ${f.finals.length ? `<div class="mt">${card(`Finales perdues (${f.finals.length})`, `<div class="tags">${chipsF}</div>`)}</div>` : ''}
  <div class="grid g3 mt">${card('Ligues', lg || '<p class="muted">—</p>')}${card('Équipes', tm || '<p class="muted">—</p>')}${card('Patchs (PSP)', ps || '<p class="muted">Jamais touché par un patch.</p>')}</div>
  <div class="sect"><h2>Derniers combats</h2><span><a href="#/fights?f=${enc(f.name)}">Voir les ${f.played} combats →</a></span></div>
  <div class="card"><div class="list">${lastFights(f.name, 12).map(x => fightLine(x, f.name)).join('')}</div></div>
  <div class="sect"><h2>Tous les adversaires</h2><span>${opps.length} adversaires différents · clique sur une ligne pour le face-à-face</span></div>
  <div id="ot"></div>`, () => {
    mkTable($('#ot'), {
      rows: opps, pageSize: 12, sort: { k: 'n', dir: -1 }, href: o => `/h2h/${enc(f.name)}/${enc(o.name)}`,
      cols: [
        { k: 'name', l: 'Adversaire', v: o => o.name, h: o => `<div class="who">${av(o.name, 26)}${fl(o.name)}</div>` },
        { k: 'u', l: 'Univers', v: o => D.fBy.get(o.name)?.universe, h: o => chip(D.fBy.get(o.name)?.universe || '—') },
        { k: 'n', l: 'Combats', n: 1, v: o => o.n },
        { k: 'wdl', l: 'V – N – D', v: o => o.w, h: o => wdl(o.w, o.d, o.l) },
        { k: 'p', l: '% V', n: 1, v: o => o.p, h: o => P(o.w, o.n, 0) },
        { k: 'b', l: '', v: o => o.p, h: o => stack(o.w, o.d, o.l), c: 'nw' },
      ],
    });
  });
};


function h2hPronostic(A, B, cA, cB) {
  const P_ = proba(A, B), p = P_.p, M = D.model, q = M.quality;
  const sr = f => (f.rank_history || []).find(r => r.season === D.meta.season)?.rank ?? null;
  const ra = sr(A), rb = sr(B);
  const gA = bareme(ra, rb, true), gB = bareme(ra, rb, false);
  const factors = Object.entries(P_.grp).map(([k, d]) => {
    const v = Math.round(100 * Math.abs(d)), side = d > 0.004 ? A : d < -0.004 ? B : null;
    return `<div class="fac"><span class="k">${k}</span><span class="bar"><i style="--c:${side === A ? cA : cB};width:${Math.min(100, v * 3)}%;${side === B ? 'margin-left:auto' : ''}"></i></span><span class="v">${side ? `+${v} % pour ${esc(side.name.split(" ")[0])}` : 'neutre'}</span></div>`;
  }).join('');
  const line = (lab, a, b) => `<tr><td class="n">${a}</td><th>${lab}</th><td>${b}</td></tr>`;
  return `<section class="card mt prono" style="--ca:${cA};--cb:${cB}">
    <div class="chead"><h2>Pronostic</h2><button class="btn ghost sm" id="copyDossier">Copier le dossier de match</button></div>
    <div class="pbar"><div class="pa" style="width:${100 * p}%"><b>${pct0(p)}</b><span>${esc(A.name)}</span></div><div class="pb" style="width:${100 * (1 - p)}%"><span>${esc(B.name)}</span><b>${pct0(1 - p)}</b></div></div>
    <div class="grid g2 mt">
      <div><h3 style="margin-bottom:10px">Ce qui pèse</h3>${factors}
        ${q ? `<p class="muted sm mt">Modèle testé sur la saison ${esc(q.season)} (${q.n} combats) : ${Math.round(100 * q.accuracy)} % de bons pronostics, contre ${Math.round(100 * q.accuracy_rank_only)} % en prenant juste le mieux classé.</p>` : ''}</div>
      <div><h3 style="margin-bottom:10px">Forme, vitesse et points en jeu</h3>
        <table class="mini-t"><tbody>
          ${line('Forme <small>→ récent</small>', formBox(A), formBox(B))}
          ${line('Rang réel', N(A.rank), N(B.rank))}
          ${line('Rang de départ', ra ?? 'NC', rb ?? 'NC')}
          ${line('Victoire moy.', avgT(A.times?.w), avgT(B.times?.w))}
          ${line('Défaite moy.', avgT(A.times?.l), avgT(B.times?.l))}
          ${line(`Si ${esc(A.name.split(' ')[0])} gagne`, `<b class="pos">+${gA}</b>`, `<b class="neg">−${gA}</b>`)}
          ${line(`Si ${esc(B.name.split(' ')[0])} gagne`, `<b class="neg">−${gB}</b>`, `<b class="pos">+${gB}</b>`)}
          ${line('Si nul', '0', '0')}
        </tbody></table>
        <p class="muted sm" style="margin-top:8px">Points UAF selon le barème (rangs de départ ${esc(D.meta.season || '')}). Bilan actuel : ${esc(A.name.split(' ')[0])} ${N(A.ccs)} combats / ${N(A.pcs)} pts · ${esc(B.name.split(' ')[0])} ${N(B.ccs)} / ${N(B.pcs)}.</p>
      </div>
    </div></section>`;
}

function dossierMd(A, B) {
  const P_ = proba(A, B), h = P_.h;
  const sr = f => (f.rank_history || []).find(r => r.season === D.meta.season)?.rank ?? null;
  const ra = sr(A), rb = sr(B), gA = bareme(ra, rb, true), gB = bareme(ra, rb, false);
  const fm = f => (f.form || []).map(r => (r === 1 ? 'V' : r === 0 ? 'D' : 'N')).join(' ') || '—';
  const st = (f, s) => (f.stats ? N(f.stats[s]).replace(/ | /g, ' ') : '—');
  const titles = f => (f.titles || []).map(t => `${t.code} ${t.season}`).join(', ') || 'aucun';
  const last = h.fs.slice(0, 5).map(f => `- ${f.season} · ${f.comp} · ${f.phase || ''} : ${f.a} ${f.score || 'vs'} ${f.b} → ${f.draw ? 'nul' : f.winner}`).join('\n');
  const rows = [
    ['Univers', A.universe, B.universe], ['Rang réel', A.rank, B.rank], ['Rang de départ', ra ?? 'NC', rb ?? 'NC'],
    ['Rang live', A.rank_live ?? '—', B.rank_live ?? '—'], ['Ratio', A.ratio, B.ratio], ['CCS / PCS', `${A.ccs} / ${A.pcs}`, `${B.ccs} / ${B.pcs}`],
    ['Bilan', `${A.w}-${A.d}-${A.l}`, `${B.w}-${B.d}-${B.l}`], ['Forme (5 derniers)', fm(A), fm(B)],
    ...STATS.map(s => [s, st(A, s), st(B, s)]), ['Technique', A.category || '—', B.category || '—'],
    ['Victoire moyenne', avgT(A.times?.w), avgT(B.times?.w)], ['Titres', titles(A), titles(B)],
    ['Dernier PSP', A.psp_type && A.psp_type !== 'NONE' ? `${A.psp_type} (${A.psp_last})` : 'aucun', B.psp_type && B.psp_type !== 'NONE' ? `${B.psp_type} (${B.psp_last})` : 'aucun'],
    ['Adv. préféré', A.fav || '—', B.fav || '—'], ['Bête noire', A.nemesis || '—', B.nemesis || '—'],
  ];
  return `## ${A.name} vs ${B.name}

**Pronostic : ${A.name} ${pct0(P_.p)} – ${pct0(1 - P_.p)} ${B.name}**

| | ${A.name} | ${B.name} |
|---|---|---|
${rows.map(r => `| ${r[0]} | ${r[1] ?? '—'} | ${r[2] ?? '—'} |`).join('\n')}

**Historique du duel :** ${h.wa}-${h.wb}${h.d ? ` (${h.d} nul${h.d > 1 ? 's' : ''})` : ''}${last ? '\n' + last : ''}

**Points en jeu (barème) :** si ${A.name} gagne +${gA} / −${gA} · si ${B.name} gagne +${gB} / −${gB} · nul 0
`;
}


/* ───────── panneau latéral « fiche face-à-face » (ouvrable depuis n'importe quelle page) ───────── */
function openDuel(a, b) {
  const A = D.fBy.get(a), B = D.fBy.get(b);
  if (!A || !B) return toast('Fiche disponible seulement pour deux combattants du classement.', true);
  let dr = $('#duel');
  if (!dr) {
    dr = document.createElement('aside'); dr.id = 'duel'; dr.className = 'duel';
    document.body.append(dr);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') dr.classList.remove('on'); });
    window.addEventListener('hashchange', () => dr.classList.remove('on'));
  }
  const cA = uc(A.universe), cB = uc(B.universe) === cA ? '#e3b23c' : uc(B.universe);
  const h = h2hOf(a, b);
  const hi = (x, y) => (x > y ? 'hi' : '');
  const row = (k, x, y, f = N) => `<div class="l ${hi(x ?? -1e9, y ?? -1e9)}">${f(x)}</div><div class="k">${k}</div><div class="${hi(y ?? -1e9, x ?? -1e9)}">${f(y)}</div>`;
  const rowLow = (k, x, y) => `<div class="l ${x != null && y != null && x < y ? 'hi' : ''}">${N(x)}</div><div class="k">${k}</div><div class="${x != null && y != null && y < x ? 'hi' : ''}">${N(y)}</div>`;
  dr.innerHTML = `<div class="dhead"><span class="crumbs" style="margin:0">Fiche face-à-face</span><span><a class="btn ghost sm" href="#/h2h/${enc(a)}/${enc(b)}">Page complète</a> <button class="btn ghost sm" id="duelX" title="Fermer (Échap)">✕</button></span></div>
    <div class="dvs"><div class="who">${av(a, 44)}<div><b>${fl(a)}</b><div class="sub">${esc(A.universe)} · #${N(A.rank)}</div></div></div>
      <div class="dsc">${h.wa}–${h.wb}<small>${h.fs.length ? `${h.fs.length} combat${h.fs.length > 1 ? 's' : ''}${h.d ? ` · ${h.d} nul${h.d > 1 ? 's' : ''}` : ''}` : 'jamais affrontés'}</small></div>
      <div class="who" style="justify-content:flex-end;text-align:right"><div><b>${fl(b)}</b><div class="sub">${esc(B.universe)} · #${N(B.rank)}</div></div>${av(b, 44)}</div></div>
    ${h2hPronostic(A, B, cA, cB)}
    <section class="card mt"><div class="chead"><h2>Comparatif</h2></div><div class="cmp">
      ${rowLow('Rang réel', A.rank, B.rank)}${row('Ratio', A.ratio, B.ratio)}${row('% victoires', A.winpct, B.winpct, v => (v == null ? '—' : v.toLocaleString('fr-FR') + ' %'))}${row('Titres', A.titles_total, B.titles_total)}
      ${STATS.map(s => row(s, A.stats?.[s], B.stats?.[s])).join('')}</div></section>
    ${h.fs.length ? `<section class="card mt"><div class="chead"><h2>Leurs combats</h2></div><div class="list">${h.fs.slice(0, 8).map(f => `<div class="li"><div class="grow"><div><b>${esc(f.draw ? 'Nul' : f.winner)}</b>${f.score ? ' · ' + esc(f.score) : ''}</div><div class="sub">${esc(f.season)} · ${esc(f.comp)} · ${esc(f.phase || '')}</div></div></div>`).join('')}</div></section>` : ''}`;
  dr.classList.add('on'); dr.scrollTop = 0;
  $('#duelX', dr).onclick = () => dr.classList.remove('on');
  const cp = $('#copyDossier', dr);
  if (cp) cp.onclick = async () => {
    const md = dossierMd(A, B);
    try { await navigator.clipboard.writeText(md); } catch (e) { const t = document.createElement('textarea'); t.value = md; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    cp.textContent = 'Copié ✓'; setTimeout(() => { cp.textContent = 'Copier le dossier de match'; }, 1800);
  };
}

/* ═════════ FACE-À-FACE ═════════ */
ROUTES.h2h = ([a, b]) => {
  const dl = `<datalist id="fn">${D.F.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist>`;
  const form = `<div class="filters"><input id="ha" list="fn" type="text" placeholder="Combattant A" value="${esc(a || '')}"><span class="muted">vs</span><input id="hb" list="fn" type="text" placeholder="Combattant B" value="${esc(b || '')}"><button class="btn" id="hgo">Comparer</button></div>${dl}`;
  const go = () => { const x = $('#ha').value.trim(), y = $('#hb').value.trim(); if (D.fBy.has(x) && D.fBy.has(y) && x !== y) location.hash = `#/h2h/${enc(x)}/${enc(y)}`; else if (D.fBy.has(x) || D.fBy.has(y)) alert('Choisis deux combattants différents dans la liste.'); };
  const bind = () => { $('#hgo').onclick = go; $$('#ha,#hb').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); })); };
  const A = D.fBy.get(a), B = D.fBy.get(b);
  if (!A || !B) {
    return setView(`${head('Face-à-face', 'Choisis deux combattants pour voir leur historique complet, ou pars d’une rivalité.')}${form}
      <div class="sect"><h2>Rivalités les plus jouées</h2></div>
      <div class="grid g-auto">${D.rivalries.slice(0, 18).map(r => `<a class="card" style="color:inherit;text-decoration:none" href="#/h2h/${enc(r.a)}/${enc(r.b)}"><div class="chead" style="align-items:center">${av(r.a, 40)}<span class="muted sm">${r.n} combats</span>${av(r.b, 40)}</div><div class="chead" style="margin:0"><b>${esc(r.a)}</b><b>${esc(r.b)}</b></div>${stack(r.wa, r.d, r.wb, true)}<div class="chead" style="margin:8px 0 0"><b style="font-size:20px">${r.wa}</b><b style="font-size:20px">${r.wb}</b></div></a>`).join('')}</div>`, bind);
  }
  const fs = D.fights.filter(f => !f.team && ((f.a === a && f.b === b) || (f.a === b && f.b === a)));
  const wa = fs.filter(f => f.winner === a).length, wb = fs.filter(f => f.winner === b).length, d = fs.filter(f => f.draw).length;
  const hi = (x, y) => (x > y ? 'hi' : '');
  const row = (k, x, y, fmtv = N) => `<div class="l ${hi(x ?? -1e9, y ?? -1e9)}">${fmtv(x)}</div><div class="k">${k}</div><div class="${hi(y ?? -1e9, x ?? -1e9)}">${fmtv(y)}</div>`;
  const rowLow = (k, x, y) => `<div class="l ${x != null && y != null && x < y ? 'hi' : ''}">${N(x)}</div><div class="k">${k}</div><div class="${x != null && y != null && y < x ? 'hi' : ''}">${N(y)}</div>`;
  const cA = uc(A.universe), cB = uc(B.universe) === cA ? '#e3b23c' : uc(B.universe);
  setView(`<div class="crumbs"><a href="#/h2h">Face-à-face</a> › ${esc(a)} vs ${esc(b)}</div>${form}
    <section class="card mt"><div class="vs">
      <div class="side"><div class="who">${av(a, 64)}<div><h2>${fl(a)}</h2><div class="tags" style="margin-top:8px">${chip(A.universe)}<span class="tag">#${N(A.rank)}</span></div></div></div></div>
      <div class="sc">${wa} – ${wb}<small>${fs.length} combat${fs.length > 1 ? 's' : ''}${d ? ` · ${d} nul${d > 1 ? 's' : ''}` : ''}</small></div>
      <div class="side r"><div class="who" style="justify-content:flex-end"><div><h2>${fl(b)}</h2><div class="tags" style="margin-top:8px;justify-content:flex-end">${chip(B.universe)}<span class="tag">#${N(B.rank)}</span></div></div>${av(b, 64)}</div></div>
    </div>
    ${fs.length ? `<div class="mt">${stack(wa, d, wb, true)}<div class="chead" style="margin:8px 0 0"><span>${P(wa, fs.length, 0)} pour ${esc(a)}</span><span>${P(wb, fs.length, 0)} pour ${esc(b)}</span></div></div>` : '<p class="muted mt">Ils ne se sont jamais affrontés en 1 contre 1.</p>'}</section>
    ${h2hPronostic(A, B, cA, cB)}
    <div class="grid g2 mt">
      ${card('Pentagone des stats', A.stats && B.stats ? radar([{ label: a, color: cA, stats: A.stats }, { label: b, color: cB, stats: B.stats }], { values: true }) : '<p class="muted">Stats non renseignées.</p>', '<span class="muted sm">relatif au meilleur du roster</span>')}
      ${card('Comparatif', `<div class="cmp">
        ${rowLow('Rang réel', A.rank, B.rank)}${row('Combats', A.played, B.played)}${row('% victoires', A.winpct, B.winpct, v => (v == null ? '—' : v.toLocaleString('fr-FR') + ' %'))}
        ${row('Titres', A.titles_total, B.titles_total)}${row('Récompenses', A.awards_total, B.awards_total)}${row('Ratio', A.ratio, B.ratio)}
        ${STATS.map(s => row(s, A.stats?.[s], B.stats?.[s])).join('')}</div>`)}
    </div>
    <div class="mt">${card(fs.length > 1 ? `Les ${fs.length} combats` : `Le combat`, `<div id="hf"></div>`)}</div>`, () => {
    bind();
    const cp = $('#copyDossier');
    if (cp) cp.onclick = async () => {
      const md = dossierMd(A, B);
      try { await navigator.clipboard.writeText(md); cp.textContent = 'Copié ✓'; }
      catch (e) { const t = document.createElement('textarea'); t.value = md; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); cp.textContent = 'Copié ✓'; }
      setTimeout(() => { cp.textContent = 'Copier le dossier de match'; }, 1800);
    };
    if (fs.length) mkTable($('#hf'), {
      rows: fs, pageSize: 12, search: false,
      cols: [
        { k: 's', l: 'Saison', v: f => f.season },
        { k: 'c', l: 'Compétition', v: f => f.comp, h: f => `${esc(f.comp)}<div class="muted sm">${esc(f.phase || '')}</div>` },
        { k: 'w', l: 'Vainqueur', v: f => f.winner, h: f => (f.draw ? '<span class="tag draw">Nul</span>' : `<b>${fl(f.winner)}</b>`) },
        { k: 'sc', l: 'Score / durée', v: f => f.score },
      ],
    });
  });
};

/* ═════════ COMBATS ═════════ */
ROUTES.fights = (_, q) => {
  const gset = uniq(D.fights.map(f => f.group)).sort();
  const st = { season: '', group: '', type: '', f: q.get('f') || '' };
  setView(`${head('Historique des combats', `Les ${N(D.fights.length)} combats enregistrés, du plus récent au plus ancien. Filtre par saison, compétition ou combattant.`)}
    <div class="filters">${sel('fs', 'Toutes les saisons', D.meta.seasons)}${sel('fg', 'Toutes les compétitions', gset)}
    <select id="ft2"><option value="">Tous les types</option><option value="1v1">1 contre 1</option><option value="team">Par équipes</option><option value="draw">Matchs nuls</option></select>
    <input id="ff" list="fn" type="text" placeholder="Combattant…" value="${esc(st.f)}"><datalist id="fn">${D.F.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist></div>
    <div id="fsum" class="muted sm" style="margin-bottom:10px"></div><div id="ftab"></div>`, () => {
    const t = mkTable($('#ftab'), {
      rows: D.fights, pageSize: 40,
      text: f => `${f.a} ${f.b} ${f.winner || ''} ${f.comp} ${f.phase || ''} ${f.season} ${f.arena || ''}`,
      cols: [
        { k: 's', l: 'Saison', v: f => f.season, c: 'nw' },
        { k: 'c', l: 'Compétition', v: f => f.comp, h: f => `${esc(f.comp)}<div class="muted sm">${esc(f.phase || '')}</div>` },
        { k: 'm', l: 'Combat', v: f => f.a + ' ' + f.b, h: f => f.team ? `${esc(f.a)} <span class="muted">vs</span> ${esc(f.b)}<div class="sm">${f.winner ? 'Vainqueur : <b>' + esc(f.winner) + '</b>' : ''}</div>` : `${f.winner === f.a ? '<b>' + fl(f.a) + '</b>' : fl(f.a)} <span class="muted">vs</span> ${f.winner === f.b ? '<b>' + fl(f.b) + '</b>' : fl(f.b)}` },
        { k: 'r', l: 'Résultat', v: f => f.winner, h: f => (f.draw ? '<span class="tag draw">Nul</span>' : f.winner ? `<span class="tag good">${esc(f.winner)}</span>` : '—'), c: 'nw' },
        { k: 'sc', l: 'Score / durée', v: f => f.score, c: 'nw' },
        { k: 'ar', l: 'Arène', v: f => f.arena, c: 'nw' },
        { k: 'd', l: 'Date', v: f => f.date, c: 'nw' },
        { k: 'n', l: 'Note', v: f => f.note, c: 'wrap' },
      ],
    });
    const apply = () => {
      const nf = norm(st.f);
      const rows = D.fights.filter(f => (!st.season || f.season === st.season) && (!st.group || f.group === st.group)
        && (!st.type || (st.type === '1v1' ? !f.team : st.type === 'team' ? f.team : f.draw))
        && (!nf || norm(f.a).includes(nf) || norm(f.b).includes(nf)));
      t.set(rows);
      const dn = rows.filter(f => f.draw).length;
      $('#fsum').textContent = `${N(rows.length)} combats · ${N(dn)} nuls (${P(dn, rows.length)})`;
    };
    $('#fs').onchange = e => { st.season = e.target.value; apply(); };
    $('#fg').onchange = e => { st.group = e.target.value; apply(); };
    $('#ft2').onchange = e => { st.type = e.target.value; apply(); };
    $('#ff').oninput = e => { st.f = e.target.value; apply(); };
    apply();
  });
};

/* ═════════ PALMARÈS ═════════ */
ROUTES.palmares = () => {
  const rows = D.palmares.filter(p => p.Code !== 'LP');
  const codes = uniq(rows.map(p => p.Code)).sort((a, b) => (D.importance[a] ?? 99) - (D.importance[b] ?? 99));
  const seasons = uniq(rows.map(p => p.Saison)).sort(cmpSeason);
  const map = {}; for (const p of rows) map[p.Saison + '|' + p.Code] = p;
  const matrix = `<div class="twrap"><table class="t"><thead><tr><th>Saison</th>${codes.map(c => `<th title="${esc(D.compName[c])}">${esc(c)}</th>`).join('')}</tr></thead><tbody>
    ${seasons.map(s => `<tr><td class="nw"><b>${esc(s)}</b></td>${codes.map(c => { const p = map[s + '|' + c]; return `<td class="nw">${p ? `${fl(p.winner)}${p.Finaliste ? `<div class="muted sm" title="Finaliste">↳ ${esc(p.Finaliste.length > 28 ? p.Finaliste.slice(0, 26) + '…' : p.Finaliste)}</div>` : ''}` : '<span class="muted">·</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  const tu = {}; for (const p of D.palmares) { const u = p['Univers crédité']; if (u) tu[u] = (tu[u] || 0) + 1; }
  const titled = [...D.F].filter(f => f.titles_total > 0).sort(by(f => f.titles_total, -1));
  const recs = D.comps.competitions.filter(c => c['Éditions'] && c['Éditions'] !== '—' && c.Recordman && c.Recordman !== '—').sort(by(c => D.importance[c.Code] ?? 99));
  const tcodes = ['UAF', 'RC', 'PC', 'FC', 'AC', 'WC', 'SC', 'CC', 'LP', 'CCC', 'CDC', 'ITC', 'ISC'];
  setView(`${head('Palmarès', 'Qui a le plus de trophées, les records de chaque compétition, puis le vainqueur de chaque édition.')}
    ${card('Classement des plus titrés', podium(titled.slice(0, 3).map(f => ({ f, value: f.titles_total, text: '<i class="ico ico-tro"></i>' + f.titles_total, sub: `${f.finals.length} finales perdues` }))) + '<div id="lt"></div>', '<span class="muted sm">équipes et duos inclus</span>')}
    <div class="sect"><h2>Records par compétition</h2><span>clique sur une compétition pour sa fiche complète</span></div>
    <div class="grid g-auto">${recs.map(c => `<a class="ccard" style="--c:${compColor(c)}" href="#/${c.Code === 'LP' ? 'leagues' : 'c/' + enc(compKey(c))}"><span class="go">→</span>
      <div class="ctop"><span class="cb">${esc(c.Code)}</span><div><h3>${esc(c['Compétition'])}</h3><div class="muted sm">${esc(c.Format || '')} · ${typeof c['Éditions'] === 'number' ? c['Éditions'] + ' éditions' : esc(c['Éditions'])}</div></div></div>
      <div class="kv2"><div><span>Recordman</span><b>${esc(c.Recordman)}</b></div><div><span>Dernier vainqueur</span><b>${esc(c['Dernier vainqueur (saison)'] || '—')}</b></div></div></a>`).join('')}</div>
    <div class="grid g-12 mt2">
      ${card('Vainqueurs par saison', matrix)}
      ${card('Titres par univers', donut(Object.entries(tu).sort((a, b) => b[1] - a[1]).map(([u, v]) => ({ label: u, html: chip(u), value: v, color: uc(u) })), { sub: 'titres' }), '<span class="muted sm">y compris ligues</span>')}
    </div>`, () => {
    mkTable($('#lt'), {
      rows: titled, pageSize: 15, sort: { k: 't', dir: -1 }, href: r => '/f/' + enc(r.name),
      cols: [
        { k: 'name', l: 'Combattant', v: r => r.name, h: r => `<div class="who">${av(r.name, 30)}${fl(r.name)}</div>` },
        { k: 'u', l: 'Univers', v: r => r.universe, h: r => chip(r.universe) },
        { k: 't', l: 'Titres', n: 1, v: r => r.titles_total, h: r => `<span class="tag gold" style="font-size:13px">${r.titles_total}</span>` },
        { k: 'fin', l: 'Finales', n: 1, v: r => r.finals.length },
        { k: 'd', l: 'Détail', v: r => r.titles_total, h: r => `<div class="tags">${tcodes.filter(c => r.title_counts[c]).map(c => `<span class="tag" title="${esc(D.compName[c] || '')}">${c} ×${r.title_counts[c]}</span>`).join('')}</div>` },
      ],
    });
  });
};

/* ═════════ RÉCOMPENSES ═════════ */
ROUTES.awards = () => {
  const R = D.rewards;
  const seasonal = ['MC', 'CF', '1st', 'CA'];
  const labels = { MC: 'Meilleur combattant', CF: 'Favori des fans', '1st': '1er du classement', CA: 'Combat de la saison', MVP: 'MVP de compétition', BF: 'Meilleur combat de compétition' };
  const seasons = uniq(R.map(r => r.Saison)).sort(cmpSeason);
  const get = (s, c) => R.filter(r => r.Saison === s && r.Code === c);
  const cell = r => (r.Code === 'CA' ? `${fl(r.Combattant)} <span class="muted">vs</span> ${fl(r['Adversaire (combats)'])}<div class="muted sm">${esc(r['Compétition'] || '')}</div>` : fl(r.Combattant));
  const matrix = `<div class="twrap"><table class="t"><thead><tr><th>Saison</th>${seasonal.map(c => `<th>${labels[c]}</th>`).join('')}</tr></thead><tbody>${seasons.map(s => `<tr><td><b>${esc(s)}</b></td>${seasonal.map(c => `<td>${get(s, c).map(cell).join('<br>') || '<span class="muted">·</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const comp = R.filter(r => r.Code === 'MVP' || r.Code === 'BF');
  const lead = D.F.filter(f => f.awards_total > 0).sort(by(f => f.awards_total, -1));
  const acodes = ['MC', 'CF', '1st', 'CA', 'MVP', 'BF'];
  const maxA = c => Math.max(1, ...D.F.map(f => f.award_counts[c] || 0));
  setView(`${head('Récompenses', 'Le classement des plus récompensés, puis les prix de fin de saison et ceux décernés par compétition.')}
    ${card('Classement des plus récompensés', podium(lead.slice(0, 3).map(f => ({ f, value: f.awards_total, text: '<i class="ico ico-med"></i>' + f.awards_total, sub: `${f.titles_total} titres` }))) + '<div id="al"></div>')}
    <div class="sect"><h2>Prix de saison</h2></div>${card('Un prix par saison', matrix)}
    <div class="sect"><h2>MVP & meilleurs combats de compétition</h2></div><div id="mv"></div>`, () => {
    mkTable($('#al'), {
      rows: lead, pageSize: 12, sort: { k: 't', dir: -1 }, href: r => '/f/' + enc(r.name),
      cols: [
        { k: 'name', l: 'Combattant', v: r => r.name, h: r => `<div class="who">${av(r.name, 30)}${fl(r.name)}</div>` },
        { k: 'u', l: 'Univers', v: r => r.universe, h: r => chip(r.universe) },
        { k: 't', l: 'Total', n: 1, v: r => r.awards_total, h: r => `<span class="tag good" style="font-size:13px">${r.awards_total}</span>` },
        ...acodes.map(c => ({ k: c, l: c, t: labels[c], n: 1, v: r => r.award_counts[c] || 0, h: r => (r.award_counts[c] ? `<span class="hc" style="--a:${r.award_counts[c] / maxA(c)};--hc:#10b981">${r.award_counts[c]}</span>` : '<span class="hc z">·</span>') })),
      ],
    });
    mkTable($('#mv'), {
      rows: comp, pageSize: 15,
      cols: [
        { k: 's', l: 'Saison', v: r => r.Saison }, { k: 'k', l: 'Prix', v: r => r['Récompense'], h: r => `<span class="tag ${r.Code === 'MVP' ? 'gold' : 'good'}">${esc(r['Récompense'])}</span>` },
        { k: 'c', l: 'Compétition', v: r => r['Compétition'] },
        { k: 'f', l: 'Combattant', v: r => r.Combattant, h: r => fchip(r.Combattant) },
        { k: 'o', l: 'Adversaire', v: r => r['Adversaire (combats)'], h: r => (r['Adversaire (combats)'] ? fchip(r['Adversaire (combats)']) : '') },
      ],
    });
  });
};

/* ═════════ LIGUES ═════════ */
const leagueHist = univ => D.leagues_history.filter(l => norm(l.Ligue).includes(norm(univ)));
const MOVES = ['Relégués Div 1 → Div 2', 'Promus Div 2 → Div 1', 'Relégués Div 2 → Div 3', 'Promus Div 3 → Div 2'];
ROUTES.leagues = () => {
  const L = D.comps.leagues.filter(l => l.Ligue !== 'TOTAL');
  const card1 = l => {
    const u = l['Univers'], col = U_COL[u] || '#64748b';
    const dv = D.divisions.find(d => d.league === u && d.div === 1), lead = dv?.rows[0];
    const retired = /plus jou/i.test(l['Montées / descentes'] || '');
    return `<a class="ccard ${retired ? 'off' : ''}" style="--c:${col}" href="#/l/${enc(u)}"><span class="go">→</span>
      <div class="ctop"><span class="cb">LG</span><div><h3>${esc(l.Ligue)}</h3><div class="muted sm">${esc(l.Divisions || '')}</div></div></div>
      <div class="meta">${retired ? '<span class="tag">Plus jouée</span>' : `<span class="tag">${esc(l.Combattants)} combattants</span><span class="tag good">${esc(l['Qualifiés UAF (Genesis)'])} qualifiés UAF</span>`}<span class="tag">${esc(l['Éditions'])} éditions</span></div>
      <div class="kv2"><div><span>Dernier champion</span><b>${esc(l['Dernier champion (saison)'] || '—')}</b></div><div><span>Recordman</span><b>${esc(l.Recordman || '—')}</b></div>
      ${lead ? `<div style="grid-column:1/-1"><span>Leader actuel (Div 1)</span><b>${esc(lead.name)} · ${N(lead.pts)} pts</b></div>` : ''}</div></a>`;
  };
  setView(`${head('Ligues', 'Une ligue par univers. Clique sur une ligue pour ses classements en cours, ses règles, ses champions et ses records.')}
    <div class="grid g-auto">${L.map(card1).join('')}</div>
    <div class="sect"><h2>Historique de toutes les ligues</h2><span>champions, podiums, promotions et relégations</span></div>
    <div class="filters">${sel('lg', 'Toutes les ligues', uniq(D.leagues_history.map(l => l.Ligue)).sort())}${sel('ls', 'Toutes les saisons', uniq(D.leagues_history.map(l => l.Saison)).sort(cmpSeason))}</div><div id="lh"></div>`, () => {
    const t = mkTable($('#lh'), {
      rows: D.leagues_history, pageSize: 20,
      cols: [
        { k: 's', l: 'Saison', v: r => r.Saison, c: 'nw' }, { k: 'l', l: 'Ligue', v: r => r.Ligue, h: r => `<a href="#/l/${enc(r.Ligue)}">${chip(r.Ligue)}</a>`, c: 'nw' },
        { k: 'c', l: 'Champion', v: r => r.Champion, h: r => (r.Champion ? fchip(r.Champion) : '') }, { k: '2', l: '2e', v: r => r['2e'], h: r => fl(r['2e']) }, { k: '3', l: '3e', v: r => r['3e'], h: r => fl(r['3e']) },
        { k: 'm', l: 'Mouvements', v: r => MOVES.map(k => r[k] || '').join(' '), h: r => MOVES.filter(k => r[k]).map(k => `<div class="sm"><span class="muted">${esc(k)} :</span> ${flList(r[k])}</div>`).join(''), c: 'wrap' },
        { k: 'n', l: 'Note', v: r => r.Note, c: 'wrap' },
      ],
    });
    const ap = () => { const lg = $('#lg').value, s = $('#ls').value; t.set(D.leagues_history.filter(r => (!lg || r.Ligue === lg) && (!s || r.Saison === s))); };
    $('#lg').onchange = ap; $('#ls').onchange = ap;
  });
};

ROUTES.l = ([univ]) => {
  const lg = D.comps.leagues.find(l => l['Univers'] === univ);
  if (!lg) return setView(head('Ligue introuvable', '') + '<a href="#/leagues">← Retour aux ligues</a>');
  const col = U_COL[univ] || '#64748b';
  const divs = D.divisions.filter(d => d.league === univ).sort(by(d => d.div));
  const hist = leagueHist(univ);
  const champs = {}; for (const h of hist) if (h.Champion) champs[h.Champion] = (champs[h.Champion] || 0) + 1;
  const rec = Object.entries(champs).filter(([n]) => D.fBy.has(n)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, v]) => ({ f: D.fBy.get(n), value: v, text: `<i class="ico ico-tro"></i>${v}`, sub: 'titres de champion' }));
  const roster = D.F.filter(f => f.universe === univ).sort(by(f => f.rank));
  const r = (k, v) => `<div class="r"><span>${k}</span>${v}</div>`;
  const dcard = dv => { const max = Math.max(1, ...dv.rows.map(x => x.pts || 0));
    return card(`Division ${dv.div}`, `<div class="list">${dv.rows.map((x, i) => `<div class="li"><span class="rk ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span>${av(x.name, 30)}<div class="grow">${fl(x.name)}<div class="tr" style="height:5px;background:var(--panel2);border-radius:9px;margin-top:5px;overflow:hidden"><i style="display:block;height:100%;width:${100 * (x.pts || 0) / max}%;background:${col}"></i></div></div><span class="val">${N(x.pts)}</span></div>`).join('')}</div>`, `<span class="muted sm">${dv.rows.length} combattants</span>`); };
  setView(`<div class="crumbs"><a href="#/leagues">Ligues</a> › ${esc(lg.Ligue)}</div>
    <section class="banner" style="--c:${col}"><div class="row"><div class="lead"><span class="badge">LG</span><div><h1 style="margin:0 0 8px">${esc(lg.Ligue)}</h1><div class="tags">${chip(univ)}<span class="tag">${esc(lg.Divisions || '')}</span></div></div></div>
      <div class="tags"><span class="tag gold">${esc(lg['Éditions'])} éditions</span>${lg['Qualifiés UAF (Genesis)'] && lg['Qualifiés UAF (Genesis)'] !== '—' ? `<span class="tag good">${esc(lg['Qualifiés UAF (Genesis)'])} qualifiés UAF</span>` : ''}</div></div></section>
    <div class="rules">${r('Combattants', esc(lg.Combattants || '—'))}${r('Montées / descentes', esc(lg['Montées / descentes'] || '—'))}${r('Dernier champion', fl((lg['Dernier champion (saison)'] || '').replace(/\s*\(.*\)$/, '')) + ` <span class="muted sm">${esc((lg['Dernier champion (saison)'] || '').match(/\(.*\)/)?.[0] || '')}</span>`)}${r('Recordman', esc(lg.Recordman || '—'))}</div>
    ${divs.length ? `<div class="sect"><h2>Classements de la saison en cours</h2></div><div class="grid g3">${divs.map(dcard).join('')}</div>` : ''}
    <div class="grid g-12 mt2">
      ${card('Champions par saison', hist.length ? hist.map(h => `<div class="edition"><span class="s">${esc(h.Saison)}</span><div>${h.Champion ? fchip(h.Champion) : '—'}<div class="sm muted" style="margin-top:6px">${h['2e'] ? '<i class="ico ico-sil"></i>' + flList(h['2e']) : ''}${h['3e'] ? ' · <i class="ico ico-bro"></i>' + flList(h['3e']) : ''}</div>${MOVES.filter(k => h[k]).map(k => `<div class="sm"><span class="muted">${esc(k)} :</span> ${flList(h[k])}</div>`).join('')}${h.Note ? `<div class="sm muted">${esc(h.Note)}</div>` : ''}</div><span></span></div>`).join('') : '<p class="muted">Aucune édition enregistrée.</p>')}
      <div class="grid" style="align-content:start">${card('Recordmen', rec.length ? rowbars(rec) : '<p class="muted">—</p>')}</div>
    </div>
    <div class="sect"><h2>Le roster</h2><span>${roster.length} combattants · du mieux classé au moins bien classé</span></div>
    <div class="tags">${roster.map(f => fchip(f.name, ` <span class="muted">#${f.rank}${f.division ? ' · D' + f.division : ''}</span>`)).join('')}</div>`);
};


/* ═════════ UNIVERS ═════════ */
ROUTES.universes = () => {
  const U = D.universes, lic = U.filter(u => u['Licenciés'] > 0), soon = U.filter(u => !(u['Licenciés'] > 0) && u['Futurs licenciés'] > 0).sort(by(u => u['Futurs licenciés'], -1));
  const totLic = sum(lic, u => u['Licenciés']);
  const totUaf = sum(lic, u => u['Palmarès UAF']);
  const rec = u => { // bilan contre les autres univers
    let w = 0, n = 0; for (const o of D.universesList) { if (o === u) continue; const c = D.uMatrix[u + '|' + o]; if (c) { w += c.w; n += c.n; } } return { w, n };
  };
  const cards = lic.map(u => {
    const fs = D.F.filter(f => f.universe === u.Nom).sort(by(f => f.rank));
    const r = rec(u.Nom); const best = fs[0];
    return `<section class="card ucard" style="--c:${uc(u.Nom)}"><h2>${chip(u.Nom)}</h2>
      <div class="big"><div><b>${u.Licenciés}</b><span>combattants<br>${P(u.Licenciés, totLic, 0)} du roster</span></div><div><b>${u['Palmarès UAF']}</b><span>titres au palmarès<br>${P(u['Palmarès UAF'], totUaf, 0)} du total</span></div><div><b>${P(r.w, r.n, 0)}</b><span>de victoires<br>vs autres univers</span></div></div>
      <dl class="kv"><dt>Mieux classé</dt><dd>${best ? fl(best.name) + ` <span class="muted">(#${best.rank})</span>` : '—'}</dd>
      <dt>Titres UAF</dt><dd>${u.UAF || 0}</dd><dt>CCC / CDC</dt><dd>${u.CCC || 0} / ${u.CDC || 0}</dd>
      <dt>Futurs licenciés</dt><dd>${N(u['Futurs licenciés'])}</dd></dl></section>`;
  }).join('');
  const names = D.universesList;
  const heat = `<div class="heat" style="grid-template-columns:130px repeat(${names.length},1fr)"><div class="hh"></div>${names.map(n => `<div class="hh" style="color:${uc(n)}">${esc(n)}</div>`).join('')}
    ${names.map(a => `<div class="hr">${esc(a)}</div>${names.map(b => { if (a === b) { const c = D.uMatrix[a + '|' + a]; return `<div style="background:var(--panel2);color:var(--muted)" title="Combats internes">${c ? c.n / 2 : 0}</div>`; } const c = D.uMatrix[a + '|' + b]; if (!c) return '<div class="muted">—</div>'; const p = 100 * c.w / c.n, d = (p - 50) / 50; const col = d >= 0 ? 'var(--good)' : 'var(--bad)'; return `<div style="background:color-mix(in srgb,${col} ${Math.min(70, Math.abs(d) * 90)}%,transparent)" title="${esc(a)} bat ${esc(b)} : ${c.w}/${c.n}">${p.toFixed(0)}%</div>`; }).join('')}`).join('')}</div>`;
  setView(`${head('Univers', 'Poids de chaque univers : roster, trophées, performances face aux autres. Les % sont calculés sur les combats 1 contre 1 décidés (hors nuls).')}
    <div class="grid g-auto">${cards}</div>
    <div class="mt2">
      ${card('Qui bat qui ?', `<p class="muted sm" style="margin-bottom:10px">Lecture : la ligne bat la colonne dans X % des combats entre ces deux univers. Vert = favorable, rouge = défavorable.</p>${heat}`)}</div><div class="mt">
      ${card('Univers à venir (futurs licenciés)', bars(soon.slice(0, 14).map(u => ({ label: u.Nom, value: u['Futurs licenciés'] }))), `<span class="muted sm">${N(sum(U, u => u['Futurs licenciés']))} au total</span>`)}
    </div>
    <div class="sect"><h2>Détail par univers</h2><span>feuille « Universe Ranking »</span></div><div id="ut"></div>`, () => {
    const cols = ['Palmarès UAF', 'CCC', 'CDC', 'Licenciés', 'UAF', 'USF', 'RC', 'PC', 'FC', 'AC', 'WC', 'CC', 'SC', 'Futurs licenciés'];
    mkTable($('#ut'), {
      rows: U, pageSize: 20, search: false, sort: { k: 'Palmarès UAF', dir: -1 },
      cols: [{ k: 'n', l: 'Univers', v: r => r.Nom, h: r => chip(r.Nom) }, ...cols.map(c => ({ k: c, l: c, n: 1, v: r => r[c], h: r => (r[c] ? `<b>${N(r[c])}</b>` : '<span class="muted">·</span>') }))],
    });
  });
};

/* ═════════ COMPÉTITIONS & CALENDRIER ═════════ */
ROUTES.calendar = () => {
  const steps = D.calendar.steps;
  const done = steps.filter(s => /Termin/.test(s.status || '')).length;
  const tl = steps.map(s => {
    const cls = /Termin/.test(s.status) ? 'done' : /Prochaine/.test(s.status) ? 'next' : 'todo';
    const cmp = s.code && s.code !== '—' ? findComp(s.code) : null;
    return `<div class="tli ${cls}"><div class="dot">${cls === 'done' ? '✓' : s.n}</div><div>${s.phase ? `<div class="ph2">${esc(s.phase)}</div>` : ''}<b>${cmp ? `<a class="fl" href="#/${cmp.Code === 'LP' ? 'leagues' : 'c/' + enc(compKey(cmp))}">${esc(s.event)}</a>` : esc(s.event)}</b> ${s.code && s.code !== '—' ? `<span class="tag">${esc(s.code)}</span>` : ''} <span class="muted sm">${esc(s.format || '')}</span>
      ${s.winner && s.winner !== '—' ? `<div class="sm"><i class="ico ico-tro"></i>${fl(s.winner)}</div>` : ''}<div class="desc">${esc(s.desc || '')}</div></div><span class="tag ${cls === 'done' ? 'good' : cls === 'next' ? 'gold' : ''}">${esc((s.status || '').replace(/^[^\p{L}]+/u, ''))}</span></div>`;
  }).join('');
  setView(`${head('Calendrier', 'Le déroulé de la saison étape par étape. Clique sur une compétition pour ouvrir sa fiche.')}
    <div class="grid g-12">
      ${card(esc(D.calendar.title || 'Calendrier').replace(/^📆\s*/, ''), `<div class="prog" style="margin-bottom:8px"><i style="width:${100 * done / steps.length}%"></i></div><p class="muted sm" style="margin-bottom:8px">${done} / ${steps.length} étapes terminées (${P(done, steps.length, 0)})</p><div class="tl">${tl}</div>`)}
      <div class="grid" style="align-content:start">${card('Événements de la saison', `<div class="list">${D.comps.events.map(e => `<div class="li"><span class="tag gold">${esc(e['Ordre (Genesis)'])}</span><div class="grow"><b>${esc(e['Événement'])}</b><div class="sub">${esc(e.Description || '')}</div></div></div>`).join('')}</div>`)}</div>
    </div>
`);
};

ROUTES.competitions = () => {
  const cs = D.comps.competitions;
  const group = (t, f) => { const l = cs.filter(f); return l.length ? `<div class="grp">${t}</div><div class="grid g-auto">${l.map(ccardComp).join('')}</div>` : ''; };
  const act = c => c.Statut === 'Active';
  setView(`${head('Compétitions', 'Toutes les compétitions de l’UAF. Clique sur l’une d’elles pour ses règles, son palmarès, ses recordmen et ses meilleurs combattants.')}
        ${group('Individuelles', c => act(c) && /Individuelle/.test(c.Format || '') && c.Code !== 'LP')}
    ${group('Ligues', c => c.Code === 'LP')}
    ${group('Duos', c => act(c) && /Duo/.test(c.Format || ''))}
    ${group('Équipes', c => act(c) && /Équipe/.test(c.Format || ''))}
    ${group('Plus jouées', c => !act(c))}`);
};
function ccardComp(c) {
  const col = compColor(c), act = c.Statut === 'Active';
  return `<a class="ccard ${act ? '' : 'off'}" style="--c:${col}" href="#/${c.Code === 'LP' ? 'leagues' : 'c/' + enc(compKey(c))}"><span class="go">→</span>
    <div class="ctop"><span class="cb">${esc(c.Code === '—' ? compEmoji(c) : c.Code)}</span><div><h3>${esc(c['Compétition'])}</h3>
    <div class="meta" style="margin-top:4px"><span class="tag">${esc(c.Format || '—')}</span>${typeof c['Classement Importance'] === 'number' ? `<span class="tag gold">Importance n°${c['Classement Importance']}</span>` : ''}${act ? '' : '<span class="tag">Plus jouée</span>'}</div></div></div>
    <div class="kv2"><div><span>Éditions</span><b>${esc(c['Éditions'] ?? '—')}</b></div><div><span>Dernier vainqueur</span><b>${esc(c['Dernier vainqueur (saison)'] || '—')}</b></div><div style="grid-column:1/-1"><span>Recordman</span><b>${esc(c.Recordman || '—')}</b></div></div></a>`;
}

ROUTES.c = ([key]) => {
  const c = findComp(key);
  if (!c) return setView(head('Compétition introuvable', '') + '<a href="#/competitions">← Retour</a>');
  if (c.Code === 'LP') { location.hash = '#/leagues'; return; }
  const col = compColor(c), name = c['Compétition'], hasCode = c.Code && c.Code !== '—';
  const isMine = t => (hasCode ? t.code === c.Code : t.comp === name);
  const eds = D.palmares.filter(p => (hasCode ? p.Code === c.Code : p['Compétition'] === name)).sort((a, b) => cmpSeason(a.Saison, b.Saison));
  const rec = D.F.map(f => ({ f, n: f.titles.filter(isMine).length, fin: f.finals.filter(isMine).length })).filter(x => x.n > 0).sort(by(x => x.n, -1)).slice(0, 10);
  const finals = D.F.map(f => ({ f, n: f.finals.filter(isMine).length })).filter(x => x.n > 0).sort(by(x => x.n, -1)).slice(0, 6);
  const fights = D.fights.filter(f => f.group === name && !f.team);
  const nDraw = fights.filter(f => f.draw).length;
  const rc = {}; for (const f of fights) for (const me of [f.a, f.b]) { const x = rc[me] = rc[me] || { w: 0, d: 0, l: 0 }; if (f.draw) x.d++; else if (f.winner === me) x.w++; else x.l++; }
  const best = Object.entries(rc).filter(([n]) => D.fBy.has(n)).map(([n, v]) => ({ f: D.fBy.get(n), ...v, p: pv(v.w, v.w + v.d + v.l) })).sort((a, b) => b.w - a.w || b.p - a.p).slice(0, 8);
  const tu = {}; for (const p of eds) { const u = p['Univers crédité'] || 'Autre'; tu[u] = (tu[u] || 0) + 1; }
  const awards = D.rewards.filter(r => r['Compétition'] === name);
  const winners = uniq(eds.map(p => p.winner)).length;
  const imp = c['Classement Importance'];
  const r = (k, v) => `<div class="r"><span>${k}</span>${v}</div>`;
  const wcell = w => (D.fBy.has(w) ? fchip(w) : `<span class="fchip"><span class="av" style="--c:#64748b;--s:26px">EQ</span><span>${esc(w || '—')}</span></span>`);
  setView(`<div class="crumbs"><a href="#/competitions">Compétitions</a> › ${esc(name)}</div>
    <section class="banner" style="--c:${col}"><div class="row"><div class="lead"><span class="badge">${esc(hasCode ? c.Code : compEmoji(c))}</span><div><h1 style="margin:0 0 8px">${esc(name)}</h1><div class="tags"><span class="tag">${esc(c.Format || '—')}</span>${typeof imp === 'number' ? `<span class="tag gold">Importance n°${imp}</span>` : ''}<span class="tag ${c.Statut === 'Active' ? 'good' : ''}">${esc(c.Statut)}</span></div></div></div>
      <div class="bigrank"><div><b>${eds.length}</b><span>Éditions</span></div><div><b>${winners}</b><span>Vainqueurs</span></div></div></div></section>
    <div class="rules">${r('Qui y participe', esc(c['Qui y participe'] || '—'))}${r('Fonctionnement', esc(c.Fonctionnement || '—'))}${r('Dernier vainqueur', esc(c['Dernier vainqueur (saison)'] || '—'))}${r('Recordman', esc(c.Recordman || '—'))}</div>
    <div class="kpis mt">${kpi(N(eds.length), 'éditions disputées')}${kpi(N(fights.length), 'combats 1v1 enregistrés')}${kpi(fights.length ? P(nDraw, fights.length) : '—', 'de matchs nuls')}${kpi(N(winners), 'vainqueurs différents')}</div>
    ${eds.length ? `<div class="grid g-12 mt">
      ${card('Palmarès', eds.map(p => `<div class="edition"><span class="s">${esc(p.Saison)}</span><div>${wcell(p.winner)}${p.Finaliste ? `<div class="sm muted" style="margin-top:6px"><i class="ico ico-sil"></i>${flList(p.Finaliste)}</div>` : ''}${p.Note ? `<div class="sm muted">${esc(p.Note)}</div>` : ''}</div>${p['Univers crédité'] ? chip(p['Univers crédité']) : ''}</div>`).join(''))}
      <div class="grid" style="align-content:start">
        ${card('Recordmen', rowbars(rec.map(x => ({ f: x.f, value: x.n, text: '<i class="ico ico-tro"></i>' + x.n, sub: x.fin ? `${x.fin} finale${x.fin > 1 ? 's' : ''} perdue${x.fin > 1 ? 's' : ''}` : esc(x.f.universe) }))))}
        ${card('Titres par univers', donut(Object.entries(tu).sort((a, b) => b[1] - a[1]).map(([u, v]) => ({ label: u, html: U_COL[u] ? chip(u) : esc(u), value: v, color: uc(u) })), { sub: 'éditions' }))}
      </div></div>` : `<div class="card mt"><p class="muted">Cette compétition n’a encore jamais été disputée.</p></div>`}
    ${finals.length ? `<div class="mt">${card('Finalistes récurrents', `<div class="tags">${finals.map(x => fchip(x.f.name, ` <span class="muted">×${x.n}</span>`)).join('')}</div>`)}</div>` : ''}
    ${best.length ? `<div class="mt">${card('Meilleurs combattants dans la compétition', rowbars(best.map(x => ({ f: x.f, value: x.w, text: `${x.w} V`, sub: `${wdl(x.w, x.d, x.l)} · ${P(x.w, x.w + x.d + x.l, 0)} de victoires` }))), `<span class="muted sm">${N(fights.length)} combats</span>`)}</div>` : ''}
    ${awards.length ? `<div class="mt">${card('Récompenses décernées', `<div class="list">${awards.map(a => `<div class="li"><span class="tag good">${esc(a.Saison)}</span><div class="grow">${esc(a['Récompense'])}</div>${fchip(a.Combattant)}</div>`).join('')}</div>`)}</div>` : ''}`);
};

/* ═════════ ÉQUIPES & SÉLECTIONS ═════════ */
ROUTES.teams = () => {
  let tab = 'over', code = '';
  const TC = ['CCC', 'CDC', 'ISC', 'ITC', 'IGC'].filter(c => D.teams.some(t => t.code === c));
  const cc = c => compColor(findComp(c) || {});
  const pal = {}; for (const p of D.palmares) pal[p.Saison + '|' + p.Code] = p;
  const groups = {};
  for (const t of D.teams) { const k = t.season + '|' + t.code; ((groups[k] = groups[k] || { season: t.season, code: t.code, comp: t.comp, teams: {} }).teams[t.team] = groups[k].teams[t.team] || []).push(t); }
  const G = Object.values(groups).sort((a, b) => cmpSeason(a.season, b.season) || TC.indexOf(a.code) - TC.indexOf(b.code));
  const teamTitles = f => f.titles.filter(t => TC.includes(t.code)).length;
  const sel_ = D.teams.reduce((m, t) => (m[t.name] = (m[t.name] || 0) + 1, m), {});
  const B = D.selections.bilan, bi = lab => { const r = B?.rows.find(x => x.label.includes(lab)); return r ? r.vals : []; };

  const over = () => {
    const winners = D.palmares.filter(p => TC.includes(p.Code));
    const tt = D.F.map(f => ({ f, value: teamTitles(f) })).filter(x => x.value).sort(by(x => x.value, -1)).slice(0, 8).map(x => ({ ...x, text: '<i class="ico ico-tro"></i>' + x.value, sub: 'titres en équipe / duo' }));
    const ss = Object.entries(sel_).filter(([n]) => D.fBy.has(n)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, v]) => ({ f: D.fBy.get(n), value: v, text: v + '×', sub: 'sélections' }));
    const ucells = B ? B.universes.map((u, i) => `<div class="ucell" style="--c:${uc(u)}">${chip(u)}
      <div class="ln"><span class="muted">Crossverse Clash Cup</span><span class="tags"><span class="tag gold"><i class="ico ico-tro"></i>${bi('Titres CCC')[i] || 0}</span><span class="tag"><i class="ico ico-sil"></i>${bi('Finales perdues CCC')[i] || 0}</span><span class="tag">${bi('Participations CCC')[i] || 0} part.</span></span></div>
      <div class="ln"><span class="muted">Crossverse Dual Cup</span><span class="tags"><span class="tag gold"><i class="ico ico-tro"></i>${bi('Titres CDC')[i] || 0}</span><span class="tag"><i class="ico ico-sil"></i>${bi('Finales perdues CDC')[i] || 0}</span><span class="tag">${bi('Participations CDC')[i] || 0} part.</span></span></div></div>`).join('') : '';
    return `<div class="kpis">${kpi(N(G.length), 'éditions par équipes')}${kpi(N(winners.length), 'trophées décernés')}${kpi(N(uniq(D.teams.map(t => t.team)).length), 'équipes et duos')}${kpi(N(Object.keys(sel_).length), 'combattants sélectionnés')}</div>
      <div class="sect"><h2>Bilan par univers</h2><span>qui gagne le plus en CCC et en CDC ?</span></div><div class="grid g-auto" style="grid-template-columns:repeat(auto-fill,minmax(330px,1fr))">${ucells}</div>
      <div class="grid g2 mt2">${card('Les plus titrés en équipe', rowbars(tt))}${card('Les plus sélectionnés', rowbars(ss))}</div>`;
  };
  const eds = () => `<div class="filters"><button class="pill ${code ? '' : 'on'}" data-c="">Toutes</button>${TC.map(c => `<button class="pill ${code === c ? 'on' : ''}" data-c="${c}" style="--c:${cc(c)}">${c} · ${esc(D.compName[c] || '')}</button>`).join('')}</div>
    <div class="grid g2">${G.filter(g => !code || g.code === code).map(g => {
      const p = pal[g.season + '|' + g.code];
      return `<section class="tcard"><div class="th" style="--c:${cc(g.code)}"><div><b>${esc(g.comp)}</b><div class="muted sm">Saison ${esc(g.season)}</div></div><span class="tag gold">${esc(g.code)}</span></div><div class="tb">
        ${Object.entries(g.teams).map(([tn, ms]) => `<div class="tteam"><div class="tn">${p && p.winner === tn ? '<i class="ico ico-tro"></i>' : p && p.Finaliste === tn ? '<i class="ico ico-sil"></i>' : '<i class="ico ico-team"></i>'} ${esc(tn)} ${p && p.winner === tn ? '<span class="tag gold">Vainqueur</span>' : p && p.Finaliste === tn ? '<span class="tag">Finaliste</span>' : ''}</div>
          <div class="mem">${ms.map(t => fchip(t.name, /Capitaine/i.test(t.note || '') ? ' ★' : '', t.played === 'Non' ? 'off' : '')).join('')}</div></div>`).join('')}</div></section>`;
    }).join('')}</div>`;
  const sels = () => {
    const S = D.selections;
    const colorRes = t => (/Vainqueur/i.test(t) ? 'gold' : /Finaliste/i.test(t) ? 'good' : '');
    return `<div class="grid" style="gap:16px">${[...S.blocks].sort((a, b) => cmpSeason(a.season, b.season) || a.code.localeCompare(b.code)).map(bk => {
      const res = bk.rows.find(r => /^Résultat/i.test(r.role)), roles = bk.rows.filter(r => !/^Résultat/i.test(r.role));
      const used = bk.universes.map((u, i) => roles.some(r => r.vals[i]) ? i : -1).filter(i => i >= 0);
      const notes = bk.rows.map(r => r.note).filter(Boolean);
      return card(`${esc(bk.code)} · Saison ${esc(bk.season || '')}`, used.length ? `<div class="selgrid">${used.map(i => `<div class="selcol" style="--c:${uc(bk.universes[i])}"><div class="sh"><span>${esc(bk.universes[i])}</span>${res?.vals[i] ? `<span class="tag ${colorRes(res.vals[i])}">${esc(res.vals[i])}</span>` : ''}</div><div class="sb">${roles.filter(r => r.vals[i]).map(r => `<div class="sr">${av(r.vals[i], 28)}<div><small>${esc(r.role)}</small>${fl(r.vals[i])}</div></div>`).join('')}</div></div>`).join('')}</div>${notes.length ? `<div class="muted sm" style="margin-top:10px">${notes.map(esc).join(' · ')}</div>` : ''}` : '<p class="muted">Pas encore renseigné.</p>', `<span class="tag">${bk.code === 'CCC' ? 'Équipe de 10' : 'Duo'}</span>`);
    }).join('')}</div>`;
  };
  const draw = () => {
    $('#tbody').innerHTML = tab === 'over' ? over() : tab === 'eds' ? eds() : sels();
    $$('#tbody .pill').forEach(b => b.onclick = () => { code = b.dataset.c; draw(); });
  };
  setView(`${head('Équipes & sélections', 'Les compétitions par équipes et par duos : qui a joué, qui a gagné, et comment chaque ligue a composé ses sélections.')}${tabsHtml([['over', 'Vue d’ensemble'], ['eds', 'Équipes & duos par édition'], ['sel', 'Sélections des ligues']], tab)}<div id="tbody"></div>`, () => {
    draw(); $$('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  });
};

/* ═════════ FUTURS LICENCIÉS ═════════ */
ROUTES.future = () => {
  const F = D.future;
  const byU = F.reduce((m, f) => (m[f.Univers] = (m[f.Univers] || 0) + 1, m), {});
  const byS = F.reduce((m, f) => (m[f.Statut || '—'] = (m[f.Statut || '—'] || 0) + 1, m), {});
  setView(`${head('Futurs licenciés', 'Combattants prévus ou en réflexion, par univers.')}
    <div class="kpis">${kpi(N(F.length), 'combattants dans la liste')}${kpi(N(Object.keys(byU).length), 'univers concernés')}${Object.entries(byS).map(([s, v]) => kpi(N(v), esc(s), P(v, F.length, 0))).join('')}</div>
    <div class="grid g2 mt">${card('Par univers', bars(Object.entries(byU).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([u, v]) => ({ label: u, value: v, color: U_COL[u], text: `<b>${v}</b> · ${P(v, F.length, 0)}` }))))}
    ${card('Par saison d’arrivée', bars(Object.entries(F.reduce((m, f) => (m[f["Saison d'arrivée"] || 'Non planifié'] = (m[f["Saison d'arrivée"] || 'Non planifié'] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, text: `<b>${v}</b> · ${P(v, F.length, 0)}` }))))}</div>
    <div class="sect"><h2>La liste complète</h2></div><div id="fu"></div>`, () => {
    mkTable($('#fu'), {
      rows: F, pageSize: 25,
      cols: [{ k: 'n', l: 'Combattant', v: r => r.Combattant, h: r => `<b>${esc(r.Combattant)}</b>` }, { k: 'u', l: 'Univers', v: r => r.Univers, h: r => (U_COL[r.Univers] ? chip(r.Univers) : esc(r.Univers)) },
        { k: 's', l: 'Statut', v: r => r.Statut, h: r => `<span class="tag">${esc(r.Statut || '—')}</span>` }, { k: 'a', l: 'Saison d’arrivée', v: r => r["Saison d'arrivée"] }, { k: 'no', l: 'Note', v: r => r.Note, c: 'wrap' }],
    });
  });
};

/* ═════════ PSP ═════════ */
ROUTES.psp = () => {
  const P_ = D.psp;
  const byT = P_.reduce((m, p) => (m[p.Type || 'Non précisé'] = (m[p.Type || 'Non précisé'] || 0) + 1, m), {});
  const byP = P_.reduce((m, p) => (m[p.Patch] = (m[p.Patch] || 0) + 1, m), {});
  const byF = P_.reduce((m, p) => (m[p.Combattant] = (m[p.Combattant] || 0) + 1, m), {});
  const topF = Object.entries(byF).sort((a, b) => b[1] - a[1]).slice(0, 8);
  setView(`${head('Patchs (PSP)', 'Historique des Pre-Season Patch Notes : qui a été retouché, comment, et à quelle fréquence.')}
    <div class="kpis">${kpi(N(P_.length), 'modifications enregistrées')}${kpi(N(Object.keys(byP).length), 'patchs')}${kpi(N(Object.keys(byF).length), 'combattants concernés')}</div>
    <div class="grid g3 mt">
      ${card('Types de modification', bars(Object.entries(byT).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, text: `<b>${v}</b> · ${P(v, P_.length, 0)}` }))))}
      ${card('Modifications par patch', columnsChart(Object.entries(byP).sort().map(([k, v]) => ({ label: k, value: v }))))}
      ${card('Les plus retouchés', bars(topF.map(([k, v]) => ({ label: k, html: fl(k), value: v }))))}
    </div>
    <div class="sect"><h2>Toutes les modifications</h2></div>
    <div class="filters">${sel('pt', 'Tous les types', Object.keys(byT))}${sel('pp', 'Tous les patchs', Object.keys(byP).sort().reverse())}</div><div id="pt2"></div>`, () => {
    const t = mkTable($('#pt2'), {
      rows: P_, pageSize: 25,
      cols: [{ k: 'p', l: 'Patch', v: r => r.Patch }, { k: 's', l: 'Saison', v: r => r.Saison }, { k: 'c', l: 'Combattant', v: r => r.Combattant, h: r => fl(r.Combattant) },
        { k: 't', l: 'Type', v: r => r.Type, h: r => `<span class="tag">${esc(r.Type || '?')}</span>` }, { k: 'a', l: 'Avant', v: r => r['Stats avant'] }, { k: 'b', l: 'Après', v: r => r['Stats après'] }, { k: 'n', l: 'Note', v: r => r.Note, c: 'wrap' }],
    });
    const ap = () => { const a = $('#pt').value, b = $('#pp').value; t.set(P_.filter(r => (!a || (r.Type || 'Non précisé') === a) && (!b || String(r.Patch) === b))); };
    $('#pt').onchange = ap; $('#pp').onchange = ap;
  });
};

/* ═════════ ARÈNES ═════════ */
ROUTES.arenas = () => {
  const A = D.arenas, tot = sum(A, a => a["Nombre d'utilisation"]);
  setView(`${head('Arènes', 'Taille et fréquence d’utilisation de chaque arène.')}
    <div class="grid g2">
      ${card('Utilisation', bars([...A].sort(by(a => a["Nombre d'utilisation"], -1)).map(a => ({ label: a.Nom, value: a["Nombre d'utilisation"] || 0, text: `<b>${a["Nombre d'utilisation"] || 0}</b> · ${P(a["Nombre d'utilisation"] || 0, tot, 0)}` }))), `<span class="muted sm">${N(tot)} utilisations</span>`)}
      ${card('Taille (capacité)', bars([...A].sort(by(a => a.Taille, -1)).map(a => ({ label: a.Nom, value: a.Taille || 0, color: 'var(--good)', text: `<b>${N(a.Taille)}</b>` }))))}
    </div>
    <div class="sect"><h2>Tableau</h2></div><div id="at"></div>`, () => {
    mkTable($('#at'), { rows: A, search: false, pageSize: 30, sort: { k: 'u', dir: -1 },
      cols: [{ k: 'n', l: 'Arène', v: r => r.Nom, h: r => `<b>${esc(r.Nom)}</b>` }, { k: 't', l: 'Taille', n: 1, v: r => r.Taille }, { k: 'u', l: 'Utilisations', n: 1, v: r => r["Nombre d'utilisation"] }, { k: 'p', l: '% des utilisations', n: 1, v: r => pv(r["Nombre d'utilisation"] || 0, tot), h: r => P(r["Nombre d'utilisation"] || 0, tot) }] });
  });
};

/* ───────────── routeur, nav, recherche ───────────── */

/* ═════════ SAISIE DES COMBATS ═════════ */
async function api(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-UAF': '1' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg, bad = false) {
  $$('.toast').forEach(x => x.remove()); // un seul message à la fois
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.append(t); setTimeout(() => t.classList.add('on'), 10); setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 300); }, bad ? 6000 : 3200);
}
const SAISIE = { season: '', comp: '', phase: '', date: '', arena: '', mode: 'm' };
ROUTES.saisie = () => {
  const g = D.meta.google, can = g && g.configured;
  const S = SAISIE; S.season = S.season || D.meta.season || '';
  S.date = S.date || new Date().toISOString().slice(0, 10);
  const comps = uniq([...D.comps.competitions.map(c => c['Compétition']), ...D.fights.map(f => f.comp)].filter(Boolean)).sort();
  const arenas = uniq([...D.arenas.map(a => a.Nom), ...D.fights.slice(0, 200).map(f => f.arena)].filter(Boolean));
  if (!S.arena) S.arena = D.fights.find(f => f.arena)?.arena || '';
  const recent = D.fights.slice(0, 30);
  const opt = (id, arr) => `<datalist id="${id}">${arr.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  setView(`${head('Saisie des combats', 'Enregistre un combat directement dans le Google Sheets (il s’ajoute en haut de l’Historique des combats, formules comprises), ou supprime une erreur.')}
    ${can ? '' : `<div class="card" style="border-left:5px solid var(--bad);margin-bottom:16px"><b>Liaison Google Sheets inactive.</b> <span class="muted">${esc(g?.reason || '')} La saisie est désactivée.</span></div>`}
    <div class="grid g-12 ast">
      <section class="card saisie">
        <div class="chead"><h2>Nouveau combat</h2></div>
        <div class="fgrid">
          <label>Saison<input id="sSeason" value="${esc(S.season)}"></label>
          <label>Compétition<input id="sComp" list="lComp" value="${esc(S.comp)}" placeholder="Ultime Anime Fight"></label>
          <label>Phase / tour<input id="sPhase" list="lPhase" value="${esc(S.phase)}" placeholder="Poule A - Tour 3"></label>
          <label>Date<input id="sDate" type="date" value="${esc(S.date)}"></label>
          <label class="w2">Combattant A<input id="sA" list="lF" placeholder="Nom (ou « X / Y » pour un duo)"></label>
          <label class="w2">Combattant B<input id="sB" list="lF" placeholder="Nom (ou « X / Y » pour un duo)"></label>
          <div class="w4"><span class="lab">Résultat</span><div class="seg" id="sRes"><button data-v="A">A gagne</button><button data-v="N">Nul</button><button data-v="B">B gagne</button></div></div>
          <div class="w4"><span class="lab">Score / durée</span>
            <div class="seg sm" id="sMode"><button data-v="m">Durée (minutes)</button><button data-v="s">Manches</button><button data-v="">Aucun</button></div>
            <div class="scorebox" id="sScoreBox"></div></div>
          <label class="w2">Arène<input id="sArena" list="lArena" value="${esc(S.arena)}"></label>
          <label class="w2">Note<input id="sNote" placeholder="facultatif"></label>
        </div>
        <div id="sPreview" class="preview"></div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:14px"><button class="btn" id="sSave" ${can ? '' : 'disabled'}>Enregistrer dans le Sheets</button><span class="muted sm" id="sMsg"></span></div>
        ${opt('lComp', comps)}${opt('lF', D.F.map(f => f.name))}${opt('lArena', arenas)}<datalist id="lPhase"></datalist>
      </section>
      <section class="card">
        <div class="chead"><h2>Derniers combats</h2><span class="muted sm">les plus récents en haut</span></div>
        <div class="list" id="sRecent">${recent.map(f => `<div class="li" data-i="${f.i}">
          <div class="grow"><div>${f.team ? esc(f.a) : fl(f.a)} <span class="muted">vs</span> ${f.team ? esc(f.b) : fl(f.b)}</div>
          <div class="sub">${esc(f.comp)} · ${esc(f.phase || '')}${f.date ? ' · ' + esc(f.date.split('-').reverse().join('/')) : ''} · ${f.draw ? 'nul' : '<b>' + esc(f.winner || '?') + '</b>'}${f.score ? ' · ' + esc(f.score) : ''}</div></div>
          ${can ? `<button class="btn ghost sm del">Supprimer</button>` : ''}</div>`).join('')}</div>
      </section>
    </div>`, () => {
    let res = '';
    const v = id => $('#' + id).value.trim();
    const setSeg = (box, val) => $$('button', box).forEach(b => b.classList.toggle('on', b.dataset.v === val));
    const scoreBox = () => {
      const m = SAISIE.mode, box = $('#sScoreBox');
      box.innerHTML = m === 'm' ? `<input id="sMin" type="number" min="0" max="999" placeholder="26"> <span class="muted">minutes</span>`
        : m === 's' ? `<input id="sSa" type="number" min="0" max="20" placeholder="2"> <span class="muted">–</span> <input id="sSb" type="number" min="0" max="20" placeholder="0"> <span class="muted">manches (A – B)</span>${mancheEditor('A', 'B')}` : '<span class="muted">pas de score noté</span>';
      $$('input', box).forEach(i => i.addEventListener('input', preview));
      box.onclick = e => void mancheClick(e, ed => { try { const l = readManches(ed); if (l.length) { $('#sSa').value = l.filter(x => x.w === 'A').length; $('#sSb').value = l.filter(x => x.w === 'B').length; preview(); } } catch (err) { /* ligne incomplète */ } });
    };
    const score = () => {
      if (SAISIE.mode === 'm') { const x = v('sMin'); return x ? `${+x}m` : ''; }
      if (SAISIE.mode === 's') { const a = v('sSa'), b = v('sSb'); return a !== '' && b !== '' ? `${+a}/${+b}` : ''; }
      return '';
    };
    const known = s => members(s).length && members(s).every(n => D.fBy.has(n));
    function preview() {
      const a = v('sA'), b = v('sB'), out = [], warn = [];
      $('#sRes').querySelector('[data-v=A]').textContent = a ? `${a.split(' / ')[0].split(' ')[0]} gagne` : 'A gagne';
      $('#sRes').querySelector('[data-v=B]').textContent = b ? `${b.split(' / ')[0].split(' ')[0]} gagne` : 'B gagne';
      if (a && !known(a)) warn.push(`« ${a} » n’est pas dans le classement (faute de frappe ?)`);
      if (b && !known(b)) warn.push(`« ${b} » n’est pas dans le classement (faute de frappe ?)`);
      if (a && a === b) warn.push('Les deux combattants sont identiques.');
      const sc = score();
      if (SAISIE.mode === 's' && sc && res) {
        const [x, y] = sc.split('/').map(Number);
        if ((res === 'A' && x <= y) || (res === 'B' && y <= x) || (res === 'N' && x !== y)) warn.push(`Le score ${sc} ne colle pas avec le résultat choisi.`);
      }
      const A = D.fBy.get(a), B = D.fBy.get(b);
      if (A && B && a !== b) {
        const P_ = proba(A, B);
        const sr = f => (f.rank_history || []).find(r => r.season === v('sSeason'))?.rank ?? null;
        const ra = sr(A), rb = sr(B);
        out.push(`<div><span class="lab">Pronostic</span><b>${esc(a)} ${pct0(P_.p)}</b> – ${pct0(1 - P_.p)} ${esc(b)} <button class="btn ghost sm" type="button" id="sDuel">Fiche face-à-face</button></div>`);
        if (res) {
          const g2 = res === 'N' ? 0 : bareme(ra, rb, res === 'A');
          const pa = res === 'A' ? g2 : -g2;
          out.push(`<div><span class="lab">Points UAF</span>${esc(a)} <b class="${pa > 0 ? 'pos' : pa < 0 ? 'neg' : ''}">${pa > 0 ? '+' : ''}${pa}</b> · ${esc(b)} <b class="${-pa > 0 ? 'pos' : -pa < 0 ? 'neg' : ''}">${-pa > 0 ? '+' : ''}${-pa}</b> <span class="muted sm">(rangs de départ ${ra ?? 'NC'} / ${rb ?? 'NC'})</span></div>`);
        }
      }
      $('#sPreview').innerHTML = out.join('') + warn.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join('');
      const sd = $('#sDuel'); if (sd) sd.onclick = () => openDuel(a, b);
      // phases déjà utilisées dans cette compétition
      const ph = uniq(D.fights.filter(f => f.comp === v('sComp') && f.season === v('sSeason')).map(f => f.phase).filter(Boolean));
      $('#lPhase').innerHTML = ph.map(p => `<option value="${esc(p)}">`).join('');
    }
    setSeg($('#sRes'), res); setSeg($('#sMode'), SAISIE.mode); scoreBox(); preview();
    $('#sRes').onclick = e => { const b = e.target.closest('button'); if (!b) return; res = b.dataset.v; setSeg($('#sRes'), res); preview(); };
    $('#sMode').onclick = e => { const b = e.target.closest('button'); if (!b) return; SAISIE.mode = b.dataset.v; setSeg($('#sMode'), SAISIE.mode); scoreBox(); preview(); };
    $$('.saisie input').forEach(i => i.addEventListener('input', preview));
    $('#sSave').onclick = async () => {
      let man = [];
      try { man = SAISIE.mode === 's' ? readManches($('#sScoreBox .mtimes')) : []; } catch (err) { return toast(err.message, true); }
      const body = { season: v('sSeason'), comp: v('sComp'), phase: v('sPhase'), date: v('sDate'), a: v('sA'), b: v('sB'), result: res, score: score(), arena: v('sArena'), note: [manchesNote(man), v('sNote')].filter(Boolean).join(' | ') };
      if (!body.a || !body.b || !body.comp || !res) return toast('Il manque la compétition, un combattant ou le résultat.', true);
      if ($('#sPreview .warn') && !confirmBox.ok) { confirmBox.ok = true; $('#sMsg').textContent = 'Il y a des avertissements : reclique pour enregistrer quand même.'; return; }
      confirmBox.ok = false;
      const btn = $('#sSave'); btn.disabled = true; btn.textContent = 'Enregistrement…';
      try {
        await api('/api/fights/add', body);
        Object.assign(SAISIE, { season: body.season, comp: body.comp, phase: body.phase, date: body.date, arena: body.arena });
        await load('/api/data'); toast(`Combat enregistré : ${body.a} vs ${body.b}`); route();
      } catch (e) { toast('Échec : ' + e.message, true); btn.disabled = false; btn.textContent = 'Enregistrer dans le Sheets'; }
    };
    $('#sRecent').onclick = async e => {
      const b = e.target.closest('.del'); if (!b) return;
      const li = b.closest('.li'), f = D.fByI.get(+li.dataset.i);
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Confirmer ?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = 'Supprimer'; } }, 4000); return; }
      b.disabled = true; b.textContent = '…';
      try {
        await api('/api/fights/delete', { row: f.row, season: f.season, comp: f.comp, phase: f.phase, a: f.a, b: f.b, winner: f.winner || '' });
        await load('/api/data'); toast(`Combat supprimé : ${f.a} vs ${f.b}`); route();
      } catch (err) { toast('Échec : ' + err.message, true); b.disabled = false; b.textContent = 'Supprimer'; b.classList.remove('sure'); }
    };
  });
};
const confirmBox = { ok: false };

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const key = parts[0] || '';
  if (STATIC && ADMIN_ROUTES.includes(key)) { location.hash = '#/'; return; }
  const fn = ROUTES[key];
  $$('#nav a.ni').forEach(a => a.classList.toggle('on', a.dataset.r === ({ f: 'fighters', c: 'competitions', l: 'leagues' }[key] || key)));
  $('#side').classList.remove('open');
  try { (fn || ROUTES[''])(parts.slice(1), new URLSearchParams(qs || '')); }
  catch (e) { console.error(e); VIEW.innerHTML = `<div class="card"><h2>Oups, cette page a planté</h2><p class="muted">${esc(e.message)}</p></div>`; }
}

function buildNav() {
  $('#nav').innerHTML = PAGES.filter(g => !(STATIC && g.g === 'Gestion')).map(g => `<div class="ng">${g.g}</div>${g.items.map(([r, ic, l]) => `<a class="ni${r === 'orga' && STATIC ? ' livenav' : ''}" data-r="${r}" href="#/${r}">${r === 'orga' && STATIC ? `<span class="ldot"></span>${l}` : l}</a>`).join('')}`).join('');
}

function setupSearch() {
  const inp = $('#gs'), box = $('#gsr'); let items = [], cur = -1;
  const pages = PAGES.filter(g => !(STATIC && g.g === 'Gestion')).flatMap(g => g.items).map(([r, ic, l]) => ({ t: 'p', label: l, href: '#/' + r, key: norm(l) }));
  const render = () => {
    const q = norm(inp.value.trim());
    if (!q) { box.hidden = true; return; }
    const fs = D.F.filter(f => norm(f.name).includes(q)).sort(by(f => (norm(f.name).startsWith(q) ? 0 : 1) * 1000 + (f.rank ?? 999))).slice(0, 8).map(f => ({ t: 'f', label: f.name, sub: f.universe, href: '#/f/' + enc(f.name) }));
    const ps = pages.filter(p => p.key.includes(q)).slice(0, 4);
    items = [...fs, ...ps]; cur = items.length ? 0 : -1;
    box.innerHTML = items.length ? `${fs.length ? '<div class="gh">Combattants</div>' : ''}${items.map((i, k) => `${i.t === 'p' && (k === fs.length) ? '<div class="gh">Pages</div>' : ''}<a href="${i.href}" data-k="${k}" class="${k === cur ? 'on' : ''}"><span>${esc(i.label)}</span>${i.sub ? `<span class="muted sm">${esc(i.sub)}</span>` : ''}</a>`).join('')}` : '<div class="gh">Aucun résultat</div>';
    box.hidden = false;
  };
  const hl = () => $$('a', box).forEach(a => a.classList.toggle('on', +a.dataset.k === cur));
  inp.addEventListener('input', render);
  inp.addEventListener('focus', render);
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(items.length - 1, cur + 1); hl(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); hl(); }
    else if (e.key === 'Enter' && items[cur]) { location.hash = items[cur].href; inp.value = ''; box.hidden = true; inp.blur(); }
    else if (e.key === 'Escape') { box.hidden = true; inp.blur(); }
  });
  box.addEventListener('mousedown', e => { const a = e.target.closest('a'); if (a) { inp.value = ''; box.hidden = true; } });
  document.addEventListener('click', e => { if (!e.target.closest('.gs')) box.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); inp.focus(); inp.select(); } });
}

function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}

async function load(url = '/api/data') {
  if (STATIC) url = 'data.json?v=' + Date.now();
  const r = await fetch(url);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  prep(await r.json());
  $('#brandSeason').textContent = `Saison ${D.meta.season || ''}`;
  const g = D.meta.google;
  const src = g && g.configured
    ? (g.last_sync ? `<div class="src on">Google Sheets</div><div>Synchronisé à ${esc(g.last_sync.split(' ')[1])}</div>` : `<div class="src warn">Copie locale</div><div title="${esc(g.last_error || '')}">Synchro impossible</div>`)
    : `<div class="src">Copie locale</div><div>${esc(D.meta.file)}</div>`;
  if (STATIC) { $('#fileInfo').innerHTML = `<div class="src on">Données publiées</div><div>${esc(D.meta.published_at || D.meta.loaded_at)}</div>`; $('#reloadBtn').hidden = true; return; }
  $('#fileInfo').innerHTML = `${src}<div>Chargé à ${esc(D.meta.loaded_at.split(' ')[1])}</div>`;
  $('#reloadBtn').textContent = g && g.configured ? '↻ Synchroniser' : '↻ Recharger';
}

(async function init() {
  VIEW = $('#view');
  try { const t = localStorage.getItem('uaf-theme'); if (t) applyTheme(t); } catch (e) { /* ignore */ }
  try {
    await load();
  } catch (e) {
    $('#boot').innerHTML = `<p style="color:var(--bad);max-width:520px">Impossible de lire le classeur.<br><span class="muted">${esc(e.message)}</span></p>`;
    return;
  }
  $('#boot').remove(); $('#app').hidden = false;
  buildNav(); setupSearch();
  $('#burger').onclick = () => $('#side').classList.toggle('open');
  $('#themeBtn').onclick = () => {
    const cur = document.documentElement.dataset.theme || 'dark';
    const nx = cur === 'dark' ? 'light' : 'dark'; applyTheme(nx);
    try { localStorage.setItem('uaf-theme', nx); } catch (e) { /* ignore */ }
  };
  $('#reloadBtn').onclick = async e => {
    const b = e.currentTarget; b.textContent = '… synchro'; b.disabled = true;
    try { await load('/api/reload'); route(); } catch (err) { alert('Échec du rechargement : ' + err.message); }
    b.disabled = false;
  };
  window.addEventListener('hashchange', route);
  route();
})();

// compétitions en cours : bandeau rouge « EN DIRECT » sur l'accueil
function liveList() {
  return (D.orga || []).filter(o => o.status === 'En cours' && o.season === D.meta.season && !/^(NEW|SEL|CAL|FIN|CER|NMR|PSP)-/.test(o.id) && o.data && o.data.format);
}
function liveStage(o) {
  try { if (o.data.format === 'lp') return 'League Phase'; const st = compState(o.data); return st.champion ? 'Terminé' : st.stage || ''; } catch (e) { return ''; }
}
function liveStrip() {
  const L = liveList();
  if (!L.length) return '';
  return `<div class="live">${L.map(o => `<a class="livebtn" href="#/orga/${encodeURIComponent(o.id)}"><span class="ldot"></span><b>En direct</b><span class="lname">${esc(o.comp)}</span><span class="lstage">${esc(liveStage(o))}</span><span class="lgo">Suivre →</span></a>`).join('')}</div>`;
}
