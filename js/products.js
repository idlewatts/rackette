// Real products: true size, body colour and where each jack sits, so a unit can be drawn as the thing itself
// sitting in a mounting plate. Sizes in mm (w across, d deep, h tall). Face parts are placed by their centre,
// x from the left and y from the top of that face as you look at it (the rear as seen from behind the rack).
// A part with `io` is a jack cables can use; front RJ45s without `io` are a switch's numbered ports.
// Specs come from the makers' spec sheets and minirackbuilder.com; layouts are drawn from product photos.

export const PRODUCTS = {
  'ucg-ultra': {
    name: 'UniFi Cloud Gateway Ultra', short: 'UCG Ultra', maker: 'Ubiquiti', type: 'network', kind: 'Router',
    w: 141.8, d: 127.6, h: 30, body: '#eef0f1', radius: 7, watts: 6,
    note: '2.5 GbE WAN, 4× GbE LAN, USB-C power. Front status display; every jack is on the back.',
    front: [{ t: 'lcm', x: 70.9, y: 15, w: 24, h: 10.5 }],
    rear: [
      { t: 'usbc', io: 'usbc', x: 13, y: 15, cap: 'Power' },
      { t: 'pin', x: 23, y: 15 },
      { t: 'rj45', io: 'wan', x: 41, y: 15, cap: '1 WAN', fast: true }, // port 1 is the 2.5 GbE WAN, next to power
      { t: 'rj45', io: 'rj45', x: 58, y: 15, cap: '2' },
      { t: 'rj45', io: 'rj45', x: 75, y: 15, cap: '3' },
      { t: 'rj45', io: 'rj45', x: 92, y: 15, cap: '4' },
      { t: 'rj45', io: 'rj45', x: 109, y: 15, cap: '5' },
    ],
  },
  'usw-ultra': {
    name: 'UniFi Switch Ultra', short: 'Switch Ultra', maker: 'Ubiquiti', type: 'network', kind: 'Switch',
    w: 203, d: 76, h: 33, body: '#eef0f1', radius: 6, watts: 8, poe: { w: 200, ports: 7 },
    note: '7× GbE PoE+ out on the front; PoE++ uplink and DC in on the back (210 W adapter version).',
    front: [
      { t: 'led', x: 12, y: 16.5 },
      ...[0, 1, 2, 3, 4, 5, 6].map(i => ({ t: 'rj45', x: 52 + i * 18.5, y: 16.5, cap: String(i + 1), poe: true })),
    ],
    rear: [
      { t: 'rj45', io: 'rj45', x: 60, y: 16.5, cap: 'Uplink', fast: true },
      { t: 'dc', io: 'dc', x: 150, y: 16.5, cap: 'DC' },
    ],
  },
  'usw-lite-8-poe': {
    name: 'UniFi Switch Lite 8 PoE', short: 'Lite 8 PoE', maker: 'Ubiquiti', type: 'network', kind: 'Switch',
    w: 200, d: 119, h: 30.5, body: '#eef0f1', radius: 5, watts: 8, poe: { w: 52, ports: 4 },
    note: '8× GbE, ports 1–4 PoE+ (52 W budget), 54 V DC brick on the back.',
    front: [
      { t: 'led', x: 14, y: 15.25 },
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ t: 'rj45', x: 45 + i * 18.5, y: 15.25, cap: String(i + 1), poe: i < 4 })),
    ],
    rear: [{ t: 'dc', io: 'dc', x: 170, y: 15.25, cap: '54V' }],
  },
};

export const productOf = it => (it?.product && PRODUCTS[it.product]) || null;
export const productsFor = type => Object.entries(PRODUCTS).filter(([, p]) => p.type === type);
// Jacks on a face, in the order the I/O list names them.
export const jacks = (p, face) => (p[face] || []).filter(e => e.io);
export const ioString = (p, face) => jacks(p, face).map(e => e.io).join(', ');
// A switch's numbered front ports.
export const numbered = p => (p.front || []).filter(e => e.t === 'rj45' && !e.io);

// Where the device sits in its unit: centred across the rails and up the opening.
// Keystones printed into the plate beside the product (a mini patch): KEY_W each, after a gap.
export const KEY_W = 16.6, KEY_H = 21, KEY_GAP = 6, MAX_KEYS = 4;
export const plateKeys = it => Math.max(0, Math.min(MAX_KEYS, Math.round(Number(it?.opts?.keys) || 0)));
export function seat(p, it, U, GAP, PANEL_W) {
  const hh = it.h * U - GAP, k = plateKeys(it), kw = k ? KEY_GAP + k * KEY_W : 0;
  const x = (PANEL_W - p.w - kw) / 2; // product and keystones centred together
  return { x, y: Math.max(0, (hh - p.h) / 2), hh, keys: k, kx: x + p.w + KEY_GAP, ky: (hh - KEY_H) / 2 };
}

// Point a product onto a unit: its size, jacks and ports. Names and notes are only filled when empty.
export function applyProduct(it, key) {
  const p = PRODUCTS[key];
  if (!p) { delete it.product; return it; }
  it.product = key;
  it.depth = Math.ceil(p.d);
  it.io = { front: ioString(p, 'front'), back: ioString(p, 'rear') };
  if (p.type === 'network') {
    it.opts.kind = p.kind; it.opts.ports = numbered(p).length; it.opts.sfp = 0;
    it.opts.poe = !!p.poe;
    if (p.poe) { it.opts.poeW = p.poe.w; it.opts.poePorts = p.poe.ports; }
  }
  if (!it.name) it.name = p.name;
  if (!num(it.watts)) it.watts = p.watts;
  return it;
}
const num = v => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0);
