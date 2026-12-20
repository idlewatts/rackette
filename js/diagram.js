// 2D wiring diagram: every wired device as a box, columns by depth along the cables (wall and modem on the
// left), each column ordered by barycenter, cables drawn as bezier curves styled by kind.
import { nodes, feeds, supplyOf, powerTree, wiringWarnings, owner, carries, isPower, plugOf, linkColor, KINDS, OFF, batteryOf, outletBackup, backupMap, portsOf, portFamily } from './wiring.js';
import { num, TYPES } from './model.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NW = 184, GX = 72, GY = 14, PADX = 24, PADT = 60, PADB = 24, LINE = 15;
const C = { power: '#e8833a', poe: '#1fc8b0', eth: '#2f7fe0', usb: '#9b6bd6', video: '#8a9199', other: '#b5bac1' };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const fmtW = w => `${Math.round(w * 10) / 10} W`;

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

// How a device gets its power: one badge, plus a load badge for devices that hand power out.
function badges(n, F, T, N, BK) {
  const out = [], l = F.get(n.id);
  if (n.kind === 'off' && n.ref.kind === 'outlet') out.push(['src', 'Source']);
  else if (l?.kind === 'power') {
    const psu = n.psu === 'brick' ? 'Brick' : n.psu === 'charger' ? 'Charger' : '';
    const ob = outletBackup(N.get(l.from), l.fp);
    out.push(['pw', [psu, l.fp || 'Outlet', ob === 'battery' ? 'battery' : ob === 'surge' ? 'surge only' : ''].filter(Boolean).join(' · ')]);
  } else if (l?.kind === 'eth') out.push(['poe', l.fp ? `PoE · ${l.fp}` : 'PoE']);
  else if (l?.kind === 'usb') out.push(['usb', l.fp ? `USB power · ${l.fp}` : 'USB power']);
  else if (n.watts > 0) out.push(['none', 'No power cable']);
  else out.push(['unk', 'No power listed']);
  if (BK.get(n.id) === 'surge') out.push(['none', 'Off in a power outage']);
  // Supply: outlets and watts used out of what it offers.
  const s = supplyOf(n), ks = T.kids.get(n.id) || [];
  const mains = ks.filter(k => k.kind === 'power'), poe = ks.filter(k => k.kind === 'eth');
  const sum = ls => ls.reduce((a, k) => a + (T.draw.get(k.to) || 0), 0);
  if (s.outlets || s.maxW) {
    const w = sum(mains), over = (s.outlets && mains.length > s.outlets) || (s.maxW && w > s.maxW), B = batteryOf(n);
    const on = k => mains.filter(m => outletBackup(n, m.fp) === k).length;
    const outs = B && B.surge ? `Battery ${on('battery')}/${B.battery} · Surge only ${on('surge')}/${B.surge}` : s.outlets ? `${mains.length}/${s.outlets} outlets` : `${mains.length} plugs`;
    const parts = [outs, s.maxW ? `${fmtW(w)} of ${s.maxW} W` : w ? fmtW(w) : ''];
    out.push([over ? 'over' : 'sup', parts.filter(Boolean).join(' · ')]);
  }
  if (s.poeW || s.poePorts) {
    const w = sum(poe), over = (s.poePorts && poe.length > s.poePorts) || (s.poeW && w > s.poeW);
    const parts = [`PoE ${poe.length}${s.poePorts ? '/' + s.poePorts : ''}`, s.poeW ? `${fmtW(w)} of ${s.poeW} W` : ''];
    out.push([over ? 'over' : 'sup', parts.filter(Boolean).join(' · ')]);
  }
  return out;
}

export function renderWiring(el, build, { sel = null, filter = 'all', dir = 'lr', onPick = () => {} } = {}) {
  const N = nodes(build), F = feeds(build), T = powerTree(build), BK = backupMap(build);
  const warn = new Map();
  for (const w of wiringWarnings(build)) if (w.id) { if (!warn.has(w.id)) warn.set(w.id, []); warn.get(w.id).push(w.s); }
  const links = (build.links || []).filter(l => N.has(l.from) && N.has(l.to) && l.from !== l.to && inFilter(l, filter));

  // Devices: everything on a shown cable, plus (unfiltered, power) devices that draw power but have no cable.
  const ids = new Set();
  for (const l of links) { ids.add(l.from); ids.add(l.to); }
  if (filter !== 'data') for (const n of N.values()) if (n.watts > 0 && !F.has(n.id)) ids.add(n.id);
  if (!ids.size) {
    el.innerHTML = `<p class="wempty">${(build.links || []).length ? `No ${filter} cables yet.` : 'No cables yet. Select a device and add one under Cables.'}</p>`;
    return;
  }

  // Columns: longest path from a root, ignoring back edges found by a DFS (cycle protection).
  const out = new Map(), inc = new Map();
  for (const id of ids) { out.set(id, []); inc.set(id, []); }
  for (const l of links) { out.get(l.from).push(l); inc.get(l.to).push(l); }
  const isHead = id => { const n = N.get(id); return n.kind === 'off' && (n.ref.kind === 'outlet' || n.ref.kind === 'modem'); };
  const order = [...ids].sort((a, b) => (isHead(b) - isHead(a)) || (inc.get(a).length - inc.get(b).length));
  const state = new Map(), back = new Set(), topo = [];
  for (const start of order) {
    if (state.has(start)) continue;
    const stack = [[start, 0]]; state.set(start, 1);
    while (stack.length) {
      const top = stack.at(-1), [id, i] = top, ls = out.get(id);
      if (i < ls.length) {
        top[1]++;
        const to = ls[i].to, s = state.get(to);
        if (s === 1) back.add(ls[i].id); else if (!s) { state.set(to, 1); stack.push([to, 0]); }
      } else { state.set(id, 2); topo.push(id); stack.pop(); }
    }
  }
  topo.reverse();
  const depth = new Map([...ids].map(id => [id, 0]));
  for (const id of topo) for (const l of out.get(id)) if (!back.has(l.id)) depth.set(l.to, Math.max(depth.get(l.to), depth.get(id) + 1));
  // Wall and modem stay leftmost; a device with nothing upstream sits just left of what it feeds.
  for (const id of topo) if (!isHead(id) && !inc.get(id).some(l => !back.has(l.id))) {
    const next = out.get(id).filter(l => !back.has(l.id)).map(l => depth.get(l.to));
    if (next.length) depth.set(id, Math.max(0, Math.min(...next) - 1));
  }
  // Lay out along ranks. A cable that skips ranks gets a lane (a dummy vertex) in every rank it crosses, so it
  // never runs behind a box; lanes are ordered and spaced along with the boxes. Back edges are laid out reversed.
  const LR = dir !== 'tb', nrank = Math.max(...depth.values()) + 1;

  // Zones: "To the rack" (off-rack devices that feed it, directly or through each other), "In the rack", and
  // "Off the rack" (everything it feeds). They are bands across the flow, so where a cable crosses a band edge it
  // enters or leaves the rack. Worked out from every cable, so a device keeps its zone in every filter.
  const all = (build.links || []).filter(l => N.has(l.from) && N.has(l.to) && l.from !== l.to);
  const inRack = id => N.get(id).kind !== 'off', upstream = new Set();
  for (let grew = true; grew;) { grew = false; for (const l of all) if (!inRack(l.from) && !upstream.has(l.from) && (inRack(l.to) || upstream.has(l.to))) { upstream.add(l.from); grew = true; } }
  const zoneOf = id => (inRack(id) ? 1 : upstream.has(id) ? 0 : 2);

  // Port strips: switches, patch panels, PDUs, UPSes, routers and hubs show every port as a small pill on the box
  // edge, filled when in use; a cable leaves from its own port. A used port sits on the side its cable takes (in:
  // left/top, out: right/bottom); free ports stay with the others on their face.
  const STRIP = { item: new Set(['network', 'patch', 'power', 'ups']), off: new Set(['router', 'modem', 'ups', 'outlet', 'hub']) };
  const IN_PORT = /^(rear |front )?(wan|uplink|ac in|iec|dc|poe in)\b/i;
  const sideOf = (l, id) => ((back.has(l.id) ? l.to : l.from) === id ? 'out' : 'in');
  const short = lab => { const m = /^(?:Port|Outlet|USB-[AC]) (\d+)$/.exec(lab) || /^(SFP) (\d+)$/.exec(lab); return m ? (m[2] ? 'S' + m[2] : m[1]) : ''; };
  const strips = new Map();
  for (const id of ids) {
    const n = N.get(id), all0 = STRIP[n.kind]?.has(n.kind === 'item' ? n.ref.type : n.ref.kind) ? portsOf(n) : [];
    // Only the device's own kind of port: network ports on switches and routers, outlets on power gear. Its power
    // input and other jacks aren't pills (their cables attach to the box as usual).
    const supply = n.kind === 'item' ? ['power', 'ups'].includes(n.ref.type) : ['ups', 'outlet', 'hub'].includes(n.ref.kind);
    const fam = p => portFamily(p.label), ps = all0.filter(p => supply ? /^(Outlet|USB-[AC])$/.test(fam(p)) && !/^Rear |^Front /.test(p.label) || (n.ref.kind === 'hub' && /^usb/i.test(fam(p))) : /^(Port|SFP|RJ45|wan|lan|sfp\+?)$/i.test(fam(p)));
    if (ps.length < 2) continue; // one port (an access point's uplink) needs no strip
    const used = new Map(), loose = [];
    for (const l of all) for (const end of ['from', 'to']) {
      if (l[end] !== id) continue;
      const lab = end === 'from' ? l.fp : l.tp, r = { l, side: sideOf(l, id), shown: links.includes(l) };
      if (lab && ps.some(p => p.label === lab)) { if (!used.has(lab)) used.set(lab, []); used.get(lab).push(r); }
      else if (r.shown && !(lab && all0.some(p => p.label === lab)) && (r.l.kind === 'eth') === !supply) loose.push({ ...r, lab: lab || '' });
    }
    const faceSide = new Map();
    for (const f of new Set(ps.map(p => p.face))) {
      const rs = ps.filter(p => p.face === f).flatMap(p => used.get(p.label) || []), o = rs.filter(r => r.side === 'out').length;
      faceSide.set(f, rs.length ? (o * 2 >= rs.length ? 'out' : 'in') : f === 'rear' ? 'in' : 'out');
    }
    const S = { in: [], out: [] };
    for (const p of ps) {
      const rs = used.get(p.label) || [], side = rs.length ? rs[0].side : IN_PORT.test(p.label) ? 'in' : faceSide.get(p.face);
      S[side].push({ label: p.label, num: short(p.label), recs: rs, ups: outletBackup(n, p.label) });
    }
    for (const r of loose) S[r.side].push({ label: r.lab || 'Port not set', num: '?', recs: [r], loose: true });
    strips.set(id, S);
  }
  const box = new Map();
  for (const id of ids) {
    const n = N.get(id), bs = badges(n, F, T, N, BK);
    for (const w of warn.get(id) || []) bs.push(['over', w.replace(n.name + ': ', '')]);
    const sub = n.type + (n.sub ? ' • ' + n.sub : ''); // type • subtitle (location, purpose…)
    const S = strips.get(id), most = S ? Math.max(S.in.length, S.out.length) : 0;
    const h = Math.max(26 + (sub ? 13 : 0) + bs.length * (LINE + 3) + 4, LR && most ? most * 12 + 20 : 0);
    box.set(id, { n, bs, sub, h, w: NW });
  }
  // Pill spots along each strip side (cross offset from the box's start), and how far from the box's middle a
  // cable leaves, so ordering and placement line devices up under their own port.
  const pofs = new Map();
  for (const [id, S] of strips) {
    const b = box.get(id), L = LR ? b.h : b.w;
    for (const side of ['in', 'out']) {
      const k = S[side].length, slot = Math.min(21, (L - 22) / Math.max(1, k)), pl = Math.max(3, Math.min(15, slot - 4)), st = (L - slot * k) / 2;
      S[side].forEach((p, i) => { p.c = st + slot * i + slot / 2; p.pl = pl; });
    }
  }
  const V = new Map(), add = (id, rank, real) => { const v = { id, rank, real, ins: [], outs: [] }; v.cs = real ? (LR ? box.get(id).h : NW) : 0; v.ms = real ? (LR ? NW : box.get(id).h) : 0; V.set(id, v); return v; };
  for (const id of topo) add(id, depth.get(id), true).z = zoneOf(id);
  const chains = new Map();
  for (const l of links) {
    const [a, b] = back.has(l.id) ? [l.to, l.from] : [l.from, l.to], ch = [a];
    // A long cable's lanes run outside the rack when it enters or leaves it.
    const za = zoneOf(a), zb = zoneOf(b), z = za === zb ? za : za === 1 ? zb : zb === 1 ? za : zb;
    for (let r = V.get(a).rank + 1; r < V.get(b).rank; r++) { const d = add(`~${l.id}~${r}`, r, false); d.z = z; ch.push(d.id); }
    ch.push(b);
    for (let i = 1; i < ch.length; i++) { V.get(ch[i - 1]).outs.push(ch[i]); V.get(ch[i]).ins.push(ch[i - 1]); }
    chains.set(l.id, ch);
  }
  for (const [id, S] of strips) for (const side of ['in', 'out']) for (const p of S[side]) for (const r of p.recs) {
    const ch = r.shown && chains.get(r.l.id); if (!ch) continue;
    const nb = ch[0] === id ? ch[1] : ch.at(-2), cs = LR ? box.get(id).h : NW;
    pofs.set(id + '|' + nb, p.c - cs / 2);
  }
  const pof = (x, v) => pofs.get(x + '|' + v) || 0;
  const ranks = Array.from({ length: nrank }, () => []);
  for (const v of V.values()) ranks[v.rank].push(v);
  ranks[0].sort((a, b) => (a.real && isHead(b.id)) - (b.real && isHead(a.id)));

  // Groups: devices of the same kind and place (cameras, access points, USB radios) and items on the same shelf
  // stay next to each other in a rank and move as one block. A lane is never a group.
  const gk = new Map(), glabel = new Map();
  const OFFG = { camera: 'Cameras', radio: 'USB radios', drive: 'External drives', bridge: 'Bridges / hubs', hub: 'USB hubs',
    device: 'Devices', modem: 'Modems', outlet: 'Outlets', ups: 'UPSes', router: 'Routers',
    pc: 'Computers', laptop: 'Laptops', console: 'Game consoles', tv: 'TVs', streamer: 'Streaming boxes', nas: 'NAS', printer: 'Printers', speaker: 'Speakers' };
  for (const v of V.values()) {
    if (!v.real) { gk.set(v.id, v.id); continue; }
    const n = N.get(v.id); let k, lab;
    if (n.kind === 'off') {
      const away = n.ref.where === 'away';
      k = `off:${n.ref.kind}:${away ? 'away' : 'near'}`;
      lab = n.ref.kind === 'router' && away ? 'Access points' : OFFG[n.ref.kind] || 'Devices';
    } else if (n.kind === 'content') { k = 'in:' + n.unit.id; lab = n.unit.name || TYPES[n.unit.type]?.label || 'Shelf'; }
    else { k = 'item:' + n.ref.type; lab = TYPES[n.ref.type]?.label || 'Units'; }
    gk.set(v.id, k); glabel.set(k, lab);
  }
  const groupSort = (list, b) => {
    const gm = new Map();
    for (const v of list) { const k = gk.get(v.id), g = gm.get(k) || [0, 0]; g[0] += b.get(v); g[1]++; gm.set(k, g); }
    const m = v => { const g = gm.get(gk.get(v.id)); return g[0] / g[1]; };
    list.sort((x, y) => x.z - y.z || m(x) - m(y) || (gk.get(x.id) < gk.get(y.id) ? -1 : gk.get(x.id) > gk.get(y.id) ? 1 : 0) || b.get(x) - b.get(y));
  };

  // Order each rank by barycenter of its neighbours' positions, sweeping both ways; groups by their mean.
  const idx = new Map(), reindex = r => ranks[r].forEach((v, i) => idx.set(v.id, i));
  ranks.forEach((_, r) => reindex(r));
  groupSort(ranks[0], new Map(ranks[0].map(v => [v, idx.get(v.id) - (v.real && isHead(v.id) ? 1e3 : 0)]))); reindex(0);
  const bary = (v, ns) => (ns.length ? ns.reduce((a, x) => a + idx.get(x) + (pof(x, v.id) / (LR ? box.get(x)?.h || 1 : NW)) * 0.9, 0) / ns.length : idx.get(v.id));
  for (let it = 0; it < 8; it++) {
    const down = it % 2 === 0;
    for (let k = 1; k < nrank; k++) {
      const r = down ? k : nrank - 1 - k, b = new Map(ranks[r].map(v => [v, bary(v, down ? v.ins : v.outs)]));
      groupSort(ranks[r], b);
      reindex(r);
    }
  }

  // Then swap neighbouring blocks (a group moves whole) whenever that removes crossings.
  const crossBetween = r => {
    if (r < 0 || r >= nrank - 1) return 0;
    const segs = [];
    for (const v of ranks[r]) for (const o of v.outs) if (V.get(o).rank === r + 1) segs.push([idx.get(v.id), idx.get(o)]);
    let c = 0;
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++)
      if ((segs[i][0] - segs[j][0]) * (segs[i][1] - segs[j][1]) < 0) c++;
    return c;
  };
  const runs = list => { const out = []; for (const v of list) { const l = out.at(-1); if (l && v.real && gk.get(l[0].id) === gk.get(v.id)) l.push(v); else out.push([v]); } return out; };
  for (let pass = 0; pass < 6; pass++) {
    let better = false;
    for (let r = 0; r < nrank; r++) {
      let rs = runs(ranks[r]);
      for (let i = 0; i + 1 < rs.length; i++) {
        if (rs[i][0].z !== rs[i + 1][0].z) continue; // zones keep their order
        if (r === 0 && (rs[i].some(v => v.real && isHead(v.id)) !== rs[i + 1].some(v => v.real && isHead(v.id)))) continue;
        const before = crossBetween(r - 1) + crossBetween(r);
        const sw = [...rs]; [sw[i], sw[i + 1]] = [sw[i + 1], sw[i]];
        ranks[r] = sw.flat(); reindex(r);
        if (crossBetween(r - 1) + crossBetween(r) < before) { rs = sw; better = true; } else { ranks[r] = rs.flat(); reindex(r); }
      }
    }
    if (!better) break;
  }
  let crossings = 0; for (let r = 0; r < nrank - 1; r++) crossings += crossBetween(r);

  // Cross-axis positions: pull each block toward its neighbours, keeping order and spacing.
  const FP = 10, GIN = LR ? 10 : 12; // frame padding, gap inside a group
  const gap = (a, b) => (a.real && b.real ? GY + (LR ? 0 : 6) : a.real || b.real ? 14 : 9);
  const blocksOf = list => {
    const out = [];
    for (const v of list) {
      const last = out.at(-1);
      if (last && v.real && last.key === gk.get(v.id)) { last.offs.push(last.cs + GIN); last.cs += GIN + v.cs; last.vs.push(v); }
      else out.push({ key: gk.get(v.id), vs: [v], offs: [0], cs: v.cs });
    }
    for (const bl of out) bl.grp = bl.vs.length > 1;
    return out;
  };
  const bgap = (a, b) => gap(a.vs.at(-1), b.vs[0]) + (a.grp ? FP : 0) + (b.grp ? FP + (LR ? 8 : 0) : 0);
  const cpos = new Map(), mid = v => cpos.get(v.id) + v.cs / 2;
  const placeOne = (list, want) => {
    const bl = blocksOf(list), n = bl.length, f = [], bk = [], res = [];
    const w = bl.map(B => B.vs.reduce((a, v, i) => a + want.get(v) - B.offs[i], 0) / B.vs.length);
    for (let i = 0; i < n; i++) f[i] = i ? Math.max(w[i], f[i - 1] + bl[i - 1].cs + bgap(bl[i - 1], bl[i])) : w[i];
    for (let i = n - 1; i >= 0; i--) bk[i] = i < n - 1 ? Math.min(w[i], bk[i + 1] - bl[i].cs - bgap(bl[i], bl[i + 1])) : w[i];
    for (let i = 0; i < n; i++) { const m = (f[i] + bk[i]) / 2; res[i] = i ? Math.max(m, res[i - 1] + bl[i - 1].cs + bgap(bl[i - 1], bl[i])) : m; }
    bl.forEach((B, i) => B.vs.forEach((v, j) => cpos.set(v.id, res[i] + B.offs[j])));
  };
  const place = (list, want) => { for (const z of [0, 1, 2]) { const sub = list.filter(v => v.z === z); if (sub.length) placeOne(sub, want); } };
  // Stack the zones as bands: each band moves as a whole so it starts BAND past the end of the one before.
  const BAND = 44, bandExt = [];
  const normBands = () => {
    const ext = [0, 1, 2].map(() => [Infinity, -Infinity]);
    for (const list of ranks) for (const z of [0, 1, 2]) for (const B of blocksOf(list.filter(v => v.z === z))) {
      const a = B.vs[0], b = B.vs.at(-1), p = B.grp ? FP : 0;
      ext[z][0] = Math.min(ext[z][0], cpos.get(a.id) - p - (B.grp && LR ? 8 : 0)); ext[z][1] = Math.max(ext[z][1], cpos.get(b.id) + b.cs + p);
    }
    let at = null;
    for (const z of [0, 1, 2]) {
      bandExt[z] = null; if (ext[z][0] === Infinity) continue;
      const d = at === null ? 0 : at + BAND - ext[z][0];
      for (const v of V.values()) if (v.z === z) cpos.set(v.id, cpos.get(v.id) + d);
      bandExt[z] = [ext[z][0] + d, ext[z][1] + d]; at = bandExt[z][1];
    }
  };
  for (const list of ranks) place(list, new Map(list.map(v => [v, 0])));
  normBands();
  for (let it = 0; it < 10; it++) {
    const down = it % 2 === 0;
    for (let k = 0; k < nrank; k++) {
      const list = ranks[down ? k : nrank - 1 - k];
      const want = new Map(list.map(v => {
        const ns = [...v.ins, ...v.outs].map(x => V.get(x));
        return [v, ns.length ? ns.reduce((a, x) => a + mid(x) + pof(x.id, v.id), 0) / ns.length - v.cs / 2 : cpos.get(v.id)];
      }));
      place(list, want);
    }
    normBands();
  }
  // Straighten long cables: slide each lane toward its chain's average, within the room its neighbours leave.
  const inGrp = new Set();
  for (const list of ranks) for (const B of blocksOf(list)) if (B.grp) for (const v of B.vs) inGrp.add(v.id);
  const room = (a, b) => gap(a, b) + (inGrp.has(a.id) || inGrp.has(b.id) ? FP + (LR ? 8 : 0) : 0);
  for (let pass = 0; pass < 3; pass++) for (const ch of chains.values()) {
    const ds = ch.slice(1, -1).map(id => V.get(id)); if (!ds.length) continue;
    const ends = [V.get(ch[0]), V.get(ch.at(-1))].map(mid);
    const t = (ds.reduce((a, v) => a + cpos.get(v.id), 0) + ends[0] + ends[1]) / (ds.length + 2);
    for (const v of ds) {
      const list = ranks[v.rank], i = idx.get(v.id), a = list[i - 1]?.z === v.z ? list[i - 1] : null, b = list[i + 1]?.z === v.z ? list[i + 1] : null;
      const lo = a ? cpos.get(a.id) + a.cs + room(a, v) : -Infinity, hi = b ? cpos.get(b.id) - room(v, b) : Infinity;
      if (lo <= hi) cpos.set(v.id, Math.min(hi, Math.max(lo, t)));
    }
  }
  normBands();
  const bands = bandExt.map((e, z) => e && { z, c0: e[0] - 14, c1: e[1] + 14 }).filter(Boolean), banded = bands.length > 1;
  const frames = [];
  for (const list of ranks) for (const B of blocksOf(list)) if (B.grp && B.vs.every(v => v.real))
    frames.push({ key: B.key, vs: B.vs, c0: cpos.get(B.vs[0].id) - FP, c1: cpos.get(B.vs.at(-1).id) + B.vs.at(-1).cs + FP });
  let cmin = Infinity, cmax = -Infinity;
  for (const v of V.values()) { cmin = Math.min(cmin, cpos.get(v.id)); cmax = Math.max(cmax, cpos.get(v.id) + v.cs); }
  for (const f of frames) { cmin = Math.min(cmin, f.c0 - (LR ? 8 : 0)); cmax = Math.max(cmax, f.c1); }
  if (banded) for (const b of bands) { cmin = Math.min(cmin, b.c0); cmax = Math.max(cmax, b.c1); }

  // Main-axis positions: each rank as thick as its biggest box.
  const thick = ranks.map(list => Math.max(0, ...list.map(v => v.ms))), rstart = [];
  // Left to right, a gap with a pill in it (just before the device it feeds) gets room for the pill.
  const pillGap = new Set();
  if (LR) for (const l of links) if (edgeStyle(l, outletBackup(N.get(l.from), l.fp)).pill) pillGap.add(V.get(chains.get(l.id).at(-1)).rank - 1);
  // Gaps widen with the number of cables crossing them, so busy gaps don't turn into knots.
  const GB = LR ? GX : 56, gapAfter = r => { const n = ranks[r].reduce((a, v) => a + v.outs.length, 0); return Math.max(pillGap.has(r) ? 110 : 0, Math.min(GB * 2.2, GB + Math.max(0, n - 3) * 6)); };
  thick.reduce((m, t, r) => { rstart[r] = m; return m + t + gapAfter(r); }, 0);
  const mainLen = rstart[nrank - 1] + thick[nrank - 1];
  const LBL = banded && LR ? 30 : 0; // room for the zone labels on the left
  const P0 = LR ? PADX + LBL : PADT, Q0 = LR ? PADT : PADX;
  // (main, cross) -> [x, y]
  const xy = (m, c) => (LR ? [P0 + m, Q0 + c - cmin] : [Q0 + c - cmin, P0 + m]);
  const mstart = v => rstart[v.rank] + (thick[v.rank] - v.ms) / 2;
  for (const v of V.values()) if (v.real) { const b = box.get(v.id), [x, y] = xy(mstart(v), cpos.get(v.id)); b.x = x; b.y = y; }
  const W = LR ? PADX * 2 + LBL + mainLen : PADX * 2 + (cmax - cmin), H = LR ? cmax - cmin : mainLen;

  // Anchors: spread along a box's out side (right/bottom) and in side (left/top), ordered by where the cable goes.
  const anc = new Map(), mg = LR ? 10 : 16;
  for (const v of V.values()) if (v.real) {
    for (const side of ['out', 'in']) {
      const ends = [];
      for (const [lid, ch] of chains) {
        const i = ch.indexOf(v.id); if (i < 0) continue;
        if (side === 'out' && i === 0) ends.push([lid, ch[1]]);
        if (side === 'in' && i === ch.length - 1) ends.push([lid, ch[ch.length - 2]]);
      }
      ends.sort((p, q) => mid(V.get(p[1])) - mid(V.get(q[1])));
      ends.forEach(([lid], i) => {
        const c = cpos.get(v.id) + mg + ((v.cs - 2 * mg) * (i + 1)) / (ends.length + 1);
        anc.set(lid + side, [side === 'out' ? mstart(v) + v.ms : mstart(v), c]);
      });
    }
  }

  // Cables on a port strip leave from their own pill.
  for (const [id, S] of strips) {
    const v = V.get(id); if (!v) continue;
    for (const side of ['in', 'out']) for (const p of S[side]) for (const r of p.recs) if (r.shown && chains.has(r.l.id))
      anc.set(r.l.id + side, [side === 'out' ? mstart(v) + v.ms + 6 : mstart(v) - 6, cpos.get(id) + p.c]);
  }
  // Zone bands, drawn under everything.
  const ZN = ['To the rack', 'In the rack', 'Off the rack'];
  const bandSvg = banded ? bands.map(b => {
    const [x0, y0] = xy(-LBL - 12 + (LR ? 4 : 0) - (LR ? 0 : 30), b.c0), [x1, y1] = xy(mainLen + 12, b.c1);
    const lx = LR ? x0 + 17 : x0 + 12, ly = LR ? (y0 + y1) / 2 : y0 + 18;
    return `<g class="wband z${b.z}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="14"/><text x="${lx}" y="${ly}"${LR ? ` transform="rotate(-90 ${lx} ${ly})" text-anchor="middle"` : ''}>${ZN[b.z]}</text></g>`;
  }).join('') : '';
  // Focus: the selected unit (and what sits behind it) plus everything one cable away.
  const focus = new Set(), hot = new Set();
  if (sel) {
    for (const id of ids) if (owner(N.get(id)) === sel) focus.add(id);
    if (focus.size) for (const l of links) if (focus.has(l.from) || focus.has(l.to)) { hot.add(l.id); focus.add(l.from); focus.add(l.to); }
  }
  const dim = sel && focus.size;

  // Cables: out anchor, straight through each lane, in anchor; curves between ranks leave along the main axis.
  const frl = [];
  const fr = frames.map(f => {
    const m0 = Math.min(...f.vs.map(mstart)) - FP, m1 = Math.max(...f.vs.map(v => mstart(v) + v.ms)) + FP;
    const [x0, y0] = xy(m0, f.c0), [x1, y1] = xy(m1, f.c1), lab = `${glabel.get(f.key)} · ${f.vs.length}`;
    const off = dim && !f.vs.some(v => focus.has(v.id));
    frl.push(`<g class="wgrp${off ? ' dim' : ''}"><rect class="wgl" x="${x0 + 8}" y="${y0 - 8}" width="${lab.length * 6.1 + 12}" height="16" rx="5"/><text x="${x0 + 14}" y="${y0 + 3.5}">${esc(lab)}</text></g>`);
    return `<g class="wgrp${off ? ' dim' : ''}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="10"/></g>`;
  });
  const edges = [], pills = [];
  const curve = (a, b, t = 0.72) => {
    const dm = Math.max(18, (b[0] - a[0]) / 2), [x1, y1] = xy(a[0], a[1]), [x2, y2] = xy(b[0], b[1]);
    const [c1, c2] = LR ? [[x1 + dm, y1], [x2 - dm, y2]] : [[x1, y1 + dm], [x2, y2 - dm]];
    const u = 1 - t, bz = (p, q, r, s2) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s2;
    return { s: `C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${x2} ${y2}`, m: [bz(x1, c1[0], c2[0], x2), bz(y1, c1[1], c2[1], y2)] }; // pill near the device it feeds
  };
  for (const l of links) {
    const ch = chains.get(l.id), st = edgeStyle(l, outletBackup(N.get(l.from), l.fp)), pts = [anc.get(l.id + 'out')];
    for (const id of ch.slice(1, -1)) { const v = V.get(id), c = cpos.get(id); pts.push([rstart[v.rank], c], [rstart[v.rank] + thick[v.rank], c]); }
    pts.push(anc.get(l.id + 'in'));
    const [sx, sy] = xy(...pts[0]); let d = `M${sx} ${sy}`, pm = null;
    for (let i = 1; i < pts.length; i++) {
      if (i % 2 === 0) { const [x, y] = xy(...pts[i]); d += `L${x} ${y}`; continue; } // through a lane
      // Across a gap; the pill sits on the last one, near the device it feeds when there's room (left-to-right
      // pills are wide, so in a short gap it stays in the middle, clear of the box).
      const room = pts[i][0] - pts[i - 1][0], pw = st.pill ? st.pill.length * 6.2 + 12 : 0;
      const cv = curve(pts[i - 1], pts[i], LR && room < pw * 2 + 40 ? 0.5 : 0.72); d += cv.s; pm = cv.m;
    }
    const tip = `${N.get(l.from).name}${l.fp ? ' · ' + l.fp : ''} → ${N.get(l.to).name}${l.tp ? ' · ' + l.tp : ''}${l.planned ? ' (planned)' : ''}`;
    const cls = `we${dim ? (hot.has(l.id) ? ' hot' : ' dim') : ''}`;
    edges.push(`<path class="${cls}" d="${d}" stroke="${st.color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}><title>${esc(tip)}</title></path>`);
    if (st.pill && pm) {
      const pw = st.pill.length * 6.2 + 12;
      pills.push(`<g class="wpill${dim && !hot.has(l.id) ? ' dim' : ''}" transform="translate(${pm[0] - pw / 2} ${pm[1] - 8})"><rect width="${pw}" height="16" rx="8" fill="${st.pillColor}"/><text x="${pw / 2}" y="11.5">${st.pill}</text></g>`);
    }
  }

  const boxes = [];
  for (const id of ids) {
    const b = box.get(id), n = b.n, ws = warn.get(id), isSel = owner(n) === sel;
    const cls = `wn${isSel ? ' sel' : ''}${ws ? ' bad' : ''}${dim && !focus.has(id) ? ' dim' : ''}`;
    let y = 18, inner = `<rect class="wbox" width="${b.w}" height="${b.h}" rx="7"/><rect width="4" height="${b.h - 2}" x="1" y="1" rx="2" fill="${n.tint}"/>`;
    inner += `<svg x="10" y="7" width="16" height="16" viewBox="0 0 24 24" class="wic" style="color:${n.tint}"><path d="${n.icon}"/></svg>`;
    inner += `<text class="wname" x="31" y="${y}">${esc(n.name)}</text>`;
    if (ws) inner += `<svg x="${b.w - 22}" y="6" width="15" height="15" viewBox="0 0 24 24" class="wwarn"><path d="M12 3 2 21h20zM12 10v5M12 18h.01"/></svg>`;
    if (b.sub) { y += 13; inner += `<text class="wsub" x="31" y="${y}">${esc(b.sub)}</text>`; }
    y += 7;
    for (const [k, t] of b.bs) {
      const s = cut(t, 30), pw = Math.min(b.w - 20, s.length * 6 + 14);
      inner += `<g class="wb ${k}" transform="translate(10 ${y})"><rect width="${pw}" height="${LINE}" rx="4"/><text x="7" y="11">${esc(s)}</text></g>`;
      y += LINE + 3;
    }
    const S = strips.get(id);
    if (S) for (const side of ['in', 'out']) for (const p of S[side]) {
      const r = p.recs.find(x => x.shown) || p.recs[0], st = r && edgeStyle(r.l), t = 9;
      const [px, py, pw, ph] = LR ? [side === 'in' ? -6 : b.w - 3, p.c - p.pl / 2, t, p.pl] : [p.c - p.pl / 2, side === 'in' ? -6 : b.h - 3, p.pl, t];
      const who = p.recs.map(x => { const o = x.l.from === id ? x.l.to : x.l.from; return N.get(o).name; }).join(', ');
      const ttl = `${p.label}${p.ups ? (p.ups === 'battery' ? ' · battery' : ' · surge only') : ''}: ${who || 'free'}`;
      inner += `<g class="wport${r ? ' used' : ''}${r && !r.shown ? ' hid' : ''}${p.loose ? ' loose' : ''}${p.ups ? ' ' + p.ups : ''}"><title>${esc(ttl)}</title><rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="2.5"${r ? ` style="fill:${st.color}"` : ''}/>${!LR && p.pl >= 11 && p.num ? `<text x="${p.c}" y="${py + 7}">${p.num}</text>` : ''}</g>`;
    }
    const title = [n.name, ...b.bs.map(x => x[1]), ...(ws || [])].join('\n');
    boxes.push(`<g class="${cls}" data-id="${esc(owner(n))}" transform="translate(${b.x} ${b.y})" role="button" tabindex="0"><title>${esc(title)}</title>${inner}</g>`);
  }

  el.innerHTML = `<svg class="wsvg" data-crossings="${crossings}" data-dir="${LR ? 'lr' : 'tb'}" role="img" aria-label="Wiring diagram">
    <g class="wview">${bandSvg}${fr.join('')}<g class="wedges">${edges.join('')}</g>${frl.join('')}${pills.join('')}${boxes.join('')}</g></svg>`;
  el._size = [W, H + PADT + PADB];
  panZoom(el); applyView(el);
  const svg = el.firstElementChild;
  // Trim names and subtitles that would run past their box (measured, so it holds for any font).
  for (const t of svg.querySelectorAll('.wname,.wsub')) {
    const max = NW - 31 - (t.closest('.wn').querySelector('.wwarn') ? 26 : 8);
    let s = t.textContent;
    if (t.getComputedTextLength() <= max) continue;
    while (s.length > 3 && t.getComputedTextLength() > max) { s = s.slice(0, -1); t.textContent = s.trimEnd() + '…'; }
  }
  svg.onclick = e => { const g = e.target.closest('.wn'); onPick(g ? g.dataset.id : null); };
  svg.onkeydown = e => { const g = e.target.closest('.wn'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(g.dataset.id); } };
}

// ---- pan and zoom, like the 3D view: scroll or pinch to zoom, drag to move, double-click to fit ----
// The view lives on the panel element (el._v = { x, y, k }), so it survives re-renders; null means "fit".
const clampK = k => Math.min(4, Math.max(0.15, k));
function fitView(el) {
  const [W, H] = el._size || [1, 1], cw = el.clientWidth, ch = el.clientHeight;
  if (!cw || !ch) return { x: 0, y: 0, k: 1 };
  const k = clampK(Math.min(1, (cw - 16) / W, (ch - 16) / H));
  return { x: (cw - W * k) / 2, y: Math.max(0, (ch - H * k) / 2), k };
}
const view = el => el._v || fitView(el);
function applyView(el) {
  const g = el.querySelector('.wview'); if (!g) return;
  const v = view(el); g.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`);
}
function zoomAt(el, mx, my, f) {
  const v = view(el), k = clampK(v.k * f);
  el._v = { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }; applyView(el);
}
// Buttons: 'in', 'out' (around the middle) or 'fit'.
export function zoomWiring(el, how) {
  if (how === 'fit') { el._v = null; applyView(el); return; }
  zoomAt(el, el.clientWidth / 2, el.clientHeight / 2, how === 'in' ? 1.25 : 0.8);
}
// Forget the pan and zoom, so the next render fits the diagram.
export function resetWiringView(el) { el._v = null; }
function panZoom(el) {
  if (el._pz) return; el._pz = true;
  const ptrs = new Map(); let base = null, moved = false;
  const at = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const rebase = () => { base = { v: { ...view(el) }, pts: new Map(ptrs) }; };
  el.addEventListener('pointerdown', e => {
    if (el.classList.contains('tmode')) return; // tree view scrolls instead
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ptrs.set(e.pointerId, at(e)); rebase(); if (ptrs.size === 1) moved = false;
  });
  el.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, at(e));
    const ids = [...ptrs.keys()], b = base.v;
    if (ids.length === 1) {
      const [sx, sy] = base.pts.get(ids[0]), [x, y] = ptrs.get(ids[0]);
      if (!moved && Math.hypot(x - sx, y - sy) < 5) return; // still a click
      if (!moved) { moved = true; el.setPointerCapture(e.pointerId); el.classList.add('panning'); }
      el._v = { k: b.k, x: b.x + x - sx, y: b.y + y - sy };
    } else {
      const [a0, b0] = ids.slice(0, 2).map(i => base.pts.get(i)), [a1, b1] = ids.slice(0, 2).map(i => ptrs.get(i));
      const d0 = Math.hypot(a0[0] - b0[0], a0[1] - b0[1]) || 1, d1 = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]);
      const m0 = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2], m1 = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
      const k = clampK(b.k * (d1 / d0));
      el._v = { k, x: m1[0] - ((m0[0] - b.x) / b.k) * k, y: m1[1] - ((m0[1] - b.y) / b.k) * k }; moved = true;
    }
    applyView(el);
  });
  const up = e => { if (!ptrs.delete(e.pointerId)) return; rebase(); if (!ptrs.size) el.classList.remove('panning'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  // A drag isn't a click: don't select or clear the selection after panning.
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  el.addEventListener('wheel', e => {
    if (el.classList.contains('tmode')) return;
    e.preventDefault();
    const [mx, my] = at(e), dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(el, mx, my, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
  el.addEventListener('dblclick', e => { if (!el.classList.contains('tmode') && !e.target.closest('.wn')) zoomWiring(el, 'fit'); });
  new ResizeObserver(() => { if (!el._v) applyView(el); }).observe(el);
}

// Key: what each line means in the current view, listing only what this rack uses under the current filter.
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
    for (const k of order) if (have.has(k)) {
      const st = edgeStyle({ kind: k === 'poe' || k === 'eth' ? 'eth' : k.startsWith('usb') ? 'usb' : k, poe: k === 'poe', bus: k !== 'usbd' });
      const label = { power: 'Power', poe: 'Ethernet', eth: 'Ethernet', usbp: 'USB', usbd: 'USB, data only', video: 'HDMI / DP', other: 'Other' }[k];
      row(k, swatch(st.color, st.width, st.dash), label + (st.pill ? ' ' + pill(st.pill, st.color) : ''));
    }
    for (const k of ['battery', 'surge']) if (shown.some(l => l.kind === 'power' && outletBackup(N.get(l.from), l.fp) === k))
      row('ups-' + k, swatch(C.power), (k === 'battery' ? 'UPS battery outlet' : 'UPS surge-only outlet') + ' ' + pill(...BACKUP[k]));
    if (shown.some(l => l.planned)) row('planned', swatch('currentColor', 2, '7 5'), 'Planned (not bought yet)');
    if (build.items.some(i => ['network', 'patch', 'power', 'ups'].includes(i.type)) || (build.off || []).some(o => ['router', 'modem', 'ups', 'outlet', 'hub'].includes(o.kind)))
      row('ports', '<i class="lgport"><b class="u"></b><b></b><b></b></i>', 'Ports: filled = in use (cable colour), hollow = free');
  } else {
    if (filter === 'off') { el.hidden = true; return; }
    const shown = links.filter(l => (filter === 'power' ? isPower(l) : filter === 'data' ? l.kind !== 'power' : true));
    for (const k of Object.keys(KINDS)) for (const l of shown) if (l.kind === k) {
      const c = linkColor(l), custom = l.color && l.color !== KINDS[k].color;
      row(k + c, swatch(c, 4), KINDS[k].label + (k === 'eth' && l.poe && !custom ? ' (incl. PoE)' : '') + (custom ? ' · custom colour' : ''));
    }
    if (shown.some(l => l.planned)) row('planned', swatch('currentColor', 4, '', 0.42), 'Planned (faded)');
    const plugs = new Set(shown.map(l => plugOf(l, N)).filter(Boolean));
    if (plugs.has('brick')) row('brick', '<i class="lgb" style="background:#3a3d43"></i>', 'Power brick');
    if (plugs.has('charger')) row('charger', '<i class="lgb" style="background:#e4e4e0"></i>', 'USB charger');
  }
  el.hidden = !rows.length;
  el.querySelector('ul').innerHTML = rows.join('');
}
