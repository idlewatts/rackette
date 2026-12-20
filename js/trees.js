// Wiring as trees: one panel each for power, network and USB / video. Power and network are (nearly) trees, so each
// reads top-down with no crossings: every connector is labelled with the port it uses, children come in port order,
// and each card says where the device is (in the rack, or off it and how far). Port squares show what's free.
import { nodes, powerTree, netTree, supplyOf, owner, outletBackup, batteryOf, portsOf, portFamily, wiringWarnings, fmtM } from './wiring.js';
import { rangeLabel, num } from './model.js';
import { edgeStyle } from './diagram.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const W = w => (w ? `${Math.round(w * 10) / 10} W` : '');
const WHAT = new WeakMap(); // link -> what it carries, for its connector label
const PLACE = { left: 'Left of rack', right: 'Right of rack', top: 'On top of rack', behind: 'Behind rack', away: 'Away' };
const FAM = {
  power: f => /^(Outlet|USB-C)$/.test(f),
  net: f => /^(Port|SFP|RJ45|wan|lan|sfp\+?)$/i.test(f),
  usb: f => /^(USB-A|USB-C|usba|usbc|usb-b|usb|HDMI|hdmi|DP|dp|Thunderbolt)$/i.test(f),
};

export function renderTrees(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const N = nodes(build), links = (build.links || []).filter(l => N.has(l.from) && N.has(l.to) && l.from !== l.to);
  const warn = new Map();
  for (const w of wiringWarnings(build)) if (w.id) { if (!warn.has(w.id)) warn.set(w.id, []); warn.get(w.id).push(w.s); }
  const offRack = n => n.kind === 'off';
  const loc = n => n.kind === 'item' ? 'Rack ' + rangeLabel(build, n.ref) : n.kind === 'content' ? 'Shelf ' + rangeLabel(build, n.unit)
    : (PLACE[n.ref.where] || 'Off rack') + (n.ref.where === 'away' && num(n.ref.dist) ? ' · ' + fmtM(num(n.ref.dist)) : '');
  // Which link (if any) uses each port of a device.
  const usedAt = id => { const m = new Map(); for (const l of links) { if (l.from === id && l.fp) m.set(l.fp, l); if (l.to === id && l.tp) m.set(l.tp, l); } return m; };
  const portIdx = (id, lab) => { const i = portsOf(N.get(id)).findIndex(p => p.label === lab); return i < 0 ? 1e3 : i; };
  const byPort = (id, ls) => [...ls].sort((a, b) => portIdx(id, a.fp) - portIdx(id, b.fp));

  // A row of port squares (filled = in use, in the cable's colour; hollow = free), front then rear.
  const strip = (id, fam, force = false) => {
    const n = N.get(id), ps = portsOf(n).filter(p => FAM[fam](portFamily(p.label)));
    if (ps.length < 2 && !force) return '';
    if (!ps.length) return '';
    const used = usedAt(id); let last = null, out = '';
    for (const p of ps) {
      if (last && p.face !== last) out += '<span class="sep"></span>';
      last = p.face;
      const l = used.get(p.label), ob = outletBackup(n, p.label), who = l ? N.get(l.from === id ? l.to : l.from).name : 'free';
      out += `<i class="${l ? 'u' : ''}${ob ? ' ' + ob : ''}"${l ? ` style="--pc:${edgeStyle(l).color}"` : ''} title="${esc(`${p.label}${ob ? (ob === 'battery' ? ' · battery' : ' · surge only') : ''}: ${who}`)}"></i>`;
    }
    const free = ps.filter(p => !used.has(p.label)).length;
    return `<span class="tr-ports">${out}</span><span>${ps.length - free}/${ps.length} used${free ? ` · <b>${free} free</b>` : ''}</span>`;
  };

  const card = (id, { stat = '', extra = '' } = {}) => {
    const n = N.get(id), ws = warn.get(id) || [];
    return `<button type="button" class="tr-card${offRack(n) ? ' off' : ''}${owner(n) === sel ? ' sel' : ''}" data-pick="${esc(owner(n))}" style="--t:${n.tint}">
      <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.icon}"/></svg>
      <span class="tr-nm"><b>${esc(n.name)}</b><small>${esc(n.type)}${n.sub ? ' • ' + esc(n.sub) : ''}</small></span>
      <span class="tr-w">${stat}</span>
      <span class="tr-x"><span class="tr-loc">${esc(loc(n))}</span>${extra}${ws.map(w => `<span class="tr-warn">${esc(w.replace(n.name + ': ', ''))}</span>`).join('')}</span></button>`;
  };
  // The connector label: the port it leaves from, how it carries power, and whether it enters or leaves the rack.
  const via = (l, what) => {
    const a = N.get(l.from), b = N.get(l.to), ob = l.kind === 'power' ? outletBackup(a, l.fp) : null;
    const cross = offRack(a) === offRack(b) ? '' : offRack(b) ? '<span class="zx" title="Leaves the rack">↗ out</span>' : '<span class="zx in" title="Comes into the rack">↘ in</span>';
    return `<span class="tr-via">${esc(l.fp || 'any port')}${what ? ` <em>${what}</em>` : ''}${ob ? ` <span class="${ob}">${ob === 'battery' ? 'battery' : 'surge only'}</span>` : ''}${l.planned ? ' <em>planned</em>' : ''}${cross}</span>`;
  };
  const tree = (roots, kidsOf, rowOf) => {
    const seen = new Set();
    const li = (id, l) => {
      const st = l ? edgeStyle(l) : null, ks = seen.has(id) ? [] : kidsOf(id);
      const again = seen.has(id); seen.add(id);
      const row = again ? `<span class="tr-again">${esc(N.get(id).name)} <em>(shown above)</em></span>` : rowOf(id);
      return `<li${l ? ` class="${l.planned ? 'tplan' : ''}${st.dash && !l.planned ? ' tdot' : ''}" style="--c:${st.color}"` : ''}><div class="tr-row">${l ? via(l, WHAT.get(l) || '') : ''}${row}</div>${ks.length ? `<ul>${ks.map(k => li(k.to, k)).join('')}</ul>` : ''}</li>`;
    };
    return `<ul class="tr">${roots.map(r => li(r, null)).join('')}</ul>`;
  };
  const panels = [];

  // ---- power ----
  if (filter !== 'data') {
    const T = powerTree(build);
    const kidsOf = id => byPort(id, (T.kids.get(id) || []).map(l => (WHAT.set(l, l.kind === 'eth' ? 'PoE' : l.kind === 'usb' ? 'USB power' : N.get(l.to).psu === 'brick' ? 'brick' : N.get(l.to).psu === 'charger' ? 'charger' : ''), l)));
    const rowOf = id => {
      const n = N.get(id), s = supplyOf(n), ks = T.kids.get(id) || [], bits = [];
      const mains = ks.filter(l => l.kind === 'power'), poe = ks.filter(l => l.kind === 'eth');
      const B = batteryOf(n);
      if (B && B.surge) { const on = k => mains.filter(l => outletBackup(n, l.fp) === k).length; bits.push(`battery ${on('battery')}/${B.battery} · surge only ${on('surge')}/${B.surge}`); }
      if (s.maxW) bits.push(`${W(mains.reduce((a, l) => a + T.draw.get(l.to), 0))} of ${s.maxW} W`);
      if (poe.length) bits.push(`PoE ${W(poe.reduce((a, l) => a + T.draw.get(l.to), 0))}${s.poeW ? ' of ' + s.poeW + ' W' : ''}`);
      const st = s.outlets ? strip(id, 'power', true) : '';
      return card(id, { stat: W(T.draw.get(id)), extra: st + bits.map(b => `<span>${b}</span>`).join('') });
    };
    const total = T.roots.reduce((a, r) => a + T.draw.get(r), 0);
    if (T.roots.length || T.loose.length) panels.push(`<section class="tp"><h3><i style="background:#e8833a"></i>Power<small>${total ? W(total) + ' from the wall' : ''}</small></h3>
      ${tree(T.roots, kidsOf, rowOf)}${T.loose.length ? `<h4>No power cable yet</h4><ul class="tr">${T.loose.map(n => `<li><div class="tr-row">${card(n.id, { stat: W(n.watts) })}</div></li>`).join('')}</ul>` : ''}</section>`);
  }

  // ---- network ----
  if (filter !== 'power') {
    const T = netTree(build);
    const kidsOf = id => byPort(id, (T.kids.get(id) || []).map(l => (WHAT.set(l, l.poe ? 'PoE' : ''), l)));
    const rowOf = id => card(id, { extra: strip(id, 'net', (T.kids.get(id) || []).length > 0) });
    if (T.roots.length) panels.push(`<section class="tp"><h3><i style="background:#2f7fe0"></i>Network<small>Ethernet, from the internet down</small></h3>${tree(T.roots, kidsOf, rowOf)}</section>`);

    // ---- USB and video ----
    const ul = links.filter(l => l.kind !== 'eth' && l.kind !== 'power');
    if (ul.length) {
      const kids = new Map(), to = new Set();
      for (const l of ul) { if (!kids.has(l.from)) kids.set(l.from, []); kids.get(l.from).push(l); to.add(l.to); }
      const roots = [...kids.keys()].filter(id => !to.has(id));
      for (const id of kids.keys()) if (!roots.includes(id) && ![...to].includes(id)) roots.push(id);
      const what = l => (l.kind === 'usb' ? (l.bus !== false ? 'USB · powers it' : 'USB data') : l.kind === 'video' ? 'video' : 'cable');
      const kidsOf = id => byPort(id, (kids.get(id) || []).map(l => (WHAT.set(l, what(l)), l)));
      const rowOf = id => card(id, { extra: kids.has(id) ? strip(id, 'usb') : '' });
      panels.push(`<section class="tp"><h3><i style="background:#9b6bd6"></i>USB &amp; video<small>from each computer</small></h3>${tree(roots, kidsOf, rowOf)}</section>`);
    }
  }

  el.innerHTML = panels.length ? `<div class="trees">${panels.join('')}</div>` : `<p class="wempty">${links.length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`;
  el.onclick = e => { const c = e.target.closest('[data-pick]'); if (c) onPick(c.dataset.pick); else if (e.target.closest('.trees') && !e.target.closest('.tp')) onPick(null); };
}
