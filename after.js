/* UAF Viewer — After UAF : les émissions (Markdown) rangées dans le temps, lisibles sur le site.
   Côté admin (viewer local) : on choisit quelles émissions sont en ligne ; « Publier le site » les envoie. */
'use strict';

const AK = { debrief: 'Debrief', preview: 'Preview', ceremonie: 'Cérémonie', between: 'Between UAF', annonce: 'Annonce', commentary: 'Commentary' };
const AFTER = { items: null, md: new Map() };
async function afterList(force) {
  if (AFTER.items && !force) return AFTER.items;
  try {
    const r = await fetch(STATIC ? 'after/index.json?v=' + Date.now() : '/api/after/list');
    const j = r.ok ? await r.json() : { items: [] };
    AFTER.items = j.items || []; AFTER.error = j.error || '';
  } catch (e) { AFTER.items = []; AFTER.error = ''; }
  return AFTER.items;
}
async function afterMd(id) {
  if (!AFTER.md.has(id)) {
    const r = await fetch(STATIC ? `after/${encodeURIComponent(id)}.md?v=${Date.now()}` : `/api/after/md?id=${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error('Émission introuvable.');
    AFTER.md.set(id, await r.text());
  }
  return AFTER.md.get(id);
}
const groupUni = g => { const n = norm(g); return Object.keys(U_COL).find(u => n.includes(norm(u))) || (/dbz|dragon/.test(n) ? 'Dragon Ball' : /mha/.test(n) ? 'My Hero Academia' : /jjk|jujutsu/.test(n) ? 'Jujutsu Kaisen' : /hxh|hunter/.test(n) ? 'Hunter X Hunter' : null); };
const fmtDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtMonth = iso => { const s = new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };

/* ───────── Markdown → HTML (titres, gras, italique, listes, tableaux, citations, séparateurs) ───────── */
function mdInline(s) {
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<b>$1</b>');
  h = h.replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>').replace(/(^|[^_\w])_(?!\s)(.+?)_(?!\w)/g, '$1<i>$2</i>');
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return h;
}
function mdRender(src) {
  const L = String(src || '').replace(/\r/g, '').split('\n'), out = [];
  let i = 0;
  const isTable = k => /^\s*\|/.test(L[k] || '') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(L[k + 1] || '');
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) { const b = []; i++; while (i < L.length && !/^```/.test(L[i])) b.push(L[i++]); i++; out.push(`<pre><code>${esc(b.join('\n'))}</code></pre>`); continue; }
    let m = /^(#{1,6})\s+(.*)$/.exec(l);
    if (m) { const n = Math.min(6, m[1].length + 1); out.push(`<h${n}>${mdInline(m[2].replace(/\s+#+\s*$/, ''))}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (isTable(i)) {
      const row = t => t.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const hd = row(L[i]); i += 2; const rows = [];
      while (i < L.length && /^\s*\|/.test(L[i])) rows.push(row(L[i++]));
      out.push(`<div class="twrap"><table class="t"><thead><tr>${hd.map(c => `<th>${mdInline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${mdInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(l)) { const b = []; while (i < L.length && /^\s*>/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); out.push(`<blockquote>${mdRender(b.join('\n'))}</blockquote>`); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ord = /^\s*\d+[.)]/.test(l), b = [];
      while (i < L.length && (/^\s*([-*+]|\d+[.)])\s+/.test(L[i]) || (/^\s{2,}\S/.test(L[i]) && b.length))) {
        if (/^\s*([-*+]|\d+[.)])\s+/.test(L[i])) b.push(L[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')); else b[b.length - 1] += ' ' + L[i].trim();
        i++;
      }
      out.push(`<${ord ? 'ol' : 'ul'}>${b.map(x => `<li>${mdInline(x)}</li>`).join('')}</${ord ? 'ol' : 'ul'}>`);
      continue;
    }
    const p = [];
    while (i < L.length && L[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(L[i]) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(L[i]) && !isTable(i)) p.push(L[i++].trim());
    const txt = p.join(' ');
    out.push(/^\*[^*].*\*$/.test(txt) ? `<p class="stage">${mdInline(txt)}</p>` : `<p>${mdInline(txt)}</p>`);
  }
  return out.join('\n');
}
// chaque nom de combattant cité devient un lien vers sa fiche
function linkNames(root, names) {
  const list = (names || []).filter(n => D.fBy.has(n)).sort((a, b) => b.length - a.length);
  if (!list.length) return;
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + list.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'gu');
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: t => (t.parentElement.closest('a,h1,h2,code') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const t of nodes) {
    re.lastIndex = 0; if (!re.test(t.data)) continue; re.lastIndex = 0;
    const span = document.createElement('span');
    span.innerHTML = esc(t.data).replace(re, n => `<a class="fl" href="#/f/${enc(n.replace(/&#39;/g, "'").replace(/&amp;/g, '&'))}">${n}</a>`);
    t.replaceWith(...span.childNodes);
  }
}

/* ───────── pages ───────── */
ROUTES.after = async ([id], q) => {
  setView(head('After UAF', 'Chargement des émissions…'));
  const items = await afterList(!id);
  if (id) return afterRead(items, id);
  const visible = STATIC ? items : items;
  const S = q.get('s') || '', G = q.get('g') || '', K = q.get('k') || '';
  const seasons = uniq(visible.map(x => x.season)), groups = uniq(visible.map(x => x.group).filter(Boolean)).sort(), kinds = uniq(visible.map(x => x.kind));
  const go = (k, v) => { const p = new URLSearchParams({ s: S, g: G, k: K }); p.set(k, v); for (const [a, b] of [...p]) if (!b) p.delete(a); return '#/after' + (p.toString() ? '?' + p : ''); };
  const sel = (k, cur, opts, all) => `<select onchange="location.hash=this.value">${[['', all], ...opts].map(([v, l]) => `<option value="${esc(go(k, v))}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const list = visible.filter(x => (!S || x.season === S) && (!G || x.group === G) && (!K || x.kind === K));
  const pending = STATIC ? [] : items.filter(x => !x.published);
  let lastM = '';
  const rows = list.map(x => {
    const M = fmtMonth(x.date), u = groupUni(x.group);
    const head_ = M !== lastM ? `<div class="am">${esc(M)}</div>` : ''; lastM = M;
    return `${head_}<div class="ai ${x.published === false ? 'off' : ''}" style="--c:${u ? uc(u) : 'var(--accent)'}">
      <a class="ai-l" href="#/after/${enc(x.id)}"><span class="ai-d">${esc(fmtDay(x.date))}${x.date_src === 'fichier' ? '<span class="muted" title="date du fichier"> ·</span>' : ''}</span>
        <span class="ai-t"><b>${esc(x.title)}</b><span class="sub">${x.group ? esc(x.group) + ' · ' : ''}${esc(x.season)}${x.names?.length ? ` · ${x.names.length} combattants cités` : ''}</span></span>
        <span class="tag ${x.kind === 'preview' ? '' : x.kind === 'ceremonie' ? 'gold' : x.kind === 'debrief' ? 'good' : ''}">${esc(AK[x.kind] || x.kind)}</span></a>
      ${STATIC ? '' : `<label class="ai-p sm" title="Mettre en ligne au prochain « Publier »"><input type="checkbox" data-pub="${esc(x.id)}" ${x.published ? 'checked' : ''}> en ligne${x.new ? ' <span class="tag bad">nouvelle</span>' : ''}</label>`}</div>`;
  }).join('');
  setView(`${head('After UAF', `Toutes les émissions de l’UAF TV, de la plus récente à la plus ancienne : debriefs, previews, cérémonies.${STATIC ? '' : ' Coche « en ligne » pour qu’une émission parte sur le site au prochain « Publier ».'}`)}
    ${!STATIC && AFTER.error ? `<div class="card" style="border-left:5px solid var(--bad)">${esc(AFTER.error)}</div>` : ''}
    ${!STATIC && pending.length ? `<section class="card next" style="margin-bottom:14px"><div class="chead"><h2>${pending.length} émission${pending.length > 1 ? 's' : ''} pas encore en ligne</h2><button class="btn sm" id="pubAll">Tout mettre en ligne</button></div><p class="muted sm">Elles partiront sur le site au prochain « Publier » (avec une annonce Discord si la case est cochée).</p></section>` : ''}
    <div class="filters">${seasons.length > 1 ? sel('s', S, seasons.map(x => [x, x]), 'Toutes les saisons') : ''}${sel('g', G, groups.map(x => [x, x]), 'Toutes les ligues et compétitions')}${sel('k', K, kinds.map(x => [x, AK[x] || x]), 'Tous les types')}<span class="muted sm">${list.length} émission${list.length > 1 ? 's' : ''}</span></div>
    <div class="alist">${rows || '<p class="muted">Aucune émission.</p>'}</div>`, () => {
    if (STATIC) return;
    const save = async (ids, on) => { try { await api('/api/after/publish', { ids, on }); await afterList(true); } catch (e) { toast('Échec : ' + e.message, true); } };
    $$('[data-pub]').forEach(c => c.onchange = async () => { await save([c.dataset.pub], c.checked); c.closest('.ai').classList.toggle('off', !c.checked); toast(c.checked ? 'En ligne au prochain « Publier ».' : 'Retirée du site au prochain « Publier ».'); });
    const pa = $('#pubAll'); if (pa) pa.onclick = async () => { await save(pending.map(x => x.id), true); toast(`${pending.length} émission(s) mises en ligne au prochain « Publier ».`); route(); };
  });
};
async function afterRead(items, id) {
  const x = items.find(i => i.id === id);
  if (!x) return setView(head('Émission introuvable', '<a href="#/after">← Toutes les émissions</a>'));
  let md = ''; try { md = await afterMd(id); } catch (e) { return setView(head('Émission introuvable', esc(e.message))); }
  const same = items.filter(i => i.group === x.group).sort((a, b) => a.date.localeCompare(b.date) || (a.j || 0) - (b.j || 0) || (a.kind === 'preview' ? -1 : 1));
  const k = same.indexOf(x), prev = same[k - 1], next = same[k + 1];
  const body = mdRender(md.replace(/^\s*#\s+.+\n/, ''));
  const u = groupUni(x.group);
  const nav = `<div class="anav">${prev ? `<a href="#/after/${enc(prev.id)}">← ${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a href="#/after/${enc(next.id)}" style="text-align:right">${esc(next.title)} →</a>` : '<span></span>'}</div>`;
  setView(`<div class="crumbs"><a href="#/after">After UAF</a> › ${esc(x.group || x.season)}</div>
    <article class="aread" style="--c:${u ? uc(u) : 'var(--accent)'}">
      <div class="ah"><div class="eyebrow">${esc(AK[x.kind] || x.kind)}${x.group ? ' · ' + esc(x.group) : ''} · ${esc(x.season)}</div><h1>${esc(x.title)}</h1>
        <div class="muted sm">${esc(new Date(x.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${Math.max(1, Math.round(x.words / 230))} min de lecture${!STATIC && !x.published ? ' · <span class="tag bad">pas en ligne</span>' : ''}</div></div>
      ${nav}<div class="md" id="mdBody">${body}</div>${nav}
      ${x.names?.length ? `<section class="card mt"><div class="chead"><h2>Combattants cités</h2></div><div class="chips">${x.names.filter(n => D.fBy.has(n)).map(n => `<a class="fchip" href="#/f/${enc(n)}">${av(n, 22)}${esc(n)}</a>`).join('')}</div></section>` : ''}
    </article>`, () => linkNames($('#mdBody'), x.names));
}

/* fiche combattant : « Cité dans N émissions » */
{
  const orig = ROUTES.f;
  ROUTES.f = (p, q) => {
    orig(p, q);
    const name = p[0];
    afterList().then(items => {
      const hits = items.filter(x => (STATIC || x.published) && (x.names || []).includes(name));
      if (!hits.length || location.hash.indexOf('#/f/') !== 0) return;
      VIEW.insertAdjacentHTML('beforeend', `<div class="sect"><h2>Cité dans ${hits.length} émission${hits.length > 1 ? 's' : ''} After UAF</h2></div>
        <section class="card"><div class="list">${hits.slice(0, 12).map(x => `<a class="li" href="#/after/${enc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><div class="sub">${esc(fmtDay(x.date))} · ${esc(x.group || x.season)}</div></div><span class="tag">${esc(AK[x.kind] || x.kind)}</span></a>`).join('')}</div>
        ${hits.length > 12 ? `<p class="muted sm mt">… et ${hits.length - 12} autres.</p>` : ''}</section>`);
    });
  };
}

/* menu */
{
  const at = PAGES.findIndex(g => g.g === 'Stats');
  PAGES.splice(at < 0 ? PAGES.length : at, 0, { g: 'Émissions', items: [['after', '', 'After UAF']] });
}
