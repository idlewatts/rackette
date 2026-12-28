// Cables between devices (power, network, USB, video) and the devices that sit off the rack.
// A link runs from its source to the device it feeds: wall → UPS → device, router → switch → device, host → USB device.
import { productOf, jacks, seat } from './products.js';
import { U, GAP, PANEL_W, INNER_W, TYPES, parsePorts, contentsLayout, canHold, holdFrom, num, clamp, uid, isRear, cablePlan } from './model.js';

export const POST = 20, OUTER = INNER_W / 2 + POST, FLOOR = -12;

export const KINDS = {
  power: { label: 'Power', short: 'Power', color: '#e8833a' },
  eth: { label: 'Ethernet', short: 'Eth', color: '#2f7fe0' },
  usb: { label: 'USB', short: 'USB', color: '#9b6bd6' },
  video: { label: 'HDMI / DP', short: 'Video', color: '#8a9199' },
  other: { label: 'Other', short: 'Other', color: '#b5bac1' },
};
export const ADAPTERS = [['', 'No brick'], ['brick', 'Power brick'], ['charger', 'USB charger']];
// The plug a power cable ends in: the powered device's own setting.
export const plugOf = (l, N) => (l.kind === 'power' ? N.get(l.to)?.psu || '' : '');

const I = {
  outlet: 'M7 3h10v18H7zM10 8v3M14 8v3M12 15h.01',
  ups: TYPES.ups.icon,
  modem: 'M4 14h16v6H4zM8 17h.01M12 17h.01M9 10.5a4 4 0 0 1 6 0M6.5 7.5a8 8 0 0 1 11 0',
  router: 'M3 13h18v6H3zM7 16h.01M11 16h.01M7 13l-2-6M17 13l2-6',
  hub: 'M4 9h16v7H4zM7.5 12.5h2M11 12.5h2M14.5 12.5h2',
  radio: 'M9 9h6v12H9zM12 9V3M12 13h.01',
  bridge: 'M4 9h16v8H4zM12 13h.01M8.5 6a5 5 0 0 1 7 0',
  camera: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  drive: TYPES.storage.icon,
  pc: 'M7 3h10v18H7zM10 7h4M10 10h4M12 16h.01',
  laptop: 'M5 6h14v9H5zM3 18h18',
  console: 'M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.5 14h-5l-1.1.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4zM8 10v4M6 12h4M15.5 11h.01M17.5 13h.01',
  tv: 'M3 5h18v12H3zM8 21h8M12 17v4',
  streamer: 'M4 9h16v6H4zM10.5 10.5l3 1.5-3 1.5z',
  nas: 'M6 3h12v18H6zM10 7v6M14 7v6M9.5 17h.01',
  printer: 'M7 9V4h10v5M5 9h14v7H5zM7 14h10v6H7z',
  speaker: 'M7 3h10v18H7zM12 11a3 3 0 1 0 0 6 3 3 0 1 0 0-6zM12 7h.01',
  device: TYPES.custom.icon,
};
// Default size (mm), where it sits and what it supplies.
export const OFF = {
  outlet: { label: 'Wall outlet', w: 70, h: 115, d: 10, tint: '#9fb3c8', where: 'left', outlets: 2 },
  ups: { label: 'UPS', w: 100, h: 240, d: 320, tint: '#e58f5a', where: 'left', outlets: 8, maxW: 600 },
  modem: { label: 'Modem / ONT', w: 130, h: 170, d: 45, tint: '#6aa8ff', where: 'away', dist: 2 },
  router: { label: 'Router / AP', w: 200, h: 38, d: 130, tint: '#3fcf9a', where: 'top' },
  hub: { label: 'USB hub / charger', w: 90, h: 25, d: 60, tint: '#f2d045', where: 'right', outlets: 4, maxW: 60 },
  radio: { label: 'USB radio / dongle', w: 30, h: 85, d: 14, tint: '#c29bff', where: 'right', dist: 1 },
  bridge: { label: 'Bridge / hub', w: 90, h: 26, d: 90, tint: '#8fd0d8', where: 'top' },
  camera: { label: 'Camera', w: 95, h: 95, d: 110, tint: '#ff7a8a', where: 'away', dist: 15 },
  drive: { label: 'External drive', w: 80, h: 15, d: 115, tint: '#ffad5c', where: 'right' },
  pc: { label: 'Desktop PC', w: 200, h: 420, d: 450, tint: '#7aa2f7', where: 'away', dist: 3, ports: 'ac, rj45, 4x usba, usbc, hdmi, dp', watts: 150 },
  laptop: { label: 'Laptop', w: 320, h: 20, d: 220, tint: '#a3b8cc', where: 'away', dist: 2, ports: 'usbc, 2x usba, hdmi', watts: 45, psu: 'charger' },
  console: { label: 'Game console', w: 105, h: 400, d: 270, tint: '#5ad1e6', where: 'away', dist: 5, ports: 'ac, rj45, hdmi, 2x usba, usbc', watts: 200 },
  tv: { label: 'TV / monitor', w: 1230, h: 710, d: 80, tint: '#9d8cff', where: 'away', dist: 5, ports: 'ac, rj45, 3x hdmi, usba', watts: 100 },
  streamer: { label: 'Streaming box', w: 100, h: 30, d: 100, tint: '#d68cff', where: 'away', dist: 5, ports: 'dc, rj45, hdmi', watts: 6, psu: 'brick' },
  nas: { label: 'NAS', w: 150, h: 170, d: 230, tint: '#ffad5c', where: 'right', ports: 'dc, 2x rj45, 2x usba', watts: 25, psu: 'brick' },
  printer: { label: 'Printer / 3D printer', w: 400, h: 250, d: 360, tint: '#c7a17a', where: 'away', dist: 3, ports: 'ac, rj45, usbb', watts: 30 },
  speaker: { label: 'Smart speaker / display', w: 100, h: 150, d: 100, tint: '#ff9fb2', where: 'away', dist: 5, ports: 'dc', watts: 5, psu: 'brick' },
  device: { label: 'Other device', w: 100, h: 40, d: 100, tint: '#b5bac1', where: 'right' },
};
// How the + Add menu and the type picker group them.
export const OFF_GROUPS = [
  ['Power', ['outlet', 'ups', 'hub']],
  ['Network', ['modem', 'router', 'bridge', 'radio', 'camera']],
  ['Computers & media', ['pc', 'laptop', 'nas', 'drive', 'console', 'tv', 'streamer', 'speaker', 'printer']],
  ['Anything else', ['device']],
];
for (const k in OFF) OFF[k].icon = I[k];
export const WHERE = [['left', 'Left'], ['right', 'Right'], ['top', 'On top'], ['behind', 'Behind'], ['away', 'Away']];

export function newOff(kind = 'device') {
  const K = OFF[kind] || OFF.device;
  return { id: uid(), kind, name: '', sub: '', where: K.where, dist: K.dist ?? 0.3, w: K.w, h: K.h, d: K.d, color: 'black',
    ports: K.ports || '', outlets: K.outlets || '', maxW: K.maxW || '', battery: '', watts: K.watts ?? '', psu: K.psu || '', price: '', link: '', notes: '' };
}
// Fill in anything an older or imported build is missing.
export function normalizeWiring(b) {
  b.off = (b.off || []).filter(o => o && OFF[o.kind]).map(o => { const x = { ...newOff(o.kind), ...o, id: o.id || uid() }; delete x.planned; return x; });
  b.links = (b.links || []).filter(l => l && KINDS[l.kind]).map(l => { const x = { ...newLink(l.kind), ...l, id: l.id || uid() }; delete x.planned; return x; });
  // The brick used to be set per cable; it now belongs to the device it powers.
  const N = nodes(b);
  for (const l of b.links) {
    if (l.adapter && l.kind === 'power') { const n = N.get(l.to); if (n && !n.ref.psu) n.ref.psu = l.adapter; }
    delete l.adapter;
  }
  return b;
}
// Drop cables whose device is gone.
export function pruneLinks(b) {
  const N = nodes(b);
  b.links = (b.links || []).filter(l => (!l.from || N.has(l.from)) && (!l.to || N.has(l.to)));
}
export function newLink(kind = 'eth', from = '', to = '') {
  return { id: uid(), kind, from, fp: '', to, tp: '', poe: false, bus: true, len: '', color: '', note: '' };
}
export const linkColor = l => l.color || KINDS[l.kind]?.color || KINDS.other.color;
// Does this cable also power the device at its far end?
export const carries = l => l.kind === 'power' || (l.kind === 'eth' && !!l.poe) || (l.kind === 'usb' && l.bus !== false);
export const isPower = l => l.kind === 'power' || (l.kind === 'eth' && !!l.poe);

// ---- devices ----
// Every device a cable can reach: rack units, the items behind their panels, and off-rack devices.
export function nodes(b) {
  const m = new Map();
  for (const it of b.items) {
    const T = TYPES[it.type];
    m.set(it.id, { id: it.id, kind: 'item', ref: it, unit: it, name: it.name || T.label, type: T.label, sub: it.sub || '', psu: it.psu || '', watts: num(it.watts), tint: T.tint, icon: T.icon });
    if (canHold(it.type)) for (const c of it.contents) m.set(c.id, { id: c.id, kind: 'content', ref: c, unit: it, name: c.name || 'Item', type: `in ${it.name || T.label}`, sub: c.sub || '', psu: c.psu || '', watts: num(c.watts), tint: T.tint, icon: TYPES.compute.icon });
  }
  for (const o of b.off || []) { const K = OFF[o.kind] || OFF.device; m.set(o.id, { id: o.id, kind: 'off', ref: o, name: o.name || K.label, type: K.label, sub: o.sub || '', psu: o.psu || '', watts: num(o.watts), tint: K.tint, icon: K.icon }); }
  return m;
}
// The unit or off-rack device to select for a node.
export const owner = n => (n.kind === 'content' ? n.unit.id : n.id);

// Named ports: "Port 3", "Outlet 2", "Rear USB-C 1"… face says where the cable plugs in; idx is the drawn jack.
function named(list, prefix, face) {
  const total = new Map(), seen = new Map(), out = [];
  for (const p of list) total.set(p.n, (total.get(p.n) || 0) + 1);
  for (const p of list) {
    const k = (seen.get(p.n) || 0) + 1; seen.set(p.n, k);
    out.push({ label: `${prefix}${p.n}${total.get(p.n) > 1 ? ' ' + k : ''}`, face, pi: out.length });
  }
  return out;
}
export function portsOf(n) {
  const out = [];
  if (n.kind === 'item') {
    const it = n.ref, o = it.opts;
    if (it.type === 'network') {
      for (let i = 0; i < clamp(num(o.ports), 0, 48); i++) out.push({ label: `Port ${i + 1}`, face: 'front', idx: i });
      for (let i = 0; i < clamp(num(o.sfp), 0, 8); i++) out.push({ label: `SFP ${i + 1}`, face: 'front' });
    }
    if (it.type === 'patch') for (let i = 0; i < clamp(num(o.ports), 0, 48); i++) out.push({ label: `Port ${i + 1}`, face: 'front', idx: i });
    if (it.type === 'power') for (let i = 0; i < clamp(num(o.outlets), 0, 12); i++) out.push({ label: `${o.style === 'usb' ? 'USB-C' : 'Outlet'} ${i + 1}`, face: o.face === 'rear' ? 'rear' : 'front', slot: i, of: num(o.outlets) });
    if (it.type === 'ups') for (let i = 0; i < clamp(num(o.outlets), 0, 12); i++) out.push({ label: `Outlet ${i + 1}`, face: 'rear' });
    out.push(...named(parsePorts(it.io.front), 'Front ', 'front'), ...named(parsePorts(it.io.back), 'Rear ', 'rear'));
  } else if (n.kind === 'content') {
    out.push(...named(parsePorts(n.ref.io), '', 'rear'));
  } else {
    const o = n.ref;
    for (let i = 0; i < clamp(num(o.outlets), 0, 16); i++) out.push({ label: `Outlet ${i + 1}`, face: 'rack' });
    out.push(...named(parsePorts(o.ports), '', 'rack'));
  }
  return out;
}

// "Rear USB-A 2" -> "USB-A", "Outlet 3" -> "Outlet": the kind of jack, for counting.
export const portFamily = p => String(p || '').replace(/^(Front|Rear)\s+/, '').replace(/\s+\d+$/, '');
// Jacks a cable of this kind could use at this end, beyond the ones listed in I/O. Picking one is allowed;
// the warnings then say the device is over capacity.
export function extraPorts(n, kind, end) {
  const ps = portsOf(n), fams = { eth: ['RJ45'], usb: ['USB-A', 'USB-C'], video: ['HDMI'], other: [] }[kind];
  let list = fams || [];
  if (kind === 'eth' && n.kind === 'item' && (n.ref.type === 'network' || n.ref.type === 'patch')) list = ['Port'];
  if (kind === 'power') list = end === 'from' ? ['Outlet'] : ['DC', 'AC in', 'USB-C'];
  return list.map(f => {
    const have = ps.filter(p => portFamily(p.label) === f).length;
    return `${f} ${have + 1}`.replace(/ 1$/, have ? ' 1' : '');
  });
}

// ---- power ----
// feed: device id -> the link that powers it (mains first, then PoE, then USB bus power).
export function feeds(b) {
  const f = new Map(), rank = l => (l.kind === 'power' ? 0 : l.kind === 'eth' ? 1 : 2);
  for (const l of b.links || []) if (l.from && l.to && carries(l)) { const cur = f.get(l.to); if (!cur || rank(l) < rank(cur)) f.set(l.to, l); }
  return f;
}
export function supplyOf(n) {
  if (n.kind === 'off') return { outlets: num(n.ref.outlets), maxW: num(n.ref.maxW), ...(batteryOf(n) ? { battery: batteryOf(n).battery } : {}) };
  if (n.kind === 'item' && (n.ref.type === 'power' || n.ref.type === 'ups')) return { outlets: num(n.ref.opts.outlets), maxW: num(n.ref.opts.maxW), ...(batteryOf(n) ? { battery: batteryOf(n).battery } : {}) };
  if (n.kind === 'item' && n.ref.type === 'network' && n.ref.opts.poe) return { poeW: num(n.ref.opts.poeW), poePorts: num(n.ref.opts.poePorts) };
  return {};
}
// UPS outlets that run on battery (and surge); the rest are surge only. `battery` is a list of outlet numbers,
// or (older builds) a count meaning outlets 1–N; blank means every outlet is on battery.
export function batteryOf(n) {
  const ups = n && ((n.kind === 'off' && n.ref.kind === 'ups') || (n.kind === 'item' && n.ref.type === 'ups'));
  if (!ups) return null;
  const outlets = num(n.kind === 'off' ? n.ref.outlets : n.ref.opts.outlets), raw = n.kind === 'off' ? n.ref.battery : n.ref.opts.battery;
  const all = Array.from({ length: outlets }, (_, i) => i + 1);
  const set = new Set(Array.isArray(raw) ? raw.filter(i => i >= 1 && i <= outlets) : raw === '' || raw == null ? all : all.slice(0, clamp(num(raw), 0, outlets)));
  return { outlets, set, battery: set.size, surge: outlets - set.size };
}
// 'battery' or 'surge' for a port on a UPS ("Outlet 7"), else null.
export function outletBackup(n, port) {
  const B = batteryOf(n), m = /^(?:Rear )?Outlet (\d+)$/.exec(port || '');
  if (!B || !m) return null;
  return B.set.has(+m[1]) ? 'battery' : 'surge';
}
// For every device: 'battery' (stays on in an outage), 'surge' (a surge-only UPS outlet upstream: off in an outage),
// 'unknown' (on a UPS, outlet not picked) or null (no UPS upstream).
export function backupMap(b) {
  const N = nodes(b), F = feeds(b), out = new Map();
  const walk = (id, seen = new Set()) => {
    if (out.has(id)) return out.get(id);
    if (seen.has(id)) return null; seen.add(id);
    const l = F.get(id); let r = null;
    if (l) {
      const src = N.get(l.from);
      if (batteryOf(src)) { const B = batteryOf(src); r = outletBackup(src, l.fp) || (B.surge ? 'unknown' : 'battery'); }
      else r = walk(l.from, seen);
    }
    out.set(id, r); return r;
  };
  for (const id of N.keys()) walk(id);
  return out;
}

// Power tree: who feeds whom, and the draw at every branch (own watts + everything it powers).
export function powerTree(b) {
  const N = nodes(b), F = feeds(b), kids = new Map(), draw = new Map();
  for (const [id, l] of F) { if (!N.has(l.from) || !N.has(id)) continue; if (!kids.has(l.from)) kids.set(l.from, []); kids.get(l.from).push(l); }
  const total = (id, seen = new Set()) => {
    if (draw.has(id)) return draw.get(id);
    if (seen.has(id)) return 0; seen.add(id);
    let w = N.get(id)?.watts || 0;
    for (const l of kids.get(id) || []) w += total(l.to, seen);
    draw.set(id, w); return w;
  };
  for (const id of N.keys()) total(id);
  const roots = [...N.keys()].filter(id => !F.has(id) && kids.has(id));
  const loose = [...N.values()].filter(n => n.watts > 0 && !F.has(n.id) && !kids.has(n.id));
  return { N, F, kids, draw, roots, loose };
}

// Network tree: Ethernet links from upstream (ONT, router) down to devices.
export function netTree(b) {
  const N = nodes(b), eth = (b.links || []).filter(l => l.kind === 'eth' && N.has(l.from) && N.has(l.to));
  const kids = new Map(), up = new Set();
  for (const l of eth) { if (!kids.has(l.from)) kids.set(l.from, []); kids.get(l.from).push(l); up.add(l.to); }
  const roots = [...kids.keys()].filter(id => !up.has(id));
  return { N, kids, roots };
}

// Problems worth a warning, per device id ('' = rack-wide).
export function wiringWarnings(b) {
  const T = powerTree(b), out = [], add = (id, s) => out.push({ id, s });
  for (const [id, ls] of T.kids) {
    const n = T.N.get(id), s = supplyOf(n), mains = ls.filter(l => l.kind === 'power'), poe = ls.filter(l => l.kind === 'eth');
    if (s.outlets && mains.length > s.outlets) add(id, `${n.name}: ${mains.length} plugs, ${s.outlets} outlets`);
    const w = mains.reduce((a, l) => a + T.draw.get(l.to), 0);
    if (s.maxW && w > s.maxW) add(id, `${n.name}: ${Math.round(w)} W on a ${s.maxW} W supply`);
    if (poe.length) {
      const pw = poe.reduce((a, l) => a + T.draw.get(l.to), 0);
      if (s.poeW && pw > s.poeW) add(id, `${n.name}: ${Math.round(pw)} W of PoE, budget ${s.poeW} W`);
      if (s.poePorts && poe.length > s.poePorts) add(id, `${n.name}: ${poe.length} PoE devices, ${s.poePorts} PoE ports`);
      for (const l of poe) if (T.draw.get(l.to) > 30) add(l.to, `${T.N.get(l.to).name} needs ${Math.round(T.draw.get(l.to))} W; PoE+ gives 30 W a port`);
    }
    for (const l of ls) if (l.kind === 'usb' && T.draw.get(l.to) > 4.5) add(l.to, `${T.N.get(l.to).name} draws ${T.draw.get(l.to)} W; a USB 3 port gives 4.5 W`);
  }
  for (const n of T.loose) add(n.id, `${n.name} has no power cable yet`);
  const used = new Map();
  for (const l of b.links || []) for (const [id, p] of [[l.from, l.fp], [l.to, l.tp]]) {
    if (!id || !p) continue;
    const k = id + '|' + p;
    if (used.has(k)) add(id, `${T.N.get(id)?.name}: ${p} has two cables`); else used.set(k, 1);
  }
  for (const l of b.links || []) if (!l.from || !l.to) add(l.from || l.to, `A ${KINDS[l.kind].label} cable has a loose end`);
  // Over capacity: more cables on a kind of jack than the device has.
  const N = T.N;
  for (const [id, n] of N) {
    const cab = new Map(), ps = portsOf(n), listed = new Set(ps.map(p => p.label));
    for (const l of b.links || []) for (const [d, p] of [[l.from, l.fp], [l.to, l.tp]]) if (d === id && p) { const f = portFamily(p); if (!cab.has(f)) cab.set(f, []); cab.get(f).push(p); }
    if (!cab.size) continue;
    const have = new Map(); for (const p of ps) { const f = portFamily(p.label); have.set(f, (have.get(f) || 0) + 1); }
    for (const [f, used] of cab) {
      const h = have.get(f) || 0, c = used.length, extra = used.filter(p => !listed.has(p));
      if (c > h) add(id, h ? `${n.name}: ${c} cables on ${h} ${f} port${h > 1 ? 's' : ''}` : `${n.name}: uses ${c > 1 ? c + ' ' : 'a '}${f}${c > 1 ? ' ports' : ' port'} it doesn't list`);
      else if (extra.length) add(id, `${n.name}: ${extra.join(', ')} ${extra.length > 1 ? "aren't ports it lists" : "isn't a port it lists"}`);
    }
  }
  return out;
}

// ---- geometry: where each device is and how a cable runs ----
// Off-rack layout: left/right stand beside the rack from the front back, top sits on the rack,
// behind and away line up behind it (away ones further back, with their real distance in the label).
// Where each off-rack device sits, as rows that never overlap: left and right rows run outward from the
// rack with their fronts flush to the rack front, "on top" packs shelf rows on the lid, and "behind" and
// "away" are centred rows behind the rack (away further back). Rows are ordered by distance, then as added.
// The map also carries sideBack: { left, right }, the z just behind each side row, for routing.
export function offLayout(b) {
  const H = b.units * U, D = clamp(num(b.depth, 250), 80, 1200), out = new Map();
  const zone = { left: [], right: [], top: [], behind: [], away: [] };
  for (const o of b.off || []) {
    let w = clamp(num(o.w, 80), 5, 1500), h = clamp(num(o.h, 40), 2, 1500), d = clamp(num(o.d, 80), 2, 1500);
    // Away devices (another room) are drawn as stand-ins, scaled down so a TV or desktop doesn't hide the rack;
    // their sizes and cable lengths stay real.
    if (o.where === 'away') { const k = Math.min(1, 240 / Math.max(w, h, d)); w *= k; h *= k; d *= k; }
    (zone[o.where] || zone.right).push({ o, w, h, d, dist: num(o.dist, 0.3) });
  }
  const put = (e, x, y, z, a, n, nth) => out.set(e.o.id, { x, y, z, w: e.w, h: e.h, d: e.d, a, n, where: e.o.where in zone ? e.o.where : 'right', nth });
  const byDist = list => list.map((e, i) => [e, i]).sort((p, q) => p[0].dist - q[0].dist || p[1] - q[1]).map(p => p[0]);
  // Side rows: outward along x, fronts at z = 0, cables leave from the back.
  const sideBack = { left: -D - 16, right: -D - 16 };
  for (const side of ['left', 'right']) {
    const s = side === 'right' ? 1 : -1; let cur = OUTER + 40, back = 0;
    byDist(zone[side]).forEach((e, i) => {
      const x = s * (cur + e.w / 2), y = FLOOR + e.h / 2, z = -e.d / 2;
      put(e, x, y, z, [x, y, z - e.d / 2], [0, 0, -1], i);
      cur += e.w + 30; back = Math.max(back, e.d);
    });
    sideBack[side] = Math.min(-D - 16, -back - 24);
  }
  // On top: shelf rows inside the rack width, front to back, each row centred.
  const W = OUTER * 2, rows = [];
  for (const e of zone.top) {
    const r = rows.at(-1);
    if (r && r.w + 12 + e.w <= W) { r.items.push(e); r.w += 12 + e.w; r.d = Math.max(r.d, e.d); }
    else rows.push({ items: [e], w: e.w, d: e.d });
  }
  let zt = -6, nt = 0;
  for (const r of rows) {
    let x = -r.w / 2;
    for (const e of r.items) {
      const cx = x + e.w / 2, y = H + 6 + e.h / 2, z = zt - e.d / 2;
      put(e, cx, y, z, [cx, y, z - e.d / 2], [0, 0, -1], nt++); x += e.w + 12;
    }
    zt -= r.d + 16;
  }
  // Behind, then away: centred rows, fronts facing the rack.
  let zf = Math.min(-D, sideBack.left + 16, sideBack.right + 16) - 90;
  for (const key of ['behind', 'away']) {
    const list = byDist(zone[key]), gap = key === 'away' ? 80 : 40;
    if (key === 'away') zf -= 200;
    const total = list.reduce((t, e) => t + e.w, 0) + gap * Math.max(0, list.length - 1);
    let x = -total / 2, deep = 0;
    list.forEach((e, i) => {
      const cx = x + e.w / 2, y = FLOOR + e.h / 2, z = zf - e.d / 2;
      put(e, cx, y, z, [cx, y, zf], [0, 0, 1], i); x += e.w + gap; deep = Math.max(deep, e.d);
    });
    if (list.length) zf -= deep + 60;
  }
  out.sideBack = sideBack;
  return out;
}

// Bricks and chargers on PDU outlets sit in a tray in the PDU's unit, behind its body: columns across,
// rows going back, then stacked. Returns linkId -> { x, y, z, w, h, d, psu, zIn } (zIn: where the AC lead enters).
export const BRICK = { brick: [34, 24, 62], charger: [30, 28, 30] };
// The unit a PDU's bricks sit in, when it isn't the PDU itself.
export const trayHost = (b, pdu) => { const t = pdu.opts?.tray; const h = t && b.items.find(i => i.id === t && i !== pdu && canHold(i.type)); return h || null; };

export function trayLayout(b) {
  const N = nodes(b), D = clamp(num(b.depth, 250), 80, 1200), out = new Map(), per = new Map();
  for (const l of b.links || []) {
    const src = N.get(l.from), psu = plugOf(l, N);
    if (!psu || src?.kind !== 'item' || src.ref.type !== 'power' || !N.has(l.to)) continue;
    if (!per.has(src.id)) per.set(src.id, []);
    per.get(src.id).push([l, psu]);
  }
  for (const [id, list] of per) {
    const pdu = N.get(id).ref, host = trayHost(b, pdu), it = host || pdu, y0 = (it.u - 1) * U + GAP / 2;
    // In the PDU's own unit the bricks sit behind its body; in another unit (a fan panel, a shelf) behind what it holds.
    const zIn = host ? -(Math.min(Math.max(holdFrom(host), ...contentsLayout(host).boxes.map(x => x.z + x.d / 2 + 4)), D - 90) + 2)
      : -(Math.min(clamp(num(it.depth, 70), 2, 1200), D - 90) + 8);
    const cols = Math.max(1, Math.floor((INNER_W - 24) / 40)), rows = Math.max(1, Math.floor((D + zIn - 8) / 70));
    list.forEach(([l, psu], i) => {
      const [w, h, d] = BRICK[psu] || BRICK.brick, c = i % cols, r = Math.floor(i / cols) % rows, lay = Math.floor(i / (cols * rows));
      const t = { x: -INNER_W / 2 + 12 + 20 + c * 40, y: y0 + 1 + h / 2 + lay * (h + 2), z: zIn - 6 - r * 70 - d / 2, w, h, d, psu, zIn, host: host ? host.id : null, py: (pdu.u - 1) * U + GAP / 2 + U / 2 };
      // A unit on the rear rails is the same unit turned round: mirror front-to-back (and left-right).
      if (isRear(it)) Object.assign(t, { raw: { x: t.x, z: t.z, zIn }, rear: true, x: -t.x, z: -D - t.z, zIn: -D - zIn });
      out.set(l.id, t);
    });
  }
  return out;
}

const add3 = (p, n, s) => [p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s];
const spread = (i, n, w) => (n <= 1 ? 0 : -w / 2 + (w * i) / (n - 1));

// Route every link. frontPort(itemId, idx) may give the drawn jack position [x, y, z] of a front port.
// Returns [{ link, pts: [[x,y,z]...], away: [i, i+1] | null, mm }] with mm the estimated real length.
export function routes(b, frontPort = () => null) {
  const N = nodes(b), H = b.units * U, D = clamp(num(b.depth, 250), 80, 1200), zL = -D - 16;
  const OL = offLayout(b), TR = trayLayout(b), out = [];
  const faceCount = new Map(), faceIdx = new Map();
  const ends = [];
  for (const l of b.links || []) {
    if (!N.has(l.from) || !N.has(l.to)) continue;
    const pair = [[l.from, l.fp], [l.to, l.tp]].map(([id, p]) => {
      const n = N.get(id), port = p ? portsOf(n).find(x => x.label === p) : null;
      const face = n.kind === 'off' ? 'rack' : port?.face || 'rear';
      const key = id + face; faceCount.set(key, (faceCount.get(key) || 0) + 1);
      return { n, port, face, key };
    });
    ends.push([l, pair]);
  }
  const contentBoxes = new Map();
  const boxOf = c => {
    const it = c.unit;
    if (!contentBoxes.has(it.id)) contentBoxes.set(it.id, contentsLayout(it).boxes);
    return contentBoxes.get(it.id).find(x => x.c.id === c.id);
  };
  // A switch's front port patched from a keystone panel: the run lands on the back of that keystone instead,
  // and the short patch cable on the front (drawn with the panel) does the rest. Key: switch id | port index.
  const patched = new Map();
  for (const r of cablePlan(b)) for (const [ks, k] of r.pairs) patched.set(r.to + '|' + k, { panel: r.from, idx: ks });
  // Point where a device's cable leaves it, the way out, and the outward direction. A rear-mounted unit is
  // worked out as if it were on the front, then mirrored to the back; raw keeps the unmirrored anchor.
  const mir = p => [-p[0], p[1], -D - p[2]];
  function anchor(e) {
    const a = anchorAt(e), it = e.n.kind !== 'off' && e.n.unit;
    return isRear(it) ? { p: mir(a.p), nrm: [-a.nrm[0], a.nrm[1], -a.nrm[2]], raw: a } : a;
  }
  function anchorAt(e) {
    const k = faceIdx.get(e.key) || 0; faceIdx.set(e.key, k + 1);
    const cnt = faceCount.get(e.key), n = e.n;
    if (n.kind === 'off') { const L = OL.get(n.id); return { p: L.a, nrm: L.n, off: L }; }
    const it = n.unit, y0 = (it.u - 1) * U + GAP / 2, hh = it.h * U - GAP;
    if (n.kind === 'content') {
      const bx = boxOf(n);
      if (!bx) return { p: [0, y0 + hh / 2, -num(it.depth, 100)], nrm: [0, 0, -1] };
      return { p: [bx.x + spread(k, cnt, bx.w * 0.6), y0 + 1.5 + bx.h * 0.5, -(bx.z + bx.d / 2)], nrm: [0, 0, -1] };
    }
    const pk = e.face === 'front' && e.port?.idx != null && patched.get(it.id + '|' + e.port.idx);
    const pan = pk && b.items.find(i => i.id === pk.panel);
    if (pan) {
      const py = (pan.u - 1) * U + GAP / 2 + (pan.h * U - GAP) / 2, fp = frontPort(pan.id, pk.idx);
      const x = fp ? fp[0] : spread(pk.idx, num(pan.opts.ports, 12), INNER_W - 60);
      return { p: [x, fp ? fp[1] : py, pan.type === 'patch' ? -clamp(num(pan.depth, 35), 2, 1200) : -30], nrm: [0, 0, -1] }; // a plate keystone is ~30 mm deep
    }
    if (e.face === 'front') {
      const fp = e.port?.idx != null ? frontPort(it.id, e.port.idx) : null;
      if (fp) return { p: fp, nrm: [0, 0, 1] };
      const x = e.port?.slot != null ? spread(e.port.slot, e.port.of, INNER_W - 60) : spread(k, cnt, INNER_W - 60);
      return { p: [x, y0 + hh / 2, 2.5], nrm: [0, 0, 1] };
    }
    const prod = productOf(it), jk = prod && e.port?.pi != null && jacks(prod, e.face === 'front' ? 'front' : 'rear')[e.port.pi];
    if (jk) { // a real product: the jack where it really is
      const at = seat(prod, it, U, GAP, PANEL_W), y = y0 + hh - at.y - jk.y;
      const cx = at.x + prod.w / 2 - PANEL_W / 2; // product centre (off centre beside plate keystones)
      return e.face === 'front' ? { p: [cx - prod.w / 2 + jk.x, y, 2.5], nrm: [0, 0, 1] } : { p: [cx + prod.w / 2 - jk.x, y, -prod.d], nrm: [0, 0, -1] };
    }
    // Rear outlets read left to right from behind, so outlet 1 is at +x.
    const rx = e.port?.slot != null ? -spread(e.port.slot, e.port.of, INNER_W - 60) : spread(k, cnt, INNER_W - 40);
    return { p: [rx, y0 + hh / 2, -clamp(num(it.depth, 100), 2, 1200)], nrm: [0, 0, -1] };
  }
  for (const [l, pair] of ends) {
    const A = anchor(pair[0]), B = anchor(pair[1]);
    const side = l.kind === 'power' ? 'L' : l.kind === 'eth' ? 'R' : 'C';
    const lx = LANE; // placeholder: the real lane x is packed below, once every run's span is known
    let pts, away = null, direct = false;
    const chain = (E, sx) => {
      const p = E.p, n = E.nrm, p1 = add3(p, n, 12);
      if (E.off) {
        const L = E.off;
        if (L.where === 'left' || L.where === 'right') { // back behind the side row, then along it to the lane
          const zs = Math.min(OL.sideBack[L.where], p1[2]), ey = Math.max(p[1], 12);
          return [p, p1, [p[0], ey, zs], [lx, ey, zs], [lx, ey, zL]];
        }
        if (L.where === 'top') return [p, p1, [p[0], p[1], zL], [lx, p[1], zL]];
        return [p, p1, [p[0], p[1] + 10, zL - 40], [lx, p[1] + 10, zL]];
      }
      if (n[2] > 0) { // front port: out, round the side, back along the rack to the lane
        const sx2 = (sx || 1) * (OUTER + 10);
        return [p, [p[0], p[1], p[2] + 14], [sx2, p[1], p[2] + 14], [sx2, p[1], zL], [lx, p[1], zL]];
      }
      return [p, p1, [p[0], p[1], zL], [lx, p[1], zL]];
    };
    const tray = TR.get(l.id);
    if (tray?.rear) { // same as below, worked out unmirrored, then the brick's lead comes round the right side
      const p = (A.raw || A).p, ty = tray.y, R = tray.raw, front = R.z + tray.d / 2, back = R.z - tray.d / 2;
      const n = (A.raw || A).nrm, side = -(OUTER + 10);
      const ac = (n[2] > 0 // outlets on the PDU's outer face: out, round the side, into the tray
        ? [p, [p[0], p[1], p[2] + 14], [side, p[1], p[2] + 14], [side, p[1], R.zIn], [R.x, ty, R.zIn], [R.x, ty, front], [R.x, ty, back]]
        : [p, [p[0], p[1], R.zIn], [R.x, ty, R.zIn], [R.x, ty, front], [R.x, ty, back]]).map(mir), m = ac.at(-1), sx = OUTER + 10;
      pts = [...ac, [sx, ty, m[2]], [sx, ty, zL], [lx, ty, zL], ...chain(B, 1).reverse()];
      if (B.off?.where === 'away') away = [pts.length - 3, pts.length - 2];
    } else if (tray) { // PDU outlet -> brick in the tray (behind the PDU, or in the unit it names) -> DC lead to the device
      const p = A.p, ty = tray.y, front = tray.z + tray.d / 2, back = tray.z - tray.d / 2;
      const sx = -(OUTER + 10), ac = tray.host // brick tray in another unit: down the side of the rack to its U
        ? A.nrm[2] > 0
          ? [p, [p[0], p[1], p[2] + 14], [sx, p[1], p[2] + 14], [sx, p[1], tray.zIn], [sx, ty, tray.zIn], [tray.x, ty, tray.zIn], [tray.x, ty, front]]
          : [p, [p[0], p[1], p[2] - 14], [sx, p[1], p[2] - 14], [sx, ty, p[2] - 14], [sx, ty, tray.zIn], [tray.x, ty, tray.zIn], [tray.x, ty, front]]
        : A.nrm[2] > 0
        ? [p, [p[0], p[1], p[2] + 14], [-(OUTER + 10), p[1], p[2] + 14], [-(OUTER + 10), p[1], tray.zIn], [tray.x, ty, tray.zIn], [tray.x, ty, front]]
        : [p, [p[0], p[1], tray.zIn], [tray.x, ty, tray.zIn], [tray.x, ty, front]];
      pts = [...ac, [tray.x, ty, back], [tray.x, ty, zL], [lx, ty, zL], ...chain(B, -1).reverse()];
      if (B.off?.where === 'away') away = [pts.length - 3, pts.length - 2];
    } else if (!A.off && !B.off && A.nrm[2] > 0 && B.nrm[2] > 0) { // front port to front port: a short patch cable across the front
      const a = A.p, z = B.p, dy = Math.abs(a[1] - z[1]), out = 16 + dy * 0.08, sag = 8 + Math.abs(a[0] - z[0]) * 0.06;
      pts = [a, [a[0], a[1], 17], [a[0], a[1] - 4, 17 + out * 0.5], [(a[0] + z[0]) / 2, Math.min(a[1], z[1]) - sag, 17 + out],
        [z[0], z[1] - 4, 17 + out * 0.5], [z[0], z[1], 17], z];
      direct = 'patch';
    } else if (A.off && B.off) {
      const a1 = add3(A.p, A.nrm, 18), b1 = add3(B.p, B.nrm, 18);
      const mid = [(a1[0] + b1[0]) / 2, Math.max(FLOOR + 3, Math.min(a1[1], b1[1]) - 30), (a1[2] + b1[2]) / 2];
      pts = [A.p, a1, mid, b1, B.p]; direct = true;
      if (A.off.where === 'away' || B.off.where === 'away') away = A.off.where === 'away' ? [1, 2] : [2, 3];
    } else {
      const sx = side === 'L' ? -1 : 1, ca = chain(A, sx), cb = chain(B, sx).reverse();
      pts = [...ca, ...cb];
      const aw = A.off?.where === 'away' ? 'a' : B.off?.where === 'away' ? 'b' : null;
      if (aw === 'a') away = [1, 2]; else if (aw === 'b') away = [pts.length - 3, pts.length - 2];
    }
    // drop zero-length steps
    pts = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) > 0.5);
    const far = away ? num(N.get(A.off?.where === 'away' ? l.from : l.to).ref.dist, 0) * 1000 : 0;
    out.push({ link: l, pts, away, far, direct, side });
  }
  packLanes(out, zL);
  for (const r of out) {
    let mm = 0; const P = r.pts;
    for (let i = 1; i < P.length; i++) mm += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
    r.mm = r.away ? Math.max(mm * 1.15, r.far + 300) : mm * 1.15; // slack and bends
  }
  return out;
}

// Lanes are the vertical runs up the back corners: power on the left, Ethernet on the right, the rest centre.
// Each run is packed into the outermost lane that is free over its height, longest first, so shorter runs
// nest inside longer ones instead of crossing them. Then where several runs leave a unit at the same height,
// their legs step apart, so they lie side by side instead of on top of each other.
const LANE = 1e6 + 0.5, PITCH = 5.2;
function packLanes(out, zL) {
  const laneX = (side, c) => (side === 'L' ? -INNER_W / 2 + 8 + c * PITCH : side === 'R' ? INNER_W / 2 - 8 - c * PITCH : 24 + c * PITCH);
  const cols = { L: [], R: [], C: [] }, isLane = p => p[0] === LANE;
  const runs = out.map(r => {
    const ys = r.pts.filter(isLane).map(p => p[1]);
    return ys.length ? { r, lo: Math.min(...ys), hi: Math.max(...ys) } : null;
  }).filter(Boolean).sort((a, b) => b.hi - b.lo - (a.hi - a.lo) || a.lo - b.lo);
  for (const run of runs) {
    const C = cols[run.r.side];
    let c = C.findIndex(list => list.every(([lo, hi]) => run.hi < lo - 6 || run.lo > hi + 6));
    if (c < 0) { c = C.length; C.push([]); }
    C[c].push([run.lo, run.hi]); run.col = c; run.x = laneX(run.r.side, c);
  }
  // Legs that leave at the same height on the same side: outer lanes step down for a run heading up, so no
  // leg crosses a lane that is still climbing beside it (and up for a run heading down).
  const legs = new Map();
  for (const run of runs) run.r.pts.forEach((p, i) => {
    if (!isLane(p)) return;
    const other = run.r.pts.find((q, j) => j !== i && isLane(q)), up = other ? other[1] > p[1] + 0.5 : true;
    const key = run.r.side + Math.round(p[1] / 8);
    if (!legs.has(key)) legs.set(key, []);
    legs.get(key).push({ run, i, rank: up ? run.col : -run.col });
  });
  for (const list of legs.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.rank - b.rank);
    const step = Math.min(3, 26 / list.length);
    list.forEach((g, n) => {
      const dy = (n - (list.length - 1) / 2) * step, P = g.run.r.pts, y = P[g.i][1];
      for (const j of [g.i - 1, g.i + 1]) if (P[j] && !isLane(P[j]) && Math.abs(P[j][1] - y) < 0.01 && Math.abs(P[j][2] - zL) < 0.01) P[j] = [P[j][0], y + dy, P[j][2]];
      P[g.i] = [P[g.i][0], y + dy, P[g.i][2]];
    });
  }
  for (const run of runs) run.r.pts = run.r.pts.map(p => (isLane(p) ? [run.x, p[1], p[2]] : p));
}

// Cable sizes people actually buy, in metres.
const SIZES = { power: [0.3, 0.6, 1, 1.5, 1.8, 3, 5], usb: [0.15, 0.3, 0.5, 1, 1.5, 2, 3, 5], def: [0.15, 0.25, 0.5, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 50] };
export function buyLen(kind, m) {
  const s = SIZES[kind] || SIZES.def;
  return s.find(x => x >= m - 1e-6) ?? Math.ceil(m);
}
export const fmtM = m => (m < 1 ? `${Math.round(m * 100)} cm` : `${+m.toFixed(1)} m`);
export function cableLen(r) { const l = r.link; return num(l.len) > 0 ? num(l.len) : r.mm / 1000; }

// Upstream path of a device: the power feed chain and the network uplinks, for highlighting.
export function tracePath(b, ids) {
  const F = feeds(b), on = new Set();
  const up = new Map();
  for (const l of b.links || []) if (l.kind === 'eth' && l.from && l.to) up.set(l.to, l);
  for (const l of b.links || []) if (ids.has(l.from) || ids.has(l.to)) on.add(l.id);
  for (const start of ids) for (const M of [F, up]) {
    let id = start; const seen = new Set();
    while (M.has(id) && !seen.has(id)) { seen.add(id); const l = M.get(id); on.add(l.id); id = l.from; }
  }
  return on;
}

// Cables for the built-in sample rack.
export function sampleWiring(b) {
  const by = t => b.items.find(i => i.type === t);
  const sw = by('network'), sh = by('shelf'), das = by('storage'), pdu = by('power'), scr = by('screen'), patch = by('patch');
  if (!sw || !sh || sh.contents.length < 2 || !das || !pdu || !scr) return b;
  pdu.opts.outlets = 4; pdu.opts.maxW = 300; if (patch) patch.opts.cabled = 4;
  const wall = { ...newOff('outlet'), name: 'Wall outlet' };
  const modem = { ...newOff('modem'), name: 'Modem', ports: 'rj45, dc', dist: 4 };
  const radio = { ...newOff('radio'), name: 'Zigbee USB radio', ports: 'usba', watts: 0.5 };
  b.off = [wall, modem, radio];
  const [a, c] = sh.contents; a.io = 'dc, rj45, 3x usba, hdmi'; c.io = 'dc, rj45, 2x usba';
  const L = (kind, from, fp, to, tp, x = {}) => ({ ...newLink(kind, from, to), fp, tp, ...x });
  for (const d of [sw, a, c, das]) d.psu = 'brick';
  b.links = [
    L('power', wall.id, 'Outlet 1', pdu.id, 'Rear AC in'),
    L('power', pdu.id, 'Outlet 1', sw.id, 'Rear DC'),
    L('power', pdu.id, 'Outlet 2', a.id, 'DC'),
    L('power', pdu.id, 'Outlet 3', c.id, 'DC'),
    L('power', pdu.id, 'Outlet 4', das.id, 'Rear DC'),
    L('eth', modem.id, 'RJ45', sw.id, 'Port 8'),
    L('eth', sw.id, 'Port 5', a.id, 'RJ45'),
    L('eth', sw.id, 'Port 6', c.id, 'RJ45'),
    L('usb', a.id, 'USB-A 1', scr.id, 'Rear USB-C'),
    L('video', a.id, 'HDMI', scr.id, 'Rear HDMI'),
    L('usb', a.id, 'USB-A 2', das.id, 'Rear USB-C', { bus: false }),
    L('usb', c.id, 'USB-A 1', radio.id, 'USB-A'),
  ];
  return b;
}
