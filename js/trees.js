// Wiring, two ways, both organised by where things are: off-rack gear that feeds the rack, the rack itself, and
// off-rack gear the rack feeds. Every device hangs under what powers it (mains, PoE or USB power are all power);
// data-only cables (an uplink, a USB drive) are listed on the card or drawn on their own rail.
//   renderTrees: three panels, "Into the rack" / "In the rack" / "Off the rack", each a tree.
//   renderFlow:  one top-to-bottom list, each device nudged left (into), centred (in) or right (off the rack);
//                power runs down rails on the left, data-only cables on the right.
import { nodes, feeds, carries, powerTree, supplyOf, owner, outletBackup, batteryOf, portsOf, portFamily, wiringWarnings, fmtM } from './wiring.js';
import { rangeLabel, num } from './model.js';
import { edgeStyle } from './diagram.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const W = w => (w ? `${Math.round(w * 10) / 10} W` : '');
const PLACE = { left: 'Left of rack', right: 'Right of rack', top: 'On top of rack', behind: 'Behind rack', away: 'Away' };
const ZONES = ['Into the rack', 'In the rack', 'Off the rack'];
const ZNOTE = ['Off-rack gear that feeds it', 'Units and what sits on their shelves', 'What the rack feeds'];
const NETFAM = /^(Port|SFP|RJ45|wan|lan|sfp\+?)$/i, USBFAM = /^(USB-A|USB-C|usba|usbc|usb)$/i;

// Everything both views need: zones, what powers each device, and the cables left over.
function analyze(build, filter) {
  const N = nodes(build), all = (build.links || []).filter(l => N.has(l.from) && N.has(l.to) && l.from !== l.to);
  const shown = l => filter === 'all' || (filter === 'power' ? carries(l) : l.kind !== 'power');
  const links = all.filter(shown), F = feeds(build), T = powerTree(build);
  const inRack = id => N.get(id).kind !== 'off', up = new Set();
  for (let grew = true; grew;) { grew = false; for (const l of all) if (!inRack(l.from) && !up.has(l.from) && (inRack(l.to) || up.has(l.to))) { up.add(l.from); grew = true; } }
  const zone = id => (inRack(id) ? 1 : up.has(id) ? 0 : 2);
  const inc = new Map(), out = new Map();
  for (const l of links) { (inc.get(l.to) || inc.set(l.to, []).get(l.to)).push(l); (out.get(l.from) || out.set(l.from, []).get(l.from)).push(l); }
  const feed = id => { const f = F.get(id); return f && links.includes(f) ? f : null; };
  // The cable a device hangs under: what powers it; with nothing powering it, its first data cable in.
  const parentOf = (id, sameZone = false) => {
    const f = feed(id), ins = inc.get(id) || [];
    if (!sameZone) return f || ins.find(l => l.kind === 'eth') || ins[0] || null;
    if (f && zone(f.from) === zone(id)) return f;
    return ins.find(l => l !== f && zone(l.from) === zone(id) && l.kind === 'eth') || ins.find(l => l !== f && zone(l.from) === zone(id)) || f || ins[0] || null;
  };
  const ids = new Set();
  for (const l of links) { ids.add(l.from); ids.add(l.to); }
  if (filter !== 'data') for (const n of N.values()) if (n.watts > 0 && !F.has(n.id)) ids.add(n.id);
  const portIdx = (id, lab) => { const i = portsOf(N.get(id)).findIndex(p => p.label === lab); return i < 0 ? 1e3 : i; };
  const warn = new Map();
  for (const w of wiringWarnings(build)) if (w.id) { if (!warn.has(w.id)) warn.set(w.id, []); warn.get(w.id).push(w.s); }
  return { N, all, links, F, T, zone, inc, out, feed, parentOf, ids, portIdx, warn };
}

// Where a device is, as a chip.
const locOf = (build, n) => n.kind === 'item' ? 'Rack ' + rangeLabel(build, n.ref) : n.kind === 'content' ? 'Shelf ' + rangeLabel(build, n.unit)
  : (PLACE[n.ref.where] || 'Off rack') + (n.ref.where === 'away' && num(n.ref.dist) ? ' · ' + fmtM(num(n.ref.dist)) : '');
// How a cable carries things, in a few words.
function how(A, l) {
  const to = A.N.get(l.to);
  if (l.kind === 'eth') return l.poe ? 'PoE' : 'LAN';
  if (l.kind === 'usb') return l.bus !== false ? 'USB power' : 'USB data';
  if (l.kind === 'power') return to.psu === 'brick' ? 'brick' : to.psu === 'charger' ? 'charger' : 'power';
  return l.kind === 'video' ? 'video' : 'cable';
}
const backupTag = (A, l) => { const ob = l.kind === 'power' ? outletBackup(A.N.get(l.from), l.fp) : null; return ob ? ` <span class="${ob}">${ob === 'battery' ? 'battery' : 'surge only'}</span>` : ''; };

// Port squares for hubs of power, network or USB: filled = in use (cable colour), hollow = free; front, then rear.
function strip(A, id) {
  const n = A.N.get(id), s = supplyOf(n);
  const ps = portsOf(n).filter(p => { const f = portFamily(p.label); return s.outlets ? /^(Outlet|USB-C)$/.test(f) && !/^(Rear|Front) /.test(p.label) : NETFAM.test(f) || USBFAM.test(f); });
  if (ps.length < 2) return '';
  const used = new Map();
  for (const l of A.all) { if (l.from === id && l.fp) used.set(l.fp, l); if (l.to === id && l.tp) used.set(l.tp, l); }
  let last = null, sq = '';
  for (const p of ps) {
    if (last && p.face !== last) sq += '<span class="sep"></span>';
    last = p.face;
    const l = used.get(p.label), ob = outletBackup(n, p.label), who = l ? A.N.get(l.from === id ? l.to : l.from).name : 'free';
    sq += `<i class="${l ? 'u' : ''}${ob ? ' ' + ob : ''}"${l ? ` style="--pc:${edgeStyle(l).color}"` : ''} title="${esc(`${p.label}${ob ? (ob === 'battery' ? ' · battery' : ' · surge only') : ''}: ${who}`)}"></i>`;
  }
  const free = ps.filter(p => !used.has(p.label)).length;
  return `<span class="tr-ports">${sq}</span><span>${free ? `<b>${free} free</b> of ${ps.length}` : `all ${ps.length} used`}</span>`;
}
// Load on a supply, briefly.
function load(A, id) {
  const n = A.N.get(id), s = supplyOf(n), ks = A.T.kids.get(id) || [], bits = [];
  const mains = ks.filter(l => l.kind === 'power'), poe = ks.filter(l => l.kind === 'eth'), B = batteryOf(n);
  if (B && B.surge) { const on = k => mains.filter(l => outletBackup(n, l.fp) === k).length; bits.push(`battery ${on('battery')}/${B.battery} · surge ${on('surge')}/${B.surge}`); }
  if (s.maxW) bits.push(`${W(mains.reduce((a, l) => a + A.T.draw.get(l.to), 0))} of ${s.maxW} W`);
  if (poe.length && s.poeW) bits.push(`PoE ${W(poe.reduce((a, l) => a + A.T.draw.get(l.to), 0))} of ${s.poeW} W`);
  return bits.map(b => `<span>${b}</span>`).join('');
}

function card(build, A, id, sel, { input = '', lines = '' } = {}) {
  const n = A.N.get(id), ws = A.warn.get(id) || [];
  return `<button type="button" class="tr-card${n.kind === 'off' ? ' off' : ''}${owner(n) === sel ? ' sel' : ''}" data-pick="${esc(owner(n))}" style="--t:${n.tint}">
    <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg>
    <span class="tr-nm"><b>${esc(n.name)}</b><small>${esc(n.type)}${n.sub ? ' • ' + esc(n.sub) : ''}</small></span>
    <span class="tr-w">${W(A.T.draw.get(id) || n.watts)}</span>
    <span class="tr-x">${input}<span class="tr-loc">${esc(locOf(build, n))}</span>${strip(A, id)}${load(A, id)}${ws.map(w => `<span class="tr-warn">${esc(w.replace(n.name + ': ', ''))}</span>`).join('')}</span>
    ${lines}</button>`;
}
// Cables a card lists besides the one it hangs under: "LAN ← UCG Ultra · RJ45 1", "USB data → WD Red DAS".
function otherLines(A, id, skip) {
  const ls = [...(A.inc.get(id) || []), ...(A.out.get(id) || [])].filter(l => !skip.has(l));
  if (!ls.length) return '';
  const row = l => {
    const inn = l.to === id, o = A.N.get(inn ? l.from : l.to), st = edgeStyle(l);
    const port = inn ? l.fp : l.tp, mine = inn ? l.tp : l.fp;
    return `<span class="tr-ln" style="--c:${st.color}"><i></i>${how(A, l)} ${inn ? '←' : '→'} <b>${esc(o.name)}</b>${port ? ' · ' + esc(port) : ''}${mine ? ` <em>on ${esc(mine)}</em>` : ''}${l.planned ? ' <em>planned</em>' : ''}</span>`;
  };
  return `<span class="tr-lns">${ls.map(row).join('')}</span>`;
}

export function renderTrees(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const A = analyze(build, filter);
  if (!A.ids.size) { el.innerHTML = `<p class="wempty">${A.all.length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`; return; }
  const P = new Map([...A.ids].map(id => [id, A.parentOf(id, true)]));
  const kids = new Map();
  for (const [id, l] of P) if (l && A.zone(l.from) === A.zone(id) && A.ids.has(l.from)) (kids.get(l.from) || kids.set(l.from, []).get(l.from)).push(l);
  for (const [p, ls] of kids) ls.sort((a, b) => A.portIdx(p, a.fp) - A.portIdx(p, b.fp));
  const seen = new Set();
  const li = (id, l, root) => {
    if (seen.has(id)) return ''; seen.add(id);
    const ks = kids.get(id) || [], skip = new Set([l, ...ks].filter(Boolean));
    let input = '';
    if (l) {
      const cross = A.zone(l.from) !== A.zone(id);
      input = `<span class="tr-via" style="--c:${edgeStyle(l).color}">${cross ? (A.zone(id) > A.zone(l.from) ? '↗ ' : '↘ ') + `<b>${esc(A.N.get(l.from).name)}</b> · ` : ''}${esc(l.fp || 'any port')} <em>${how(A, l)}</em>${backupTag(A, l)}${l.planned ? ' <em>planned</em>' : ''}</span>`;
    }
    const st = l && !root ? edgeStyle(l) : null;
    return `<li${st ? ` class="${l.planned ? 'tplan' : ''}${st.dash && !l.planned ? ' tdot' : ''}" style="--c:${st.color}"` : ''}><div class="tr-row">${card(build, A, id, sel, { input, lines: otherLines(A, id, skip) })}</div>${ks.length ? `<ul>${ks.map(k => li(k.to, k, false)).join('')}</ul>` : ''}</li>`;
  };
  const panels = [0, 1, 2].map(z => {
    const roots = [...A.ids].filter(id => A.zone(id) === z && !(P.get(id) && A.zone(P.get(id).from) === z && A.ids.has(P.get(id).from)));
    // Heads first (wall outlet, modem), then by what feeds them, then by size of tree.
    roots.sort((a, b) => (!!P.get(a) - !!P.get(b)) || (kids.get(b)?.length || 0) - (kids.get(a)?.length || 0));
    if (!roots.length) return '';
    const body = roots.map(r => li(r, P.get(r), true)).join('');
    return `<section class="tp z${z}"><h3><i></i>${ZONES[z]}<small>${ZNOTE[z]}</small></h3><ul class="tr">${body}</ul></section>`;
  });
  el.innerHTML = `<div class="trees">${panels.join('')}</div>`;
  el.onclick = e => { const c = e.target.closest('[data-pick]'); if (c) onPick(c.dataset.pick); };
}

// ---- flow ----
const GAP = 10, CH = 54, CW = 400, SHIFT = 54, RG = 11;
export function renderFlow(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const A = analyze(build, filter);
  if (!A.ids.size) { el.innerHTML = `<p class="wempty">${A.all.length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`; return; }
  // One tree over everything (by what powers each device), walked depth-first so every device sits below its feed.
  const P = new Map([...A.ids].map(id => [id, A.parentOf(id)]));
  const kids = new Map();
  for (const [id, l] of P) if (l && A.ids.has(l.from)) (kids.get(l.from) || kids.set(l.from, []).get(l.from)).push(l);
  for (const [p, ls] of kids) ls.sort((a, b) => A.portIdx(p, a.fp) - A.portIdx(p, b.fp));
  const rows = [], row = new Map();
  const walk = id => { if (row.has(id)) return; row.set(id, rows.length); rows.push(id); for (const l of kids.get(id) || []) walk(l.to); };
  const roots = [...A.ids].filter(id => !P.get(id) || !A.ids.has(P.get(id).from));
  roots.sort((a, b) => A.zone(a) - A.zone(b) || (kids.get(b)?.length || 0) - (kids.get(a)?.length || 0));
  for (const r of roots) walk(r);
  for (const id of A.ids) walk(id); // anything left in a loop

  // Left rails: one per device with children, spanning to its last child; nested rails sit closer to the cards.
  const prim = new Set([...P.values()].filter(Boolean));
  const lane = (ivs) => { const ends = []; for (const iv of ivs.sort((a, b) => a.a - b.a || b.b - a.b)) { let c = ends.findIndex(e => e < iv.a); if (c < 0) c = ends.length; ends[c] = iv.b; iv.col = c; } return ends.length; };
  const left = [...kids].filter(([p]) => row.has(p)).map(([p, ls]) => ({ p, ls, a: row.get(p), b: Math.max(...ls.map(l => row.get(l.to))) }));
  const nl = lane(left), LG = 14 + nl * RG + 14;
  const right = A.links.filter(l => !prim.has(l) && row.has(l.from) && row.has(l.to)).map(l => ({ l, a: Math.min(row.get(l.from), row.get(l.to)), b: Math.max(row.get(l.from), row.get(l.to)) }));
  const nr = lane(right);
  // Rows: a card is one line taller when it lists data-only cables.
  const extra = id => [...(A.inc.get(id) || []), ...(A.out.get(id) || [])].filter(k => k !== P.get(id) && !(kids.get(id) || []).includes(k)).length > 0;
  const top = []; rows.reduce((t, id, i) => { top[i] = t; return t + CH + (extra(id) ? 16 : 0) + GAP; }, 34);
  const x = id => LG + A.zone(id) * SHIFT, y = id => top[row.get(id)];
  const RX = LG + 2 * SHIFT + CW + 14, Wd = RX + nr * RG + 18, Ht = (rows.length ? top.at(-1) + CH + 16 : 0) + 20;
  const focus = sel ? new Set([...A.ids].filter(id => owner(A.N.get(id)) === sel)) : new Set();
  const hot = l => focus.has(l.from) || focus.has(l.to), dim = focus.size > 0;

  const paths = [];
  for (const r of left) {
    const rx = 14 + r.col * RG, y0 = y(r.p) + CH - 14, col = new Set(r.ls.map(l => edgeStyle(l).color)).size === 1 ? edgeStyle(r.ls[0]).color : 'var(--mut)';
    const anyHot = r.ls.some(hot);
    paths.push(`<path class="fr-rail${dim && !anyHot ? ' dim' : ''}" d="M${x(r.p)} ${y0}H${rx + 6}Q${rx} ${y0} ${rx} ${y0 + 6}V${y(r.ls.reduce((m, l) => (row.get(l.to) > row.get(m.to) ? l : m)).to) + 12}" stroke="${col}"/>`);
    for (const l of r.ls) {
      const st = edgeStyle(l), yy = y(l.to) + 18;
      paths.push(`<path class="fr-stub${dim && !hot(l) ? ' dim' : ''}" d="M${rx} ${yy - 6}Q${rx} ${yy} ${rx + 6} ${yy}H${x(l.to) - 3}" stroke="${st.color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''} marker-end="url(#fr-ar)"><title>${esc(`${A.N.get(l.from).name}${l.fp ? ' · ' + l.fp : ''} → ${A.N.get(l.to).name}`)}</title></path>`);
    }
  }
  for (const r of right) {
    const l = r.l, st = edgeStyle(l), rx = RX + r.col * RG, ya = y(l.from) + 22, yb = y(l.to) + 34, s = Math.sign(yb - ya) || 1;
    paths.push(`<path class="fr-data${dim && !hot(l) ? ' dim' : ''}" d="M${x(l.from) + CW} ${ya}H${rx - 6}Q${rx} ${ya} ${rx} ${ya + 6 * s}V${yb - 6 * s}Q${rx} ${yb} ${rx - 6} ${yb}H${x(l.to) + CW + 3}" stroke="${st.color}" stroke-width="${Math.min(st.width, 2)}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''} marker-end="url(#fr-al)"><title>${esc(`${how(A, l)}: ${A.N.get(l.from).name}${l.fp ? ' · ' + l.fp : ''} → ${A.N.get(l.to).name}${l.tp ? ' · ' + l.tp : ''}`)}</title></path>`);
  }
  // Each card says how it's fed (port and kind) and lists its data-only cables.
  const cards = rows.map(id => {
    const l = P.get(id), others = new Set([l, ...(kids.get(id) || [])].filter(Boolean));
    const input = l ? `<span class="tr-via" style="--c:${edgeStyle(l).color}">${esc(l.fp || 'any port')} <em>${how(A, l)}</em>${backupTag(A, l)}${l.planned ? ' <em>planned</em>' : ''}</span>` : '';
    const data = [...(A.inc.get(id) || []), ...(A.out.get(id) || [])].filter(k => !others.has(k));
    const dl = data.length ? `<span class="fr-dl">${data.map(k => `${how(A, k)} ${k.to === id ? '← ' + esc(A.N.get(k.from).name) : '→ ' + esc(A.N.get(k.to).name)}`).join(' · ')}</span>` : '';
    return `<div class="fr-c${dim && !focus.has(id) && ![...others, ...data].some(hot) ? ' dim' : ''}" style="left:${x(id)}px;top:${y(id)}px;width:${CW}px">${card(build, A, id, sel, { input, lines: dl })}</div>`;
  });
  const head = [0, 1, 2].filter(z => rows.some(id => A.zone(id) === z)).map(z => `<span class="z${z}" style="left:${LG + z * SHIFT}px">${['← into the rack', 'in the rack', 'off the rack →'][z]}</span>`).join('');
  el.innerHTML = `<div class="flow" style="width:${Wd}px;height:${Ht}px"><div class="fr-head">${head}</div>
    <svg class="fr-svg" width="${Wd}" height="${Ht}" aria-hidden="true"><defs>
      <marker id="fr-ar" viewBox="0 0 8 8" refX="6" refY="4" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 8 4 0 8z" fill="context-stroke"/></marker>
      <marker id="fr-al" viewBox="0 0 8 8" refX="6" refY="4" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 8 4 0 8z" fill="context-stroke"/></marker></defs>${paths.join('')}</svg>${cards.join('')}</div>`;
  el.onclick = e => { const c = e.target.closest('[data-pick]'); if (c) onPick(c.dataset.pick); else if (e.target.closest('.flow')) onPick(null); };
}
