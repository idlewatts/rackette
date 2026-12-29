import { PRODUCTS, ioString } from './products.js';
// Rack model: units, item types, drive layout, contents layout, ports.
// All sizes are millimetres. U numbers count from the bottom (U1 = lowest slot).

export const U = 44.45;              // one rack unit
export const PANEL_W = 254;          // 10" front panel, ears included
export const INNER_W = 222.25;       // usable width between the rails (8.75")
export const EAR = (PANEL_W - INNER_W) / 2;
export const HOLE_X = 236.525 / 2;   // rail hole spacing for 10" racks, from centre
export const GAP = 0.6;              // vertical gap between neighbouring panels

export const COLORS = { black: '#1d1f22', graphite: '#3b3f45', silver: '#c4c8cd', white: '#e8e8e4' };
export const FRAMES = { black: '#26282c', silver: '#b8bdc3', white: '#e6e6e2' };

export const DRIVES = {
  '3.5': { w: 101.6, h: 26.1, d: 147, name: '3.5″ HDD' },
  '2.5': { w: 69.85, h: 9.5, d: 100.5, name: '2.5″ 9.5 mm' },
  '2.5t': { w: 69.85, h: 15, d: 100.5, name: '2.5″ 15 mm' },
};

const I = {
  screen: 'M3 5h18v11H3zM9 20h6M12 16v4',
  network: 'M3 8h18v9H3zM6.5 12h2v2h-2zM11 12h2v2h-2zM15.5 12h2v2h-2z',
  patch: 'M3 8h18v9H3zM7 11v3M10.5 11v3M14 11v3M17.5 11v3',
  io: 'M12 3v13M9 6l3-3 3 3M7 9v3l5 3 5-3V9M12 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  storage: 'M4 4h16v7H4zM4 13h16v7H4zM16 7.5h.01M16 16.5h.01',
  compute: 'M4 5h16v14H4zM8 9h8M8 12h8M12 16h.01',
  power: 'M13 2 5 14h6l-1 8 8-12h-6z',
  shelf: 'M3 17h18M5 17v3M19 17v3M6 10h6v7H6zM13 12h5v5h-5z',
  blank: 'M3 8h18v9H3zM6 11.5h12M6 14h12',
  ups: 'M7 4h10v17H7zM12 8l-2 4h4l-2 4',
  fan: 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M12 10.5C12 6 13 3 16 3.5M13.5 12c4.5 0 7.5 1 7 4M12 13.5c0 4.5-1 7.5-4 7M10.5 12C6 12 3 11 3.5 8',
  custom: 'M12 5v14M5 12h14',
};

export const TYPES = {
  screen: { label: 'Screen', h: 2, depth: 35, tint: '#6aa8ff', opts: { size: 7, aspect: '16:9' } },
  network: { label: 'Switch / router', h: 1, depth: 120, tint: '#3fcf9a', opts: { kind: 'Switch', ports: 8, sfp: 2, poe: false, poeW: '', poePorts: '' } },
  patch: { label: 'Patch panel', h: 1, depth: 35, tint: '#9fb3c8', opts: { ports: 12, to: 'auto', cabled: 8, cable: 'blue' } },
  io: { label: 'I/O panel', h: 1, depth: 40, tint: '#c29bff', opts: {}, front: 'usbc, 2x usba, hdmi, rj45' },
  storage: { label: 'DAS / NAS', h: 2, depth: 200, tint: '#ffad5c', opts: { drive: '3.5', orient: 'flat', grid: 'auto', cols: 2, rows: 2, cover: 'open', tb: 8 } },
  compute: { label: 'Compute', h: 2, depth: 180, tint: '#ff7a8a', opts: { kind: 'Mini PC', nodes: 3 } },
  power: { label: 'Power / PDU', h: 1, depth: 70, tint: '#f2d045', opts: { style: 'us', outlets: 4, maxW: '' } },
  shelf: { label: 'Shelf', h: 2, depth: 200, tint: '#8fd0d8', opts: { lip: 'open' } },
  fan: { label: 'Fans', h: 2, depth: 27, tint: '#a7e05a', opts: { size: 80, thick: 25, grid: 'auto', cols: 2, rows: 1, guard: 'grill', airflow: 'out', color: 'black' } },
  blank: { label: 'Panel / cover', h: 1, depth: 3, tint: '#7d848d', opts: { style: 'vent' } },
  ups: { label: 'UPS', h: 2, depth: 200, tint: '#e58f5a', opts: { outlets: 6, maxW: '' } },
  custom: { label: 'Custom', h: 1, depth: 120, tint: '#b5bac1', opts: {} },
};
for (const k in TYPES) TYPES[k].icon = I[k];

// Types whose unit can carry items sitting behind the panel.
export const canHold = t => t !== 'storage';
// What sits right behind the panel of a unit that holds items: a screen's display module, a fan panel's fans.
export const frontModule = it => (it.type === 'screen' ? TYPES.screen.depth : it.type === 'fan' ? clamp(num(it.opts.thick, 25), 5, 60) + 2 : 0);
// Where items behind the panel start (mm from the front).
export const holdFrom = it => (frontModule(it) ? frontModule(it) + 4 : 6);

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

export function newItem(type, u = 1, h) {
  const T = TYPES[type] || TYPES.custom;
  return {
    id: uid(), type, u, h: h || T.h, name: '', sub: '', link: '', notes: '', price: '', watts: '',
    depth: T.depth, color: 'black', img: null, face: false, model: null,
    opts: structuredClone(T.opts), io: { front: T.front || '', back: '' }, contents: [],
  };
}

export function newContent(name = '') {
  return { id: uid(), name, sub: '', w: 110, h: 40, d: 110, color: 'graphite', img: null, model: null, link: '', price: '', watts: '', io: '' };
}

export function newBuild(name = 'New rack', units = 8) {
  return { id: uid(), v: 1, name, units, depth: 250, frame: 'black', sides: 'glass', numbering: 'bottom', items: [], off: [], links: [], updated: Date.now() };
}

// Fill in anything an older or imported build is missing.
export function normalize(b) {
  const d = newBuild();
  const out = { ...d, ...b };
  out.units = clamp(Math.round(num(out.units, 8)), 1, 42);
  out.items = (b.items || []).filter(it => it && TYPES[it.type]).map(it => {
    const base = newItem(it.type, it.u, it.h);
    const m = { ...base, ...it, opts: { ...base.opts, ...(it.opts || {}) }, io: { ...base.io, ...(it.io || {}) } };
    m.u = Math.max(1, Math.round(num(m.u, 1)));
    m.h = clamp(Math.round(num(m.h, 1)), 1, 42);
    m.contents = (it.contents || []).map(c => { const x = { ...newContent(), ...c }; delete x.planned; return x; });
    m.id = m.id || uid();
    delete m.planned; // Owned / planned was dropped; older racks may still carry it.
    const P = PRODUCTS[m.product]; // a real product's jacks come from its model, so a corrected layout reaches saved racks
    if (P) m.io = { front: ioString(P, 'front'), back: ioString(P, 'rear') };
    return m;
  });
  return out;
}

export function sampleBuild() {
  const b = newBuild('Sample desk rack', 10);
  const add = (type, u, h, patch = {}) => {
    const it = newItem(type, u, h);
    Object.assign(it, patch, { opts: { ...it.opts, ...(patch.opts || {}) }, io: { ...it.io, ...(patch.io || {}) } });
    b.items.push(it); return it;
  };
  add('screen', 9, 2, { name: '7″ HDMI touch display', price: 45, watts: 4, io: { back: 'hdmi, usbc' } });
  add('patch', 8, 1, { name: '12-port keystone patch panel', price: 18, opts: { ports: 12 } });
  add('network', 7, 1, { name: '2.5G managed switch', price: 89, watts: 9, opts: { ports: 8, sfp: 1 }, io: { back: 'dc' } });
  const sh = add('shelf', 5, 2, { name: 'Vented shelf', price: 22, opts: { lip: 'vent' }, io: { front: 'usbc, usba' } });
  sh.contents.push({ ...newContent('Mini PC A'), w: 104, h: 38, d: 104, watts: 15, price: 160 });
  sh.contents.push({ ...newContent('Mini PC B'), w: 100, h: 36, d: 100, color: 'silver', watts: 15, price: 140 });
  add('storage', 3, 2, { name: '4-bay DAS', price: 110, watts: 30, io: { back: 'usbc, dc' } });
  add('blank', 2, 1, { opts: { style: 'brush' } });
  add('power', 1, 1, { name: 'PDU with USB-C', price: 35, opts: { outlets: 3, style: 'us' }, io: { back: 'iec' } });
  return b;
}

// ---- slots ----
// Units mount on the front rails, or on the rear rails of a four-post rack (a PDU behind a fan panel): each face
// has its own slots, so a front and a rear unit can share a U.
export const isRear = it => it?.mount === 'rear';
export const faceOf = it => (isRear(it) ? 'rear' : 'front');
export function occupancy(b, exceptId, face = 'front') {
  const a = new Array(b.units + 2).fill(null);
  for (const it of b.items) {
    if (it.id === exceptId || faceOf(it) !== face) continue;
    for (let k = it.u; k < it.u + it.h; k++) if (k <= b.units) a[k] = it.id;
  }
  return a;
}
export function canPlace(b, id, u, h, face = faceOf(b.items.find(i => i.id === id))) {
  if (u < 1 || u + h - 1 > b.units) return false;
  const a = occupancy(b, id, face);
  for (let k = u; k < u + h; k++) if (a[k]) return false;
  return true;
}
export function freeRun(b, u) {
  const a = occupancy(b);
  if (u < 1 || u > b.units || a[u]) return null;
  let lo = u, hi = u;
  while (lo > 1 && !a[lo - 1]) lo--;
  while (hi < b.units && !a[hi + 1]) hi++;
  return { lo, hi };
}
// Where a new item of height h goes when the user clicks slot u: its top edge at u if there is room.
export function placeAt(b, u, h) {
  const r = freeRun(b, u);
  if (!r) return null;
  const size = r.hi - r.lo + 1;
  h = Math.min(h, size);
  let u0 = Math.max(r.lo, u - h + 1);
  u0 = Math.min(u0, r.hi - h + 1);
  return { u: u0, h };
}
// Move one unit in the stack: the units it passes slide into the space it left, and empty U travel with
// them, so the result always fits. Returns a Map id -> new bottom U for every unit.
// u: wanted bottom U (nearest slot wins). dir (+1/-1): instead step to the next slot up or down.
export function reorder(b, id, u, dir = 0) {
  const me = b.items.find(i => i.id === id);
  const others = new Map(b.items.filter(i => i.id !== id && !isRear(i) && i.u + i.h - 1 <= b.units).map(i => [i.u, i]));
  const blocks = [];
  for (let k = 1; k <= b.units;) {
    if (k >= me.u && k < me.u + me.h) { k++; continue; }            // its own slots disappear
    const o = others.get(k);
    if (o) { blocks.push({ id: o.id, h: o.h }); k += o.h; } else { blocks.push({ id: null, h: 1 }); k++; }
  }
  const bounds = [0]; for (const x of blocks) bounds.push(bounds.at(-1) + x.h); // bottom U - 1 at each insertion point
  let at;
  if (dir) {
    const cur = bounds.findIndex(v => v >= me.u - 1);
    at = clamp(cur + (dir > 0 ? 1 : -1), 0, blocks.length);
    if (dir < 0 && bounds[cur] > me.u - 1) at = clamp(cur - 1, 0, blocks.length);
  } else {
    const want = clamp(u - 1, 0, b.units - me.h);
    at = 0; for (let i = 1; i < bounds.length; i++) if (Math.abs(bounds[i] - want) < Math.abs(bounds[at] - want)) at = i;
  }
  blocks.splice(at, 0, { id, h: me.h });
  const out = new Map(); let k = 1;
  for (const x of blocks) { if (x.id) out.set(x.id, k); k += x.h; }
  return out;
}

// Patch cables: each patch panel's ports run to a switch's front ports; optionally the next ports run on to a
// second switch (a panel in the middle feeding the switches above and below it). A unit drawn as a real product
// can also have keystones printed into its plate (opts.keys, a mini patch) feeding the nearest switch.
// The cords follow the cables: a switch port whose cable has to come through a panel (a house run, or gear whose
// jack faces the back) gets a keystone. Plate keystones take only cables from gear in the rack; panels take the
// house runs first. Keystones cabled beyond those go to free ports from "From port" on, and every panel's cords
// run in port order so none crosses another. Returns [{ from, to, pairs: [[keystone, switch port], ...], color }].
export const CABLE_COLORS = { blue: '#2f7fe0', yellow: '#f2c230', grey: '#9aa1a8', black: '#25272a', white: '#e9e9e6', green: '#3fbf6f', red: '#d9473f' };
const FRONT_PORT = /^Port (\d+)$/;
export const plateKeyCount = i => (i.product && i.type === 'network' && !num(i.opts.ports) ? Math.max(0, Math.min(4, Math.round(num(i.opts.keys)))) : 0);
export function cablePlan(b) {
  const inRack = i => i.u + i.h - 1 <= b.units;
  const switches = b.items.filter(i => i.type === 'network' && num(i.opts.ports) > 0 && inRack(i));
  const items = new Set(b.items.map(i => i.id)), rackIds = new Set(b.items.flatMap(i => [i.id, ...(i.contents || []).map(c => c.id)]));
  // Per switch: front ports with a cable (any kind), and those whose cable comes through a panel.
  const wired = new Map(), via = new Map();
  for (const s of switches) { wired.set(s.id, new Set()); via.set(s.id, new Map()); }
  for (const l of b.allLinks || b.links || []) for (const [id, port, oid, oport] of [[l.from, l.fp, l.to, l.tp], [l.to, l.tp, l.from, l.fp]]) {
    const m = wired.has(id) && FRONT_PORT.exec(port || ''); if (!m) continue;
    const k = +m[1] - 1; wired.get(id).add(k);
    const frontToFront = items.has(oid) && (FRONT_PORT.test(oport || '') || /^Front /.test(oport || ''));
    if (l.kind === 'eth' && !frontToFront) via.get(id).set(k, rackIds.has(oid));
  }
  const nearest = p => [...switches].filter(s => s.id !== p.id).sort((a, z) => Math.abs(a.u - p.u) - Math.abs(z.u - p.u))[0];
  // Every run a panel makes to a switch, plate keystones first so they get first pick of the in-rack cables.
  const runs = [];
  for (const p of b.items.filter(i => inRack(i) && plateKeyCount(i)).sort((a, z) => z.u - a.u)) {
    const sw = p.opts.keysTo ? switches.find(s => s.id === p.opts.keysTo) : nearest(p);
    if (sw) runs.push({ p, s: sw, want: plateKeyCount(p), color: p.opts.cable || 'blue', at: 1, plate: true, ports: [] });
  }
  for (const p of b.items.filter(i => i.type === 'patch' && inRack(i)).sort((a, z) => z.u - a.u)) {
    const to = p.opts.to || 'auto';
    if (to === 'none' || !switches.length) continue;
    const sw = to === 'auto' ? nearest(p) : switches.find(s => s.id === to);
    if (sw) runs.push({ p, s: sw, want: num(p.opts.cabled, num(p.opts.ports)), color: p.opts.cable || 'blue', at: p.opts.at, ports: [] });
    if (p.opts.to2 && p.opts.to2 !== sw?.id) { const s2 = switches.find(s => s.id === p.opts.to2); if (s2) runs.push({ p, s: s2, want: num(p.opts.cabled2), color: p.opts.cable2 || p.opts.cable || 'blue', at: p.opts.at2, ports: [] }); }
  }
  const taken = new Map(switches.map(s => [s.id, new Set()])), size = p => (p.type === 'patch' ? num(p.opts.ports) : plateKeyCount(p));
  const room = new Map(), roomOf = r => Math.min(Math.round(r.want), size(r.p) - (room.get(r.p.id) || 0));
  // 1. the cables that must come through a panel
  for (const r of runs) {
    const T = taken.get(r.s.id), total = num(r.s.opts.ports), n = roomOf(r); if (n <= 0) continue;
    const cands = [...via.get(r.s.id)].filter(([k, rk]) => k < total && !T.has(k) && (!r.plate || rk)).sort(([a, ra], [z, rz]) => ra - rz || a - z);
    r.ports = cands.slice(0, n).map(([k]) => k); r.ports.forEach(k => T.add(k));
    room.set(r.p.id, (room.get(r.p.id) || 0) + r.ports.length); r.left = n - r.ports.length;
  }
  // 2. pre-wired spares: panels first, then plates, each from its "From port" on, skipping cabled ports
  for (const r of [...runs.filter(r => !r.plate), ...runs.filter(r => r.plate)]) {
    const T = taken.get(r.s.id), w = wired.get(r.s.id), total = num(r.s.opts.ports);
    for (let k = Math.max(1, Math.round(num(r.at, 1))) - 1; k < total && r.left > 0 && (room.get(r.p.id) || 0) < size(r.p); k++)
      if (!T.has(k) && !w.has(k)) { r.ports.push(k); T.add(k); r.left--; room.set(r.p.id, (room.get(r.p.id) || 0) + 1); }
  }
  const out = [], next = new Map();
  for (const r of runs) {
    if (!r.ports.length) continue;
    const from = next.get(r.p.id) || 0;
    r.ports.sort((a, z) => a - z);
    out.push({ from: r.p.id, to: r.s.id, pairs: r.ports.map((k, i) => [from + i, k]), color: r.color, plate: !!r.plate });
    next.set(r.p.id, from + r.ports.length);
  }
  return out;
}

export function topFree(b) {
  const a = occupancy(b);
  for (let k = b.units; k >= 1; k--) if (!a[k]) return k;
  return null;
}
export const uLabel = (b, u) => (b.numbering === 'top' ? b.units - u + 1 : u);
export function rangeLabel(b, it) {
  const a = uLabel(b, it.u), z = uLabel(b, it.u + it.h - 1);
  return it.h === 1 ? `U${a}` : `U${Math.min(a, z)}–${Math.max(a, z)}`;
}

// ---- drives & fans: a grid of equal faces packed inside the panel ----
const SIDE = 5, LIP = 3, GX = 4, GY = 3;
export const FAN_SIZES = [40, 50, 60, 70, 80, 92, 120, 140];
export function driveFace(o) {
  const d = DRIVES[o.drive] || DRIVES['3.5'];
  return o.orient === 'upright' ? { w: d.h, h: d.w, d: d.d } : { w: d.w, h: d.h, d: d.d };
}
const fanFace = o => { const s = clamp(num(o.size, 80), 20, 200); return { w: s, h: s, d: clamp(num(o.thick, 25), 5, 60) }; };
const FAN_GAPS = { side: 4, lip: 0.8, gx: 3, gy: 2 }, DRIVE_GAPS = { side: SIDE, lip: LIP, gx: GX, gy: GY };
function packFit(f, h, g) {
  const W = INNER_W - 2 * g.side, H = h * U - GAP - 2 * g.lip;
  return { maxCols: Math.max(0, Math.floor((W + g.gx) / (f.w + g.gx))), maxRows: Math.max(0, Math.floor((H + g.gy) / (f.h + g.gy))), f };
}
const packNeed = (f, rows, g) => Math.max(1, Math.ceil((rows * f.h + (rows - 1) * g.gy + 2 * g.lip + GAP) / U - 1e-6));
// Positions are centres relative to the panel centre, y up.
function pack(f, h, o, g) {
  const fit = packFit(f, h, g), auto = o.grid === 'auto';
  const cols = auto ? fit.maxCols : clamp(Math.round(num(o.cols, 1)), 1, 24);
  const rows = auto ? fit.maxRows : clamp(Math.round(num(o.rows, 1)), 1, 24);
  const c = Math.min(cols, fit.maxCols), r = Math.min(rows, fit.maxRows);
  const tw = c * f.w + (c - 1) * g.gx, th = r * f.h + (r - 1) * g.gy, pos = [];
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++)
    pos.push({ x: -tw / 2 + f.w / 2 + i * (f.w + g.gx), y: th / 2 - f.h / 2 - j * (f.h + g.gy) });
  return {
    cols, rows, pos, f, fit, auto,
    ok: cols <= fit.maxCols && rows <= fit.maxRows,
    tooWide: cols > fit.maxCols, need: packNeed(f, rows, g), count: pos.length,
  };
}
export const driveFit = (h, o) => packFit(driveFace(o), h, DRIVE_GAPS);
export const driveLayout = it => pack(driveFace(it.opts), it.h, it.opts, DRIVE_GAPS);
export const fanLayout = it => pack(fanFace(it.opts), it.h, it.opts, FAN_GAPS);
export const gridLayout = it => (it.type === 'fan' ? fanLayout(it) : driveLayout(it));

// ---- items behind the panel ----
// Packs boxes left to right along the shelf; a box that does not fit the width starts a new row further back.
export function contentsLayout(it) {
  const hh = it.h * U - GAP - 3, maxW = INNER_W - 6;
  const out = []; let x = -maxW / 2, z = holdFrom(it), rowD = 0, warn = [];
  for (const c of it.contents) {
    const w = clamp(num(c.w, 100), 5, 600), d = clamp(num(c.d, 100), 5, 900), h = clamp(num(c.h, 30), 2, 900);
    if (x + w > maxW / 2 + 0.01 && x > -maxW / 2) { x = -maxW / 2; z += rowD + 6; rowD = 0; }
    out.push({ c, w, h, d, x: x + w / 2, z: z + d / 2 });
    if (w > maxW) warn.push(`${c.name || 'An item'} is ${Math.round(w)} mm wide; the shelf takes ${Math.round(maxW)} mm`);
    if (h > hh) warn.push(`${c.name || 'An item'} is ${Math.round(h)} mm tall; ${it.h}U leaves ${Math.round(hh)} mm`);
    if (z + d > num(it.depth, 200) + 0.01) warn.push(`${c.name || 'An item'} runs past the ${Math.round(num(it.depth))} mm depth`);
    x += w + 4; rowD = Math.max(rowD, d);
  }
  return { boxes: out, warn };
}

// ---- ports ----
export const PORTS = {
  usbc: { n: 'USB-C', w: 9, h: 3.2 }, usba: { n: 'USB-A', w: 12.5, h: 5 }, hdmi: { n: 'HDMI', w: 15, h: 5.5 },
  dp: { n: 'DP', w: 16, h: 5.5 }, rj45: { n: 'RJ45', w: 12, h: 10 }, sfp: { n: 'SFP', w: 14, h: 9.5 },
  button: { n: 'Power', w: 9, h: 9 }, iec: { n: 'AC in', w: 24, h: 16 }, dc: { n: 'DC', w: 8, h: 8 },
  audio: { n: 'Audio', w: 5, h: 5 }, sd: { n: 'SD', w: 13, h: 2.4 }, fan: { n: 'Fan', w: 38, h: 38 },
  toggle: { n: 'Switch', w: 12, h: 8 }, serial: { n: 'Serial', w: 17, h: 8 },
};
const ALIAS = {
  'usb-c': 'usbc', c: 'usbc', typec: 'usbc', thunderbolt: 'usbc', tb: 'usbc', usb: 'usba', 'usb-a': 'usba', a: 'usba',
  displayport: 'dp', eth: 'rj45', ethernet: 'rj45', lan: 'rj45', network: 'rj45', 'sfp+': 'sfp', sfp28: 'sfp',
  power: 'button', pwr: 'button', btn: 'button', ac: 'iec', c13: 'iec', c14: 'iec', mains: 'iec', barrel: 'dc', dcin: 'dc',
  '3.5mm': 'audio', jack: 'audio', headphone: 'audio', microsd: 'sd', switch: 'toggle', rocker: 'toggle', console: 'serial', db9: 'serial', vga: 'serial',
};
// "usbc, 2x usba, hdmi x2" -> [{k:'usbc', n:'USB-C'}, ...]; unknown words become labelled generic ports.
export function parsePorts(s) {
  const out = [];
  for (let raw of String(s || '').split(/[,;\n]+/)) {
    raw = raw.trim(); if (!raw) continue;
    let n = 1, m;
    if ((m = raw.match(/^(\d+)\s*[x×*]?\s+(.+)$/i)) || (m = raw.match(/^(\d+)\s*[x×*]\s*(.+)$/i))) { n = +m[1]; raw = m[2]; }
    else if ((m = raw.match(/^(.+?)\s*[x×*]\s*(\d+)$/i))) { n = +m[2]; raw = m[1]; }
    const key = raw.toLowerCase().replace(/\s+/g, '');
    const k = PORTS[key] ? key : ALIAS[key] || null;
    for (let i = 0; i < clamp(n, 1, 32); i++) out.push(k ? { k, n: PORTS[k].n } : { k: 'other', n: raw.slice(0, 10) });
  }
  return out;
}
export function portCounts(list) {
  const m = new Map();
  for (const p of list) m.set(p.n, (m.get(p.n) || 0) + 1);
  return [...m].map(([n, c]) => (c > 1 ? `${c}× ${n}` : n)).join(', ');
}

// ---- totals ----
export function stats(b) {
  const usedU = new Set(); let drives = 0, fans = 0, tb = 0, watts = 0, price = 0, priced = 0;
  const front = [], back = [];
  for (const it of b.items) {
    for (let k = it.u; k < it.u + it.h; k++) usedU.add(k);
    if (it.type === 'storage') { const L = driveLayout(it); drives += L.count; tb += L.count * num(it.opts.tb); }
    if (it.type === 'fan') fans += fanLayout(it).count;
    const parts = [it, ...(canHold(it.type) ? it.contents : [])];
    for (const p of parts) {
      watts += num(p.watts);
      if (num(p.price)) { price += num(p.price); priced++; }
    }
    front.push(...parsePorts(it.io.front)); back.push(...parsePorts(it.io.back));
  }
  for (const o of b.off || []) { watts += num(o.watts); if (num(o.price)) { price += num(o.price); priced++; } }
  const used = usedU.size;
  return { used, free: b.units - used, drives, fans, tb, watts, price, priced, front: portCounts(front), back: portCounts(back) };
}

// Product name guess from a pasted shop URL: the longest hyphenated slug in the path.
export function nameFromUrl(s) {
  try {
    const u = new URL(s.trim());
    const segs = u.pathname.split('/').map(decodeURIComponent).filter(x => /[a-z]/i.test(x) && /[-_]/.test(x));
    segs.sort((a, b) => b.length - a.length);
    if (!segs[0]) return '';
    let t = segs[0].replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
    t = t.replace(/\b\w/g, c => c.toUpperCase());
    return t.length > 56 ? t.slice(0, 56).replace(/\s\S*$/, '') : t;
  } catch { return ''; }
}
export const isUrl = s => /^https?:\/\/\S+$/i.test(String(s || '').trim());
