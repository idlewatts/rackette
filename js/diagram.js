// Cable styles (colour, width, dash, pill) shared by the wiring tree, and the Key for both views.
import { nodes, carries, isPower, plugOf, linkColor, KINDS, outletBackup } from './wiring.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const C = { power: '#e8833a', poe: '#1fc8b0', eth: '#2f7fe0', usb: '#9b6bd6', video: '#8a9199', other: '#b5bac1' };

// How a cable is drawn: colour, width, dash and an optional pill.
export const BACKUP = { battery: ['Battery', '#2e9e5b'], surge: ['Surge only', '#c98a00'] };
export function edgeStyle(l, bk = null) {
  let color = C[l.kind] || C.other, width = 2, dash = '', pill = '', pillColor = '';
  if (l.kind === 'power' && BACKUP[bk]) [pill, pillColor] = BACKUP[bk];
  if (l.kind === 'eth' && l.poe) { color = C.poe; width = 3.2; pill = 'PoE'; }
  if (l.kind === 'usb' && l.bus !== false) pill = 'USB power';
  if (l.kind === 'video' || (l.kind === 'usb' && l.bus === false)) dash = '1.5 4.5';
  if (l.planned) dash = '7 5';
  return { color, width, dash, pill, pillColor: pillColor || color };
}

const inFilter = (l, f) => (f === 'power' ? carries(l) : f === 'data' ? l.kind !== 'power' : true);

const swatch = (color, width = 2, dash = '', op = 1) =>
  `<svg class="lgs" viewBox="0 0 30 10" aria-hidden="true"><line x1="3" y1="5" x2="27" y2="5" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''} opacity="${op}"/></svg>`;
export function renderLegend(el, build, { mode = '3d', filter = 'all' } = {}) {
  const N = nodes(build), links = (build.links || []).filter(l => N.has(l.from) && N.has(l.to));
  const rows = [], seen = new Set(), row = (k, html, label) => { if (!seen.has(k)) { seen.add(k); rows.push(`<li>${html}<span>${label}</span></li>`); } };
  if (mode === 'wiring') {
    const shown = links.filter(l => inFilter(l, filter));
    const order = ['power', 'poe', 'eth', 'usbp', 'usbd', 'video', 'other'];
    const keyOf = l => (l.kind === 'eth' ? (l.poe ? 'poe' : 'eth') : l.kind === 'usb' ? (l.bus !== false ? 'usbp' : 'usbd') : l.kind);
    const have = new Set(shown.map(keyOf));
    const pill = (t, c) => `<b class="lgp" style="background:${c}">${t}</b>`;
    if (filter === 'all') row('sides', '<i class="lgsides"><b></b><b></b></i>', 'Left: power · Right: data (dot → arrow)');
    for (const k of order) if (have.has(k)) {
      const st = edgeStyle({ kind: k === 'poe' || k === 'eth' ? 'eth' : k.startsWith('usb') ? 'usb' : k, poe: k === 'poe', bus: k !== 'usbd' });
      const label = { power: 'Power', poe: 'Ethernet', eth: 'Ethernet', usbp: 'USB', usbd: 'USB, data only', video: 'HDMI / DP', other: 'Other' }[k];
      row(k, swatch(st.color, st.width, st.dash), label + (st.pill ? ' ' + pill(st.pill, st.color) : ''));
    }
    for (const k of ['battery', 'surge']) if (shown.some(l => l.kind === 'power' && outletBackup(N.get(l.from), l.fp) === k))
      row('ups-' + k, swatch(C.power), (k === 'battery' ? 'UPS battery outlet' : 'UPS surge-only outlet') + ' ' + pill(...BACKUP[k]));
    if (shown.some(l => l.planned)) row('planned', swatch('currentColor', 2, '7 5'), 'Planned cable (not bought yet)');
    if (build.items.some(i => ['network', 'patch', 'power', 'ups'].includes(i.type)) || (build.off || []).some(o => ['router', 'modem', 'ups', 'outlet', 'hub'].includes(o.kind)))
      row('ports', '<i class="lgport"><b class="u"></b><b></b><b></b></i>', 'Ports: filled = in use (cable colour), hollow = free');
  } else {
    if (filter === 'off') { el.hidden = true; return; }
    const shown = links.filter(l => (filter === 'power' ? isPower(l) : filter === 'data' ? l.kind !== 'power' : true));
    for (const k of Object.keys(KINDS)) for (const l of shown) if (l.kind === k) {
      const c = linkColor(l), custom = l.color && l.color !== KINDS[k].color;
      row(k + c, swatch(c, 4), KINDS[k].label + (k === 'eth' && l.poe && !custom ? ' (incl. PoE)' : '') + (custom ? ' · custom colour' : ''));
    }
    if (shown.some(l => l.planned)) row('planned', swatch('currentColor', 4, '', 0.42), 'Planned cable (faded)');
    const plugs = new Set(shown.map(l => plugOf(l, N)).filter(Boolean));
    if (plugs.has('brick')) row('brick', '<i class="lgb" style="background:#3a3d43"></i>', 'Power brick');
    if (plugs.has('charger')) row('charger', '<i class="lgb" style="background:#e4e4e0"></i>', 'USB charger');
  }
  if (build.items.some(i => i.planned || i.contents.some(c => c.planned)) || (build.off || []).some(o => o.planned))
    row('pdev', '<i class="lgb lgplan"></i>', mode === 'wiring' ? 'Planned device (faded, dashed)' : 'Planned device (see-through)');
  el.hidden = !rows.length;
  el.querySelector('ul').innerHTML = rows.join('');
}
