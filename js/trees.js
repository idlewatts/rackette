// Wiring as one tree: every device hangs under what powers it (mains, PoE and USB power are all power), children
// in port order. Each card says how it's fed and where it sits; data-only cables (an uplink, a USB drive) are
// listed on the card, and the device they come from lists them too, as small links under it (so the Beelink shows
// the USB drive it talks to even though the PDU powers the drive). Port squares show what's free.
import { nodes, feeds, carries, powerTree, supplyOf, owner, outletBackup, batteryOf, portsOf, portFamily, wiringWarnings, fmtM } from './wiring.js';
import { rangeLabel, num } from './model.js';
import { edgeStyle } from './diagram.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const W = w => (w ? `${Math.round(w * 10) / 10} W` : '');
const PLACE = { left: 'Left of rack', right: 'Right of rack', top: 'On top of rack', behind: 'Behind rack', away: 'Away' };
const NETFAM = /^(Port|SFP|RJ45|wan|lan|sfp\+?)$/i, USBFAM = /^(USB-A|USB-C|usba|usbc|usb)$/i;

// Everything both views need: zones, what powers each device, and the cables left over.
function analyze(build, filter) {
  const N = nodes(build), all = (build.links || []).filter(l => N.has(l.from) && N.has(l.to) && l.from !== l.to);
  const shown = l => filter === 'all' || (filter === 'power' ? carries(l) : l.kind !== 'power');
  const links = all.filter(shown), F = feeds(build), T = powerTree(build);
  const inc = new Map(), out = new Map();
  for (const l of links) { (inc.get(l.to) || inc.set(l.to, []).get(l.to)).push(l); (out.get(l.from) || out.set(l.from, []).get(l.from)).push(l); }
  const feed = id => { const f = F.get(id); return f && links.includes(f) ? f : null; };
  // The cable a device hangs under: what powers it; with nothing powering it, its first data cable in.
  const parentOf = id => { const ins = inc.get(id) || []; return feed(id) || ins.find(l => l.kind === 'eth') || ins[0] || null; };
  const ids = new Set();
  for (const l of links) { ids.add(l.from); ids.add(l.to); }
  if (filter !== 'data') for (const n of N.values()) if (n.watts > 0 && !F.has(n.id)) ids.add(n.id);
  const portIdx = (id, lab) => { const i = portsOf(N.get(id)).findIndex(p => p.label === lab); return i < 0 ? 1e3 : i; };
  const warn = new Map();
  for (const w of wiringWarnings(build)) if (w.id) { if (!warn.has(w.id)) warn.set(w.id, []); warn.get(w.id).push(w.s); }
  return { N, all, links, F, T, inc, out, feed, parentOf, ids, portIdx, warn };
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
  const planned = n.ref.planned || (n.kind === 'content' && n.unit.planned);
  return `<button type="button" class="tr-card${n.kind === 'off' ? ' off' : ''}${planned ? ' plan' : ''}${owner(n) === sel ? ' sel' : ''}" data-pick="${esc(owner(n))}" data-id="${esc(id)}" style="--t:${n.tint}">
    <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg>
    <span class="tr-nm"><b>${esc(n.name)}</b><small>${esc(n.type)}${n.sub ? ' • ' + esc(n.sub) : ''}</small></span>
    <span class="tr-w">${W(A.T.draw.get(id) || n.watts)}</span>
    <span class="tr-x">${input}${planned ? '<span class="tr-pl">planned</span>' : ''}<span class="tr-loc">${esc(locOf(build, n))}</span>${strip(A, id)}${load(A, id)}${ws.map(w => `<span class="tr-warn">${esc(w.replace(n.name + ': ', ''))}</span>`).join('')}</span>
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

let jump = null;
export function renderTrees(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const A = analyze(build, filter);
  if (!A.ids.size) { el.innerHTML = `<p class="wempty">${A.all.length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`; return; }
  const P = new Map([...A.ids].map(id => [id, A.parentOf(id)]));
  const kids = new Map();
  for (const [id, l] of P) if (l && A.ids.has(l.from)) (kids.get(l.from) || kids.set(l.from, []).get(l.from)).push(l);
  // Port order, except the internet's way in (a modem or ONT) comes first, so the tree starts where the network does.
  const inet = id => { const n = A.N.get(id); return n.kind === 'off' && n.ref.kind === 'modem' ? 1 : 0; };
  for (const [p, ls] of kids) ls.sort((a, b) => inet(b.to) - inet(a.to) || A.portIdx(p, a.fp) - A.portIdx(p, b.fp));
  const seen = new Set();
  // Cables out of a device to something that hangs elsewhere (powered by something else): shown as links under it.
  const refsOf = id => (A.out.get(id) || []).filter(x => A.ids.has(x.to) && P.get(x.to) !== x).sort((a, b) => A.portIdx(id, a.fp) - A.portIdx(id, b.fp));
  const ref = x => {
    const n = A.N.get(x.to), st = edgeStyle(x), up = P.get(x.to), pn = up && A.N.get(up.from);
    return `<li class="tref${x.planned ? ' tplan' : ''}${st.dash && !x.planned ? ' tdot' : ''}" style="--c:${st.color}"><div class="tr-row"><span class="tr-via" style="--c:${st.color}">${esc(x.fp || 'any port')} <em>${how(A, x)}</em>${x.planned ? ' <em>planned</em>' : ''}</span>`
      + `<button type="button" class="tr-ref${owner(n) === sel ? ' sel' : ''}" data-pick="${esc(owner(n))}" data-jump="${esc(x.to)}" style="--t:${n.tint}" title="Go to ${esc(n.name)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg><b>${esc(n.name)}</b>${x.tp ? `<em>on ${esc(x.tp)}</em>` : ''}${pn ? `<small>${up.kind === 'power' ? 'powered by' : up.kind === 'eth' && up.poe ? 'PoE from' : up.kind === 'usb' ? 'USB power from' : 'under'} ${esc(pn.name)}${up.fp ? ' · ' + esc(up.fp) : ''} ↗</small>` : ''}</button></div></li>`;
  };
  const li = (id, l) => {
    if (seen.has(id)) return ''; seen.add(id);
    const ks = kids.get(id) || [], rs = refsOf(id), skip = new Set([l, ...ks, ...rs].filter(Boolean));
    const sub = [...ks.map(k => ({ l: k, h: () => li(k.to, k) })), ...rs.map(r => ({ l: r, h: () => ref(r) }))].sort((a, b) => A.portIdx(id, a.l.fp) - A.portIdx(id, b.l.fp) || inet(b.l.to) - inet(a.l.to));
    const st = l && edgeStyle(l);
    const input = l ? `<span class="tr-via" style="--c:${st.color}">${esc(l.fp || 'any port')} <em>${how(A, l)}</em>${backupTag(A, l)}${l.planned ? ' <em>planned</em>' : ''}</span>` : '';
    return `<li${st ? ` class="${l.planned ? 'tplan' : ''}${st.dash && !l.planned ? ' tdot' : ''}" style="--c:${st.color}"` : ''}><div class="tr-row">${card(build, A, id, sel, { input, lines: otherLines(A, id, skip) })}</div>${sub.length ? `<ul>${sub.map(x => x.h()).join('')}</ul>` : ''}</li>`;
  };
  // Wall outlet first, then anything else at the top (a modem with no power listed), biggest trees first.
  const roots = [...A.ids].filter(id => !P.get(id) || !A.ids.has(P.get(id).from));
  const head = id => { const n = A.N.get(id); return n.kind === 'off' && n.ref.kind === 'outlet' ? 0 : 1; };
  roots.sort((a, b) => head(a) - head(b) || (kids.get(b)?.length || 0) - (kids.get(a)?.length || 0));
  let body = roots.map(r => li(r, P.get(r))).join('');
  for (const id of A.ids) if (!seen.has(id)) body += li(id, null); // anything caught in a loop
  el.innerHTML = `<div class="trees"><section class="tp"><ul class="tr">${body}</ul></section></div>`;
  if (jump) { const c = el.querySelector(`.tr-card[data-id="${CSS.escape(jump)}"]`); jump = null; if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('flash'); } }
  el.onclick = e => { const c = e.target.closest('[data-pick]'); if (!c) return; jump = c.dataset.jump || null; onPick(c.dataset.pick); };
}
