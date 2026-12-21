// Wiring as one tree: every device hangs under what powers it (mains, PoE and USB power are all power), children
// in port order, drawn on the left. Data cables are drawn as lanes on the right (see drawLanes), so a bridge powered
// by the PDU and fed by the gateway shows both. Port squares show what's free.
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

function card(build, A, id, sel, { input = '', din = '' } = {}) {
  const n = A.N.get(id), ws = A.warn.get(id) || [];
  const planned = n.ref.planned || (n.kind === 'content' && n.unit.planned);
  return `<button type="button" class="tr-card${n.kind === 'off' ? ' off' : ''}${planned ? ' plan' : ''}${owner(n) === sel ? ' sel' : ''}" data-pick="${esc(owner(n))}" data-id="${esc(id)}" style="--t:${n.tint}">
    <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg>
    <span class="tr-nm"><b>${esc(n.name)}</b><small>${esc(n.type)}${n.sub ? ' • ' + esc(n.sub) : ''}</small></span>
    <span class="tr-w">${W(A.T.draw.get(id) || n.watts)}</span>
    <span class="tr-x">${input}${planned ? '<span class="tr-pl">planned</span>' : ''}<span class="tr-loc">${esc(locOf(build, n))}</span>${din}${strip(A, id)}${load(A, id)}${ws.map(w => `<span class="tr-warn">${esc(w.replace(n.name + ': ', ''))}</span>`).join('')}</span></button>`;
}
// Data lanes: the cards keep the power tree on the left; every data cable is drawn on the right as a lane: a
// vertical line beside the cards from its source (a dot, leaving the card's bottom edge) to each device it feeds (an
// arrow into the card's top edge). One lane per source and cable kind, packed so lanes that overlap never share a
// column; short lanes sit nearest the cards. The filter only fades a side, so cards never move when it changes.
const LANE = () => (innerWidth < 700 ? 10 : 16);
function drawLanes(sec, A, order, sel, filter) {
  sec.querySelector('svg.lanes')?.remove();
  if (filter === 'power') { sec.style.paddingRight = ''; return; }
  const at = new Map(order.map((id, i) => [id, i]));
  const groups = new Map();
  for (const l of A.all) {
    if (l.kind === 'power' || !at.has(l.from) || !at.has(l.to)) continue;
    const k = l.from + '|' + l.kind + (l.kind === 'eth' && l.poe ? 'p' : '') + (edgeStyle(l).dash ? 'd' : '');
    (groups.get(k) || groups.set(k, { from: l.from, ls: [] }).get(k)).ls.push(l);
  }
  const G = [...groups.values()].map(g => { const ix = [g.from, ...g.ls.map(l => l.to)].map(id => at.get(id)); return { ...g, lo: Math.min(...ix), hi: Math.max(...ix) }; });
  G.sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo) || a.lo - b.lo);
  const cols = [];
  for (const g of G) { let k = cols.findIndex(c => c.every(o => g.hi < o.lo || g.lo > o.hi)); if (k < 0) { k = cols.length; cols.push([]); } cols[k].push(g); g.k = k; }
  const lw = LANE();
  sec.style.paddingRight = cols.length ? `${18 + cols.length * lw}px` : '';
  if (!G.length) return;
  const box = sec.getBoundingClientRect(), rect = new Map();
  for (const c of sec.querySelectorAll('.tr-card[data-id]')) { const r = c.getBoundingClientRect(); rect.set(c.dataset.id, { x: r.right - box.left, top: r.top - box.top, bot: r.bottom - box.top }); }
  const right = Math.max(...[...rect.values()].map(r => r.x));
  // Several cables meeting one card edge are spread out a little.
  const ins = new Map(), outs = new Map(), slot = (m, id) => { const n = m.get(id) || 0; m.set(id, n + 1); return n * 7; };
  const NS = 'http://www.w3.org/2000/svg';
  let back = '', front = '';
  const bg = getComputedStyle(sec).getPropertyValue('--pane').trim() || getComputedStyle(document.body).backgroundColor;
  for (const g of G) {
    const s = rect.get(g.from); if (!s) continue;
    const x = right + 12 + g.k * lw, st = edgeStyle(g.ls[0]);
    const touches = sel && (A.N.get(g.from) && [g.from, ...g.ls.map(l => l.to)].some(id => owner(A.N.get(id)) === sel));
    const op = sel && !touches ? 0.28 : 1, w = Math.min(st.width, 2.6) + (touches ? 0.8 : 0);
    const dash = st.dash ? ` stroke-dasharray="${st.dash}"` : '';
    const sy = s.bot - 9 - slot(outs, g.from), ys = [sy];
    let stubs = `<path d="M${s.x} ${sy}H${x}"/>`;
    let heads = `<circle cx="${s.x + 1}" cy="${sy}" r="3.2" fill="${st.color}" stroke="none"/>`;
    for (const l of g.ls) {
      const t = rect.get(l.to); if (!t) continue;
      const ty = t.top + 13 + slot(ins, l.to); ys.push(ty);
      stubs += `<path d="M${x} ${ty}H${t.x + 6}"/>`;
      heads += `<path d="M${t.x + 1} ${ty}l6 -4v8z" fill="${st.color}" stroke="none"/>`;
    }
    const vy = `<path d="M${x} ${Math.min(...ys)}V${Math.max(...ys)}"/>`;
    back += `<g opacity="${op}" fill="none" stroke="${st.color}" stroke-width="${w}"${dash}>${vy}</g>`;
    // Horizontal stubs bridge over other lanes: a gap in the background colour under each.
    front += `<g opacity="${op}"><g fill="none" stroke="${bg}" stroke-width="${w + 4}">${stubs}</g><g fill="none" stroke="${st.color}" stroke-width="${w}" stroke-linecap="round"${dash}>${stubs}</g>${heads}</g>`;
  }
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'lanes'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', box.width); svg.setAttribute('height', box.height);
  svg.innerHTML = back + front;
  sec.appendChild(svg);
}

let ro = null;
export function renderTrees(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const A = analyze(build, 'all');
  if (!A.ids.size) { el.innerHTML = `<p class="wempty">${A.all.length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`; return; }
  const P = new Map([...A.ids].map(id => [id, A.parentOf(id)]));
  const kids = new Map();
  for (const [id, l] of P) if (l && A.ids.has(l.from)) (kids.get(l.from) || kids.set(l.from, []).get(l.from)).push(l);
  // Port order, except the internet's way in (a modem or ONT) comes first, then network gear (anything that feeds
  // Ethernet to others: gateway, switches), so the network sits together near the top and its data lanes stay short.
  const inet = id => { const n = A.N.get(id); return n.kind === 'off' && n.ref.kind === 'modem' ? 1 : 0; };
  const net = id => ((A.out.get(id) || []).some(l => l.kind === 'eth') ? 1 : 0);
  for (const [p, ls] of kids) ls.sort((a, b) => inet(b.to) - inet(a.to) || net(b.to) - net(a.to) || A.portIdx(p, a.fp) - A.portIdx(p, b.fp));
  const seen = new Set(), order = [];
  const hasData = id => [...(A.inc.get(id) || []), ...(A.out.get(id) || [])].some(l => l.kind !== 'power');
  const hasPower = id => [...(A.inc.get(id) || []), ...(A.out.get(id) || [])].some(carries);
  const li = (id, l) => {
    if (seen.has(id)) return ''; seen.add(id); order.push(id);
    const ks = kids.get(id) || [];
    const st = l && edgeStyle(l);
    const input = l ? `<span class="tr-via" style="--c:${st.color}">${esc(l.fp || 'any port')} <em>${how(A, l)}</em>${backupTag(A, l)}${l.planned ? ' <em>planned</em>' : ''}</span>` : '';
    // Data cables into this card that aren't the line it hangs from: the source port, in the lane's colour.
    const din = (A.inc.get(id) || []).filter(x => x.kind !== 'power' && x !== l).map(x => `<span class="tr-din" style="--c:${edgeStyle(x).color}">${esc(x.fp || 'any port')} <em>${how(A, x)}</em></span>`).join('');
    const fade = (filter === 'data' && !hasData(id)) || (filter === 'power' && !hasPower(id));
    return `<li class="${l && carries(l) ? 'tpow' : 'tnone'}${l?.planned ? ' tplan' : ''}${st?.dash && !l.planned ? ' tdot' : ''}${fade ? ' tfade' : ''}"${st ? ` style="--c:${st.color}"` : ''}><div class="tr-row">${card(build, A, id, sel, { input, din })}</div>${ks.length ? `<ul>${ks.map(k => li(k.to, k)).join('')}</ul>` : ''}</li>`;
  };
  // Wall outlet first, then anything else at the top (a modem with no power listed), biggest trees first.
  const roots = [...A.ids].filter(id => !P.get(id) || !A.ids.has(P.get(id).from));
  const head = id => { const n = A.N.get(id); return n.kind === 'off' && n.ref.kind === 'outlet' ? 0 : 1; };
  roots.sort((a, b) => head(a) - head(b) || (kids.get(b)?.length || 0) - (kids.get(a)?.length || 0));
  let body = roots.map(r => li(r, P.get(r))).join('');
  for (const id of A.ids) if (!seen.has(id)) body += li(id, null); // anything caught in a loop
  el.innerHTML = `<div class="trees f-${filter}"><section class="tp"><ul class="tr">${body}</ul></section></div>`;
  const sec = el.querySelector('.tp');
  const draw = () => drawLanes(sec, A, order, sel, filter);
  draw(); requestAnimationFrame(draw);
  ro?.disconnect(); ro = new ResizeObserver(() => requestAnimationFrame(draw)); ro.observe(el.querySelector('.trees'));
  el.onclick = e => { const c = e.target.closest('[data-pick]'); if (c) onPick(c.dataset.pick); };
}
