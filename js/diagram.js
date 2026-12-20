// 2D wiring diagram: every wired device as a box, columns by depth along the cables (wall and modem on the
// left), each column ordered by barycenter, cables drawn as bezier curves styled by kind.
import { nodes, feeds, supplyOf, powerTree, wiringWarnings, owner, carries, OFF } from './wiring.js';
import { num } from './model.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NW = 184, GX = 72, GY = 14, PADX = 24, PADT = 60, PADB = 24, LINE = 15;
const C = { power: '#e8833a', poe: '#1fc8b0', eth: '#2f7fe0', usb: '#9b6bd6', video: '#8a9199', other: '#b5bac1' };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const fmtW = w => `${Math.round(w * 10) / 10} W`;

// How a cable is drawn: colour, width, dash and an optional pill.
function edgeStyle(l) {
  let color = C[l.kind] || C.other, width = 2, dash = '', pill = '';
  if (l.kind === 'eth' && l.poe) { color = C.poe; width = 3.2; pill = 'PoE'; }
  if (l.kind === 'usb' && l.bus !== false) pill = 'USB power';
  if (l.kind === 'video' || (l.kind === 'usb' && l.bus === false)) dash = '1.5 4.5';
  if (l.planned) dash = '7 5';
  return { color, width, dash, pill };
}

const inFilter = (l, f) => (f === 'power' ? carries(l) : f === 'data' ? l.kind !== 'power' : true);

// How a device gets its power: one badge, plus a load badge for devices that hand power out.
function badges(n, F, T, N) {
  const out = [], l = F.get(n.id);
  if (n.kind === 'off' && n.ref.kind === 'outlet') out.push(['src', 'Source']);
  else if (l?.kind === 'power') {
    const psu = n.psu === 'brick' ? 'Brick' : n.psu === 'charger' ? 'Charger' : '';
    out.push(['pw', [psu, l.fp || 'Outlet'].filter(Boolean).join(' · ')]);
  } else if (l?.kind === 'eth') out.push(['poe', l.fp ? `PoE · ${l.fp}` : 'PoE']);
  else if (l?.kind === 'usb') out.push(['usb', l.fp ? `USB power · ${l.fp}` : 'USB power']);
  else if (n.watts > 0) out.push(['none', 'No power cable']);
  else out.push(['unk', 'No power listed']);
  // Supply: outlets and watts used out of what it offers.
  const s = supplyOf(n), ks = T.kids.get(n.id) || [];
  const mains = ks.filter(k => k.kind === 'power'), poe = ks.filter(k => k.kind === 'eth');
  const sum = ls => ls.reduce((a, k) => a + (T.draw.get(k.to) || 0), 0);
  if (s.outlets || s.maxW) {
    const w = sum(mains), over = (s.outlets && mains.length > s.outlets) || (s.maxW && w > s.maxW);
    const parts = [s.outlets ? `${mains.length}/${s.outlets} outlets` : `${mains.length} plugs`, s.maxW ? `${fmtW(w)} of ${s.maxW} W` : w ? fmtW(w) : ''];
    out.push([over ? 'over' : 'sup', parts.filter(Boolean).join(' · ')]);
  }
  if (s.poeW || s.poePorts) {
    const w = sum(poe), over = (s.poePorts && poe.length > s.poePorts) || (s.poeW && w > s.poeW);
    const parts = [`PoE ${poe.length}${s.poePorts ? '/' + s.poePorts : ''}`, s.poeW ? `${fmtW(w)} of ${s.poeW} W` : ''];
    out.push([over ? 'over' : 'sup', parts.filter(Boolean).join(' · ')]);
  }
  return out;
}

export function renderWiring(el, build, { sel = null, filter = 'all', onPick = () => {} } = {}) {
  const N = nodes(build), F = feeds(build), T = powerTree(build);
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
  const ncol = Math.max(...depth.values()) + 1, cols = Array.from({ length: ncol }, () => []);
  for (const id of topo) cols[depth.get(id)].push(id);
  cols[0].sort((a, b) => isHead(b) - isHead(a));

  // Barycenter sweeps: order each column by the average position of its neighbours.
  const pos = new Map(), setPos = () => cols.forEach(c => c.forEach((id, i) => pos.set(id, i)));
  setPos();
  const bary = (id, side) => {
    const ns = side === 'in' ? inc.get(id).map(l => l.from) : out.get(id).map(l => l.to);
    return ns.length ? ns.reduce((a, x) => a + pos.get(x), 0) / ns.length : pos.get(id);
  };
  for (let it = 0; it < 6; it++) {
    const down = it % 2 === 0, seq = down ? cols.map((_, i) => i).slice(1) : cols.map((_, i) => i).reverse().slice(1);
    for (const c of seq) {
      const b = new Map(cols[c].map(id => [id, bary(id, down ? 'in' : 'out')]));
      cols[c].sort((x, y) => b.get(x) - b.get(y) || (isHead(y) - isHead(x)));
      cols[c].forEach((id, i) => pos.set(id, i));
    }
  }

  // Boxes: name, subtitle, badges. Height grows with badge rows.
  const box = new Map();
  for (const id of ids) {
    const n = N.get(id), bs = badges(n, F, T, N);
    const sub = n.kind === 'content' ? `in ${n.unit.name || 'unit'}` : n.kind === 'off' ? (OFF[n.ref.kind]?.label || 'Off rack') : '';
    const h = 26 + (sub ? 13 : 0) + bs.length * (LINE + 3) + 4;
    box.set(id, { n, bs, sub, h, w: NW });
  }
  const colH = cols.map(c => c.reduce((a, id) => a + box.get(id).h, 0) + GY * Math.max(0, c.length - 1));
  const H = Math.max(...colH), W = PADX * 2 + ncol * NW + (ncol - 1) * GX;
  cols.forEach((c, ci) => {
    let y = PADT + (H - colH[ci]) / 2;
    for (const id of c) { const b = box.get(id); b.x = PADX + ci * (NW + GX); b.y = y; y += b.h + GY; }
  });

  // Anchors: spread along each box's right (out) and left (in) edge, ordered by the far end's height.
  const anc = new Map();
  for (const id of ids) {
    const b = box.get(id);
    for (const [side, ls, far] of [['out', out.get(id), l => l.to], ['in', inc.get(id), l => l.from]]) {
      const sorted = [...ls].sort((p, q) => { const a = box.get(far(p)), z = box.get(far(q)); return a.y + a.h / 2 - (z.y + z.h / 2); });
      sorted.forEach((l, i) => {
        const y = b.y + 10 + ((b.h - 20) * (i + 1)) / (sorted.length + 1);
        anc.set(l.id + side, [side === 'out' ? b.x + b.w : b.x, y]);
      });
    }
  }

  // Focus: the selected unit (and what sits behind it) plus everything one cable away.
  const focus = new Set(), hot = new Set();
  if (sel) {
    for (const id of ids) if (owner(N.get(id)) === sel) focus.add(id);
    if (focus.size) for (const l of links) if (focus.has(l.from) || focus.has(l.to)) { hot.add(l.id); focus.add(l.from); focus.add(l.to); }
  }
  const dim = sel && focus.size;

  const edges = [], pills = [];
  for (const l of links) {
    const [x1, y1] = anc.get(l.id + 'out'), [x2, y2] = anc.get(l.id + 'in'), st = edgeStyle(l);
    const dx = Math.max(46, Math.abs(x2 - x1) / 2), c1 = x1 + dx, c2 = x2 - dx;
    const d = `M${x1} ${y1}C${c1} ${y1} ${c2} ${y2} ${x2} ${y2}`;
    const tip = `${N.get(l.from).name}${l.fp ? ' · ' + l.fp : ''} → ${N.get(l.to).name}${l.tp ? ' · ' + l.tp : ''}${l.planned ? ' (planned)' : ''}`;
    const cls = `we${dim ? (hot.has(l.id) ? ' hot' : ' dim') : ''}`;
    edges.push(`<path class="${cls}" d="${d}" stroke="${st.color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}><title>${esc(tip)}</title></path>`);
    if (st.pill) {
      const mx = (x1 + 3 * c1 + 3 * c2 + x2) / 8, my = (y1 + 3 * y1 + 3 * y2 + y2) / 8, pw = st.pill.length * 6.2 + 12;
      pills.push(`<g class="wpill${dim && !hot.has(l.id) ? ' dim' : ''}" transform="translate(${mx - pw / 2} ${my - 8})"><rect width="${pw}" height="16" rx="8" fill="${st.color}"/><text x="${pw / 2}" y="11.5">${st.pill}</text></g>`);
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
    const title = [n.name, ...b.bs.map(x => x[1]), ...(ws || [])].join('\n');
    boxes.push(`<g class="${cls}" data-id="${esc(owner(n))}" transform="translate(${b.x} ${b.y})" role="button" tabindex="0"><title>${esc(title)}</title>${inner}</g>`);
  }

  el.innerHTML = `<svg class="wsvg" style="width:100%;max-width:${W}px;min-width:${Math.round(W * 0.9)}px" viewBox="0 0 ${W} ${H + PADT + PADB}" role="img" aria-label="Wiring diagram">
    <g class="wedges">${edges.join('')}</g>${pills.join('')}${boxes.join('')}</svg>`;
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
