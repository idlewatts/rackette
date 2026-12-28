// Three.js view of the rack. Rebuilt from the build on each change; cheap at rack scale.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { U, GAP, PANEL_W, INNER_W, HOLE_X, FRAMES, DRIVES, TYPES, CABLE_COLORS, cablePlan, driveLayout, contentsLayout, canHold, frontModule, parsePorts, rangeLabel, uLabel, num, clamp, isRear } from './model.js';
import { rotMatrix, mkey } from './models.js';
import { productOf, seat } from './products.js';
import { OFF, KINDS, routes, offLayout, trayLayout, plugOf, nodes, linkColor, tracePath, isPower, fmtM, cableLen } from './wiring.js';
import { drawFace, drawBack, drawBoxFace, drawPlate, drawProductFace, driveLabel, driveEnd, railTex, textSprite, shadowTex, panelColor, shade, lum } from './faces.js';

const POST = 20, POST_X = INNER_W / 2 + POST / 2, OUTER = INNER_W / 2 + POST; // post centre x / outer half width
const VIEWS = {
  front: [0, 0.04, 1], angle: [0.78, 0.42, 1], side: [1, 0.08, 0.001], top: [0.001, 1, 0.42], back: [-0.55, 0.3, -1],
};

export function createView(host, labelLayer, { onPick, onDrop }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x30343a, 0.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.position.set(-300, 900, 700); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 5, 30000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.09; controls.minDistance = 150; controls.maxDistance = 6000;
  const rack = new THREE.Group(), items = new THREE.Group(), overlay = new THREE.Group(), cables = new THREE.Group();
  scene.add(rack, items, overlay, cables);
  const portMap = new Map(); // item id -> { ports, top } (world y of the panel's top edge)

  const tex = new Map(); let used = new Set();
  function canvasTex(key, make) {
    used.add(key);
    if (tex.has(key)) return tex.get(key);
    const t = new THREE.CanvasTexture(make()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.set(key, t); return t;
  }
  function sweepTex() { for (const [k, t] of tex) if (!used.has(k)) { t.dispose(); tex.delete(k); } used = new Set(); }
  function clear(group) {
    group.traverse(o => { if (o.geometry && !o.userData.keepGeo) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => x.dispose()); });
    group.clear();
  }

  let state = { build: null, sel: null, xray: false, labels: true, wires: 'all', photos: new Map(), models: new Map() }, rackKey = '', H = 0, D = 0, needs = true;
  let tags = [], bounds = null;

  function std(color, opt = {}) {
    const { keep, xo, ...o } = opt;
    const m = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.42, ...o });
    if (state.xray && !keep) { m.transparent = true; m.opacity = xo ?? 0.16; m.depthWrite = false; }
    return m;
  }

  function buildRack(b) {
    const key = [b.units, b.depth, b.frame, b.sides, b.numbering].join('|');
    if (key === rackKey) return; rackKey = key; clear(rack);
    H = b.units * U; D = clamp(num(b.depth, 250), 80, 1200);
    const fc = FRAMES[b.frame] || FRAMES.black, fm = new THREE.MeshStandardMaterial({ color: fc, metalness: 0.6, roughness: 0.4 });
    const box = (w, h, d, x, y, z, m = fm) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); rack.add(o); return o; };
    for (const sx of [-1, 1]) for (const z of [-POST / 2, -D + POST / 2]) box(POST, H + 12, POST, sx * POST_X, H / 2, z);
    box(OUTER * 2, 6, D, 0, -3, -D / 2); box(OUTER * 2, 6, D, 0, H + 3, -D / 2);
    const foot = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9 });
    for (const sx of [-1, 1]) for (const z of [-14, -D + 14]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 6, 20), foot); f.position.set(sx * (OUTER - 14), -9, z); rack.add(f); }
    // front rails with holes
    for (const sx of [-1, 1]) {
      const holeX = sx > 0 ? HOLE_X - INNER_W / 2 : POST - (HOLE_X - INNER_W / 2);
      const t = new THREE.CanvasTexture(railTex(fc, holeX)); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, b.units);
      const m = new THREE.MeshStandardMaterial({ map: t, metalness: 0.6, roughness: 0.4 });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(POST, H), m); p.position.set(sx * POST_X, H / 2, 0.05); rack.add(p);
    }
    if (b.sides === 'glass') {
      const gm = new THREE.MeshStandardMaterial({ color: 0xa9cbe0, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
      for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(D - POST * 2, H), gm); p.rotation.y = Math.PI / 2; p.position.set(sx * (OUTER - 1), H / 2, -D / 2); p.renderOrder = 5; rack.add(p); }
      const top = new THREE.Mesh(new THREE.PlaneGeometry(INNER_W, D - POST * 2), gm); top.rotation.x = -Math.PI / 2; top.position.set(0, H + 6.2, -D / 2); top.renderOrder = 5; rack.add(top);
    }
    const lc = '#8d949c';
    for (let u = 1; u <= b.units; u++) {
      const t = new THREE.CanvasTexture(textSprite(String(uLabel(b, u)), lc)); t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true })); s.scale.set(15, 10, 1);
      s.position.set(-OUTER - 12, (u - 0.5) * U, 2); rack.add(s);
    }
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowTex()), transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.scale.set(OUTER * 2 * 2.1, D * 2.1, 1); sh.position.set(0, -12, -D / 2); rack.add(sh);
  }

  function buildItems() {
    clear(items); clear(overlay); clear(cables); portMap.clear(); labelLayer.textContent = ''; tags = [];
    const b = state.build, trayBack = new Map();
    for (const t of trayLayout(b).values()) if (t.host) trayBack.set(t.host, Math.max(trayBack.get(t.host) || 0, -(t.z - t.d / 2) + 4));
    for (const it of b.items) {
      if (it.u + it.h - 1 > b.units) continue;
      const g = new THREE.Group(); g.userData.id = it.id; items.add(g);
      const hh = it.h * U - GAP, y0 = (it.u - 1) * U + GAP / 2, cy = y0 + hh / 2;
      const depth = clamp(Math.max(num(it.depth, 100), trayBack.get(it.id) || 0), 2, 1200), base = panelColor(it.color), photo = it.img ? state.photos.get(it.img) : null;
      const prod = !(photo && it.face) && productOf(it), at = prod && seat(prod, it, U, GAP, PANEL_W);
      const key = JSON.stringify([it.type, it.h, it.color, it.opts, it.name, it.io.front, it.face && it.img, !!photo, it.id, it.product || '']);
      let info; const faceTex = canvasTex('f' + key, () => { info = prod ? drawPlate(it, prod, at) : drawFace(it, photo); return info.canvas; });
      const cutFace = faceTex.userData.cut ??= (info ? info.cut : false);
      const glow = faceTex.userData.glow ??= (info ? info.glow : false);
      portMap.set(it.id, { ports: faceTex.userData.ports ??= (info ? info.ports : []), top: y0 + hh, rear: isRear(it) });
      const faceMat = std(0xffffff, { map: faceTex, metalness: lum(base) > 0.5 ? 0.45 : 0.35, roughness: 0.5, xo: 0.55, ...(glow ? { emissive: 0xffffff, emissiveMap: faceTex, emissiveIntensity: 0.55 } : {}) });
      const edge = std(base);
      const parsed = it.model && state.models.get(mkey(it.model));
      const mode = parsed ? it.model.mode || (it.model.replace === false ? 'extra' : 'unit') : null;
      const replace = mode === 'unit', noFace = mode === 'unit' || mode === 'front';
      if (parsed) {
        const { inner, box } = modelGroup(parsed, it.model, base);
        const c = box.getCenter(new THREE.Vector3()), off = it.model.off || [0, 0, 0];
        inner.position.add(new THREE.Vector3(-c.x + num(off[0]), y0 - box.min.y + num(off[1]), 2.5 - box.max.z + num(off[2])));
        g.add(inner);
      }
      if (noFace) { /* the printed model stands in for the drawn front panel */ }
      else if (cutFace) {
        faceMat.alphaTest = 0.5; faceMat.side = THREE.DoubleSide; faceMat.transparent = state.xray;
        const p = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, hh), faceMat); p.position.set(0, cy, 2.5); g.add(p);
      } else {
        const p = new THREE.Mesh(new THREE.BoxGeometry(PANEL_W, hh, 2.5), [edge, edge, edge, edge, faceMat, edge]); p.position.set(0, cy, 1.25); g.add(p);
      }
      const holds = canHold(it.type) && (it.contents.length || trayBack.has(it.id));
      const body = shade(base, lum(base) > 0.5 ? -0.12 : 0.06);
      const bw = INNER_W - 2;
      if (replace) { /* nothing */ }
      else if (prod) { // the product itself, at its true size, seated in the plate's opening
        const side = std(prod.body, { roughness: 0.55, metalness: 0.05 });
        const ft = canvasTex('pf' + it.product, () => drawProductFace(prod, 'front')), bt = canvasTex('pb' + it.product, () => drawProductFace(prod, 'rear'));
        const m = new THREE.Mesh(new THREE.BoxGeometry(prod.w, prod.h, prod.d), [side, side, side, side, std(0xffffff, { map: ft, roughness: 0.5 }), std(0xffffff, { map: bt, roughness: 0.55 })]);
        const cx = at.x + prod.w / 2 - PANEL_W / 2; // off centre when plate keystones sit beside it
        m.position.set(cx, y0 + hh - at.y - prod.h / 2, -prod.d / 2); g.add(m);
        const lip = std(shade(base, 0.08)); // the plate's shelf the product rests on
        const s = new THREE.Mesh(new THREE.BoxGeometry(Math.min(INNER_W - 2, prod.w + 16), 2, Math.min(prod.d, 60)), lip);
        s.position.set(cx, y0 + hh - at.y - prod.h - 1, -Math.min(prod.d, 60) / 2); g.add(s);
      }
      else if (it.type === 'storage' || it.type === 'shelf' || holds) {
        // open tray: floor, sides, back (+ lid for covered storage)
        const tm = std(body, { xo: 0.2 }), add = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), tm); m.position.set(x, y, z); g.add(m); };
        add(bw, 1.5, depth, 0, y0 + 0.75, -depth / 2);
        const fm = frontModule(it); // a screen's display module, a fan panel's fan frames
        if (fm) add(bw, hh - 1.5, fm - 2.5, 0, cy + 0.75, -(fm - 2.5) / 2 - 2.5);
        if (it.type === 'storage') { add(1.5, hh - 1, depth, -bw / 2 + 0.75, cy, -depth / 2); add(1.5, hh - 1, depth, bw / 2 - 0.75, cy, -depth / 2); if (it.opts.cover !== 'open') add(bw, 1.2, depth, 0, y0 + hh - 0.6, -depth / 2); }
        if (it.type === 'storage' || it.io.back) {
          const bt = canvasTex('b' + it.id + it.io.back + it.color + it.h + (it.type === 'power' ? JSON.stringify(it.opts) : ''), () => drawBack(it, bw, hh - 1));
          const bm = std(0xffffff, { map: bt, xo: 0.4 }), m = new THREE.Mesh(new THREE.BoxGeometry(bw, hh - 1, 1.5), [tm, tm, tm, tm, tm, bm]);
          m.position.set(0, cy, -depth + 0.75); g.add(m);
        }
      } else if (depth > 4) {
        const bm = std(body), bt = canvasTex('b' + it.id + it.io.back + it.color + it.h, () => drawBack(it, bw, hh - 1.2));
        const back = std(0xffffff, { map: bt });
        const m = new THREE.Mesh(new THREE.BoxGeometry(bw, hh - 1.2, depth - 2.5), [bm, bm, bm, bm, bm, back]);
        m.position.set(0, cy, -(depth - 2.5) / 2); g.add(m);
      }
      if (it.type === 'storage') addDrives(g, it, cy);
      if (holds) addContents(g, it, y0 + 1.5);
      if (isRear(it)) { g.rotation.y = Math.PI; g.position.z = -D; } // on the rear rails: the same unit, turned round
      if (it.id === state.sel) {
        const sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(PANEL_W + 3, hh + 2, depth + 6)), new THREE.LineBasicMaterial({ color: 0x4d9bff, depthTest: false, transparent: true, opacity: 0.95 }));
        sel.position.set(0, cy, isRear(it) ? -D - (4 - depth) / 2 : (4 - depth) / 2); sel.renderOrder = 20; overlay.add(sel);
      }
      if (state.labels) {
        const el = document.createElement('button');
        el.className = 'tag' + (it.id === state.sel ? ' on' : ''); el.type = 'button';
        el.style.setProperty('--t', TYPES[it.type].tint);
        const a = document.createElement('b'); a.textContent = rangeLabel(b, it);
        el.append(a, ' ', it.name || TYPES[it.type].label);
        el.title = `${rangeLabel(b, it)} ${it.name || TYPES[it.type].label}${it.sub ? ' • ' + it.sub : ''}`;
        if (it.sub) { const s = document.createElement('i'); s.textContent = ' • ' + it.sub; el.append(s); }
        if (isRear(it)) { const s = document.createElement('i'); s.textContent = ' • rear'; el.append(s); }
        el.onclick = () => onPick(it.id);
        labelLayer.append(el); tags.push({ el, p: new THREE.Vector3(OUTER + 6, cy, isRear(it) ? -D - 4 : 4) });
      }
    }
    buildOff(b);
    if (state.wires !== 'off') { if (state.wires !== 'power') buildCables(b); buildLinks(b); }
    sweepTex();
  }

  const RAINBOW = ['#2f7fe0', '#3fbf6f', '#f2c230', '#e8833a', '#d9473f', '#9b6bd6'];
  function buildCables(b) {
    const mats = new Map(), mat = c => { if (!mats.has(c)) mats.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05 })); return mats.get(c); };
    const plug = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.75 });
    const at = (pm, p) => (pm.rear ? new THREE.Vector3(PANEL_W / 2 - p.x, pm.top - p.y, -D - 2.5) : new THREE.Vector3(p.x - PANEL_W / 2, pm.top - p.y, 2.5));
    for (const run of cablePlan(b)) {
      const A = portMap.get(run.from), B = portMap.get(run.to);
      if (!A?.ports.length || !B?.ports.length || A.rear || B.rear) continue; // patch cables are drawn for front units only
      for (const [i, [ks, k]] of run.pairs.entries()) {
        const pa = A.ports[ks], pb = B.ports[k]; if (!pa || !pb) continue;
        const a = at(A, pa), z = at(B, pb), col = run.color === 'rainbow' ? RAINBOW[i % RAINBOW.length] : CABLE_COLORS[run.color] || CABLE_COLORS.blue;
        const out = 14 + (i % 3) * 3, dy = Math.abs(a.y - z.y), sag = 8 + Math.abs(a.x - z.x) * 0.06;
        const pts = [a.clone().setZ(17), a.clone().setZ(17 + out * 0.5),
          new THREE.Vector3((a.x + z.x) / 2, Math.min(a.y, z.y) - sag, 17 + out + dy * 0.08),
          z.clone().setZ(17 + out * 0.5), z.clone().setZ(17)];
        const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 40, 2.6, 8, false), mat(col));
        cables.add(tube);
        for (const [p, port] of [[a, pa], [z, pb]]) {
          const body = new THREE.Mesh(new THREE.BoxGeometry(port.w * 0.95, port.h * 0.8, 9), plug); body.position.set(p.x, p.y, 2.5 + 4.5); cables.add(body);
          const boot = new THREE.Mesh(new THREE.BoxGeometry(port.w * 0.9, port.h * 0.7, 7), mat(col)); boot.position.set(p.x, p.y, 2.5 + 9 + 3.5); cables.add(boot);
        }
      }
    }
  }


  // ---- off-rack devices ----
  function buildOff(b) {
    const L = offLayout(b);
    bounds = new THREE.Box3(new THREE.Vector3(-OUTER - 60, -12, -D), new THREE.Vector3(OUTER + 60, H + 20, 0));
    for (const o of b.off || []) {
      const p = L.get(o.id); if (!p) continue;
      const K = OFF[o.kind] || OFF.device, col = panelColor(o.color);
      const g = new THREE.Group(); g.userData.id = o.id; items.add(g);
      const ft = canvasTex('o' + JSON.stringify([o.id, o.name, o.color, Math.round(p.w), Math.round(p.h)]), () => drawBoxFace({ ...o, name: o.name || K.label }, p.w, p.h, null));
      const side = std(col, { keep: true, metalness: 0.3, roughness: 0.6 }), front = std(0xffffff, { map: ft, keep: true, metalness: 0.2 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), [side, side, side, side, front, side]);
      m.position.set(p.x, p.y, p.z); g.add(m);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.4, Math.min(3, p.h * 0.1), p.d + 0.4), new THREE.MeshStandardMaterial({ color: K.tint, roughness: 0.5 }));
      strip.position.set(p.x, p.y - p.h / 2 + Math.min(1.5, p.h * 0.05), p.z); g.add(strip);
      bounds.expandByPoint(new THREE.Vector3(p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2)).expandByPoint(new THREE.Vector3(p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2));
      if (o.id === state.sel) {
        const sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(p.w + 4, p.h + 4, p.d + 4)), new THREE.LineBasicMaterial({ color: 0x4d9bff, depthTest: false, transparent: true, opacity: 0.95 }));
        sel.position.set(p.x, p.y, p.z); sel.renderOrder = 20; overlay.add(sel);
      }
      if (state.labels) {
        const el = document.createElement('button');
        el.className = 'tag off' + (o.id === state.sel ? ' on' : ''); el.type = 'button';
        el.style.setProperty('--t', K.tint);
        el.textContent = o.name || K.label;
        const more = (o.sub ? ' • ' + o.sub : '') + (o.where === 'away' && num(o.dist) ? ` · ${fmtM(num(o.dist))} away` : '');
        if (more) { const s = document.createElement('i'); s.textContent = more; el.append(s); }
        el.title = el.textContent;
        el.onclick = () => onPick(o.id);
        labelLayer.append(el); tags.push({ el, abs: true, off: true, p: new THREE.Vector3(p.x, p.y + p.h / 2 + 12, p.z) });
      }
    }
  }

  // A polyline with rounded corners, for cables that follow the rack.
  function roundPath(pts, r = 9) {
    const V = pts.map(p => new THREE.Vector3(...p)), path = new THREE.CurvePath();
    let prev = V[0];
    for (let i = 1; i < V.length - 1; i++) {
      const a = V[i - 1], c = V[i], d = V[i + 1];
      const rr = Math.min(r, c.distanceTo(a) / 2, c.distanceTo(d) / 2);
      const p1 = c.clone().addScaledVector(a.clone().sub(c).normalize(), rr), p2 = c.clone().addScaledVector(d.clone().sub(c).normalize(), rr);
      if (prev.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(prev.clone(), p1));
      if (rr > 0.01) path.add(new THREE.QuadraticBezierCurve3(p1, c.clone(), p2));
      prev = p2;
    }
    path.add(new THREE.LineCurve3(prev.clone(), V.at(-1)));
    return path;
  }

  const RADIUS = { power: 2.2, eth: 1.9, usb: 1.6, video: 2, other: 1.7 };
  function buildLinks(b) {
    const ids = new Set();
    if (state.sel) { ids.add(state.sel); const it = b.items.find(i => i.id === state.sel); if (it && canHold(it.type)) for (const c of it.contents) ids.add(c.id); }
    const lit = ids.size ? tracePath(b, ids) : null;
    const frontPort = (id, idx) => { const pm = portMap.get(id), p = pm?.ports[idx]; return p ? [p.x - PANEL_W / 2, pm.top - p.y, 2.5] : null; };
    const mats = new Map(), adapters = [], N = nodes(b), TR = trayLayout(b);
    const mat = (c, op) => { const k = c + op; if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.05, transparent: op < 1, opacity: op, depthWrite: op >= 1 })); return mats.get(k); };
    for (const r of routes(b, frontPort)) {
      const l = r.link, pw = isPower(l);
      if (state.wires === 'power' && !pw) continue;
      if (state.wires === 'data' && l.kind === 'power') continue;
      const dim = lit && !lit.has(l.id), op = dim ? 0.13 : 1;
      const patch = r.direct === 'patch', cp = patch ? r.pts.slice(1, -1) : r.pts; // a patch cord starts at its boot, like the panel's
      const curve = r.direct ? new THREE.CatmullRomCurve3(cp.map(p => new THREE.Vector3(...p)), false, 'centripetal') : roundPath(r.pts, 10);
      const segs = Math.min(400, 24 + r.pts.length * 14);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, (patch ? 2.6 : RADIUS[l.kind] || 2) * (lit && !dim ? 1.15 : 1), 8, false), mat(linkColor(l), op));
      tube.renderOrder = dim ? 1 : 3; cables.add(tube);
      if (patch) for (const p of [r.pts[0], r.pts.at(-1)]) { // clear RJ45 plug in the jack, boot in the cable colour
        const body = new THREE.Mesh(new THREE.BoxGeometry(11, 7.7, 9), mat('#dfe6ea', dim ? op : 0.75)); body.position.set(p[0], p[1], 7); cables.add(body);
        const boot = new THREE.Mesh(new THREE.BoxGeometry(10.4, 6.7, 7), mat(linkColor(l), op)); boot.position.set(p[0], p[1], 14.5); cables.add(boot);
      }
      if (!r.direct) for (const [p, q] of [[r.pts[0], r.pts[1]], [r.pts.at(-1), r.pts.at(-2)]]) { // a plug body at each end
        if (!q) continue;
        const a = new THREE.Vector3(...p), dir = new THREE.Vector3(...q).sub(a).normalize(), R = RADIUS[l.kind] || 2;
        const plugM = new THREE.Mesh(new THREE.BoxGeometry(R * 2.8, R * 2.4, 9), mat(shade(linkColor(l), -0.28), op));
        plugM.position.copy(a).addScaledVector(dir, 4.5); plugM.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        plugM.renderOrder = tube.renderOrder; cables.add(plugM);
      }
      const plug = plugOf(l, N), tray = TR.get(l.id);
      if (tray) { // mounted in the PDU's tray: always drawn, it's hardware
        const box = new THREE.Mesh(new THREE.BoxGeometry(tray.w, tray.h, tray.d), mat(plug === 'charger' ? '#e4e4e0' : '#3a3d43', 1));
        box.position.set(tray.x, tray.y, tray.z); cables.add(box);
        const led = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 4), mat(dim ? '#2c6b44' : '#43d17c', 1));
        led.position.set(tray.x, tray.y + tray.h / 2 + 0.4, tray.z + tray.d / 2 - 6); cables.add(led);
      } else if (plug && !dim) {
        // Inline on the cable, lengthwise, mid-run (behind the rack, not over the outlets); slide along the
        // cable until clear of the other adapters.
        const [w, h, d] = plug === 'brick' ? [56, 24, 34] : [34, 34, 24];
        const ts = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];
        const t = ts.find(t => { const q = curve.getPointAt(t); return !adapters.some(a => a.distanceTo(q) < 62); }) ?? 0.5;
        const at = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
        adapters.push(at);
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(plug === 'brick' ? '#3a3d43' : '#e4e4e0', 1));
        box.position.copy(at); box.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tan); cables.add(box);
      }
      if (r.away && !dim && state.labels) {
        const a = new THREE.Vector3(...r.pts[r.away[0]]), z = new THREE.Vector3(...r.pts[r.away[1]]);
        const el = document.createElement('span'); el.className = 'tag len';
        el.textContent = `${KINDS[l.kind].short} ≈ ${fmtM(cableLen(r))}`;
        labelLayer.append(el); tags.push({ el, abs: true, off: true, p: a.lerp(z, 0.5) });
      }
    }
  }

  function addDrives(g, it, cy) {
    const L = driveLayout(it), d = DRIVES[it.opts.drive] || DRIVES['3.5'];
    const lab = canvasTex('dl' + it.opts.tb, () => driveLabel(it.opts.tb)), end = canvasTex('de', driveEnd);
    const alu = std(0x9aa0a6, { metalness: 0.8, roughness: 0.35, keep: true }), top = std(0xffffff, { map: lab, keep: true, metalness: 0.3 }), fr = std(0xffffff, { map: end, keep: true });
    const geo = new THREE.BoxGeometry(d.w, d.h, d.d);
    for (const p of L.pos) {
      const m = new THREE.Mesh(geo, [alu, alu, top, alu, fr, alu]);
      if (it.opts.orient === 'upright') m.rotation.z = Math.PI / 2;
      m.position.set(p.x, cy + p.y, -d.d / 2 - 3); g.add(m);
    }
  }

  function addContents(g, it, floor) {
    const { boxes } = contentsLayout(it);
    for (const b of boxes) {
      const c = b.c, photo = c.img ? state.photos.get(c.img) : null, col = panelColor(c.color);
      const parsed = c.model && state.models.get(mkey(c.model));
      if (parsed) {
        const { inner, box } = modelGroup(parsed, c.model, col), ctr = box.getCenter(new THREE.Vector3());
        inner.position.add(new THREE.Vector3(b.x - ctr.x, floor - box.min.y, -b.z - ctr.z));
        inner.traverse(o => { if (o.isMesh) o.userData.content = c.id; });
        g.add(inner); continue;
      }
      const ft = canvasTex('c' + JSON.stringify([c.id, c.name, c.color, Math.round(b.w), Math.round(b.h), !!photo]), () => drawBoxFace(c, b.w, b.h, photo));
      const side = std(col, { keep: !state.xray, xo: 0.5 }), front = std(0xffffff, { map: ft, keep: true });
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), [side, side, side, side, front, side]);
      m.position.set(b.x, floor + b.h / 2, -b.z); m.userData.content = c.id; g.add(m);
    }
  }

  function modelGroup(parsed, m, color) {
    const inner = new THREE.Group();
    for (const p of parsed.parts) {
      const mesh = new THREE.Mesh(p.geo, std(m.fileColors !== false && p.color ? p.color : color, { metalness: 0.05, roughness: 0.62, xo: 0.4 }));
      mesh.userData.keepGeo = true; inner.add(mesh);
    }
    inner.applyMatrix4(rotMatrix(m.rot, num(m.scale, 1) || 1));
    inner.updateMatrixWorld(true);
    return { inner, box: new THREE.Box3().setFromObject(inner) };
  }

  // ---- camera ----
  let tween = null;
  function frame(view = 'angle', animate = true) {
    const dir = new THREE.Vector3(...(VIEWS[view] || VIEWS.angle)).normalize();
    const bx = bounds || new THREE.Box3(new THREE.Vector3(-OUTER - 60, -12, -D), new THREE.Vector3(OUTER + 60, H + 20, 0));
    const target = bx.getCenter(new THREE.Vector3()); target.y -= 18;
    const sz = bx.getSize(new THREE.Vector3()), r = 0.5 * Math.hypot(sz.x + 60, sz.y + 40, sz.z);
    const vf = THREE.MathUtils.degToRad(camera.fov), hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    const dist = (r / Math.sin(Math.min(vf, hf) / 2)) * 1.02;
    const to = target.clone().addScaledVector(dir, dist);
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { camera.position.copy(to); controls.target.copy(target); tween = null; needs = true; return; }
    tween = { t0: performance.now(), p0: camera.position.clone(), q0: controls.target.clone(), p1: to, q1: target };
  }
  function stepTween() {
    const k = Math.min(1, (performance.now() - tween.t0) / 550), e = 1 - (1 - k) ** 3;
    camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.q0, tween.q1, e);
    if (k >= 1) tween = null;
  }

  // ---- labels ----
  const v = new THREE.Vector3();
  function placeTags() {
    const w = host.clientWidth, h = host.clientHeight;
    const behind = camera.position.z < controls.target.z; // looking at the rear: tags go on the other post
    const boxes = [], movers = [];
    const size = t => t.sz?.[0] ? t.sz : (t.sz = [t.el.offsetWidth, t.el.offsetHeight]);
    for (const t of tags) {
      if (t.abs) v.copy(t.p).project(camera);
      else v.set(behind ? -t.p.x : t.p.x, t.p.y, behind ? -D - 4 : t.p.z).project(camera);
      const hidden = v.z > 1 || v.x < -1.2 || v.x > 1.2;
      t.el.style.display = hidden ? 'none' : '';
      t.x = Math.round((v.x * 0.5 + 0.5) * w); t.y = Math.round((-v.y * 0.5 + 0.5) * h);
      if (hidden) continue;
      const [tw, th] = size(t), x0 = t.abs ? t.x - tw / 2 : t.x;
      if (t.off) movers.push(t); else boxes.push([x0, t.y - th / 2, x0 + tw, t.y + th / 2]);
    }
    // Off-rack labels: nearest the bottom of the screen first; each takes the closest free spot around
    // its device, and a thin leader line links it back when it had to move.
    movers.sort((a, b) => b.y - a.y);
    const hits = (x0, y0, x1, y1) => boxes.some(r => x0 < r[2] + 3 && x1 > r[0] - 3 && y0 < r[3] + 3 && y1 > r[1] - 3);
    for (const t of movers) {
      const [tw, th] = size(t);
      if (!t.cand || t.cand.tw !== tw) {
        const c = [];
        for (let i = 0; i <= 10; i++) for (const sy of i ? [-1, 1] : [0]) for (const dx of [0, -0.55, 0.55, -1.1, 1.1]) {
          const ddx = dx * tw, ddy = sy * i * (th + 4);
          c.push([ddx, ddy, Math.abs(ddx) * 0.8 + Math.abs(ddy) * (sy > 0 ? 1.3 : 1)]);
        }
        t.cand = c.sort((a, b) => a[2] - b[2]); t.cand.tw = tw;
      }
      let dx = 0, dy = 0;
      for (const [cx, cy] of t.cand) {
        const x = t.x + cx, y = t.y + cy;
        if (!hits(x - tw / 2, y - th / 2, x + tw / 2, y + th / 2)) { dx = cx; dy = cy; break; }
      }
      const ax = t.x, ay = t.y; t.x += dx; t.y += dy;
      boxes.push([t.x - tw / 2, t.y - th / 2, t.x + tw / 2, t.y + th / 2]);
      const far = Math.hypot(dx, dy) > th;
      if (far && !t.ln) { t.ln = document.createElement('i'); t.ln.className = 'tagline'; labelLayer.prepend(t.ln); }
      if (t.ln) {
        t.ln.style.display = far ? '' : 'none';
        if (far) {
          const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
          t.ln.style.width = `${len}px`;
          t.ln.style.transform = `translate(${ax}px, ${ay}px) rotate(${ang}rad)`;
          t.ln.style.setProperty('--t', t.el.style.getPropertyValue('--t'));
        }
      }
    }
    for (const t of tags) if (t.ln && t.el.style.display === 'none') t.ln.style.display = 'none';
    for (const t of tags) if (t.el.style.display !== 'none')
      t.el.style.transform = `translate(${t.x}px, ${Math.round(t.y)}px) translate(${t.abs ? '-50%' : '0'}, -50%)`;
  }

  // ---- loop / size ----
  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); needs = true;
  }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  controls.addEventListener('change', () => { needs = true; });
  renderer.setAnimationLoop(() => {
    if (tween) stepTween();
    const moved = controls.update();
    if (moved || needs || tween) { renderer.render(scene, camera); placeTags(); needs = false; }
  });

  // ---- picking ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickAt(cx, cy) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    for (const hit of ray.intersectObjects(items.children, true)) {
      let o = hit.object; while (o && !o.userData.id) o = o.parent;
      if (o) return o.userData.id;
    }
    return null;
  }
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) onPick(pickAt(e.clientX, e.clientY));
    down = null;
  });
  host.addEventListener('dragover', e => { e.preventDefault(); host.classList.add('drop'); });
  host.addEventListener('dragleave', () => host.classList.remove('drop'));
  host.addEventListener('drop', e => {
    e.preventDefault(); host.classList.remove('drop');
    const f = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/') || /\.(stl|3mf)$/i.test(f.name));
    if (f) onDrop(f, pickAt(e.clientX, e.clientY));
  });

  let framed = false;
  return {
    set(next) {
      state = { ...state, ...next };
      const prevH = H, prevD = D;
      buildRack(state.build); buildItems(); needs = true;
      if (!framed) { frame('angle', false); framed = true; }
      else if (prevH !== H || prevD !== D) frame(state.view || 'angle', true);
    },
    frame,
    snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); },
  };
}
