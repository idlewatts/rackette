// STL / 3MF loading for printed parts. Output: parts [{ geo, color }] in millimetres, Y up.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

export const isModelFile = f => /\.(stl|3mf)$/i.test(f?.name || '');
// Cache key of a parsed model: the file plus the chosen plate/object.
export const mkey = m => m.id + '|' + (m.pick || '');
const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, meter: 1000, inch: 25.4, foot: 304.8 };
const ZUP = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

export function parseModel(buf, name, pick) {
  let parts, choices = [];
  if (/\.3mf$/i.test(name)) ({ parts, choices, pick } = parse3mf(buf, pick));
  else { parts = [{ geo: new STLLoader().parse(buf), color: null }]; pick = ''; }
  let tris = 0;
  for (const p of parts) {
    p.geo.applyMatrix4(ZUP);
    p.geo.deleteAttribute('normal'); p.geo.computeVertexNormals(); // many STLs ship zero normals
    p.geo.computeBoundingBox();
    tris += p.geo.attributes.position.count / 3;
  }
  if (!tris) throw new Error('No triangles in that file');
  return { parts, tris: Math.round(tris), size: sizeOf(parts), choices, pick };
}
export function sizeOf(parts, m) {
  const b = new THREE.Box3();
  for (const p of parts) { const bb = p.geo.boundingBox.clone(); if (m) bb.applyMatrix4(m); b.union(bb); }
  const s = b.getSize(new THREE.Vector3());
  return [s.x, s.y, s.z];
}

// 3MF: core spec plus the production extension (components in other .model files, as Bambu Studio and
// PrusaSlicer write them). Colours come from basematerials / colorgroups when an object names one.
function parse3mf(buf, pick) {
  const files = unzipSync(new Uint8Array(buf), { filter: f => /\.model$/i.test(f.name) || /model_settings\.config$/i.test(f.name) });
  // Bambu Studio keeps plates and object names in Metadata/model_settings.config.
  const names = new Map(), plates = [];
  const cfgKey = Object.keys(files).find(k => /model_settings\.config$/i.test(k));
  if (cfgKey) {
    const x = new DOMParser().parseFromString(strFromU8(files[cfgKey]), 'application/xml');
    const meta = (el, k) => [...el.children].find(c => c.tagName === 'metadata' && c.getAttribute('key') === k)?.getAttribute('value') || '';
    for (const o of x.getElementsByTagName('object')) names.set(o.getAttribute('id'), meta(o, 'name'));
    for (const p of x.getElementsByTagName('plate')) plates.push({ id: meta(p, 'plater_id'), name: meta(p, 'plater_name'), objects: [...p.getElementsByTagName('model_instance')].map(mi => meta(mi, 'object_id')) });
    delete files[cfgKey];
  }
  const docs = {};
  for (const [p, data] of Object.entries(files)) docs['/' + p.replace(/^\/+/, '')] = new DOMParser().parseFromString(strFromU8(data), 'application/xml');
  const paths = Object.keys(docs);
  if (!paths.length) throw new Error('No 3D model inside that 3MF');
  const root = paths.find(p => /^\/3D\/3dmodel\.model$/i.test(p)) || paths.find(p => /3dmodel\.model$/i.test(p)) || paths[0];
  const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
  const objIndex = new Map(), colorIndex = new Map();
  const objectIn = (path, id) => {
    if (!objIndex.has(path)) {
      const m = new Map(), c = new Map();
      for (const o of all(docs[path], 'object')) m.set(o.getAttribute('id'), o);
      for (const g of [...all(docs[path], 'basematerials'), ...all(docs[path], 'colorgroup')])
        c.set(g.getAttribute('id'), [...g.children].map(x => x.getAttribute('displaycolor') || x.getAttribute('color')));
      objIndex.set(path, m); colorIndex.set(path, c);
    }
    return objIndex.get(path).get(id);
  };
  const scale = UNITS[docs[root].documentElement.getAttribute('unit') || 'millimeter'] || 1;
  const mat = t => {
    const m = new THREE.Matrix4();
    if (!t) return m;
    const v = t.trim().split(/\s+/).map(Number);
    if (v.length === 12) m.set(v[0], v[3], v[6], v[9], v[1], v[4], v[7], v[10], v[2], v[5], v[8], v[11], 0, 0, 0, 1);
    return m;
  };
  const byColor = new Map(); let budget = 6e6; // triangles
  const out = (color, arr) => { const k = color || ''; if (!byColor.has(k)) byColor.set(k, []); byColor.get(k).push(arr); };
  const v = new THREE.Vector3();
  function emit(path, id, m, depth) {
    const o = objectIn(path, id); if (!o || depth > 8) return;
    const pid = o.getAttribute('pid'), pindex = +(o.getAttribute('pindex') || 0);
    const raw = pid ? colorIndex.get(path).get(pid)?.[pindex] : null;
    const color = raw ? raw.slice(0, 7) : null;
    const mesh = all(o, 'mesh')[0];
    if (mesh) {
      const vs = all(mesh, 'vertex'), ts = all(mesh, 'triangle');
      const n = Math.min(ts.length, budget); budget -= n;
      const pos = new Float32Array(vs.length * 3);
      vs.forEach((e, i) => { v.set(+e.getAttribute('x'), +e.getAttribute('y'), +e.getAttribute('z')).applyMatrix4(m); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; });
      const arr = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) {
        const t = ts[i];
        for (let k = 0; k < 3; k++) { const vi = +t.getAttribute('v' + (k + 1)) * 3; arr[i * 9 + k * 3] = pos[vi]; arr[i * 9 + k * 3 + 1] = pos[vi + 1]; arr[i * 9 + k * 3 + 2] = pos[vi + 2]; }
      }
      out(color, arr);
    }
    for (const c of all(o, 'component')) {
      const p = c.getAttribute('p:path') || c.getAttributeNS('http://schemas.microsoft.com/3dmanufacturing/production/2015/06', 'path');
      const target = p ? '/' + p.replace(/^\/+/, '') : path;
      emit(docs[target] ? target : path, c.getAttribute('objectid'), m.clone().multiply(mat(c.getAttribute('transform'))), depth + 1);
    }
  }
  const S = new THREE.Matrix4().makeScale(scale, scale, scale);
  const build = all(docs[root], 'build')[0];
  const items = build ? all(build, 'item') : [];
  // Several plates (or several objects) in one file: let the user pick which one this unit is.
  let choices = [];
  const usable = plates.filter(p => p.objects.length);
  if (usable.length > 1) choices = usable.map(p => ({ id: 'p' + p.id, name: p.name || [...new Set(p.objects.map(o => names.get(o)).filter(Boolean))].join(', ') || `Plate ${p.id}`, label: `Plate ${p.id}`, objects: p.objects }));
  else if (items.length > 1) choices = [{ id: 'all', name: 'Everything', label: 'All', objects: null }, ...items.map(i => { const id = i.getAttribute('objectid'); return { id: 'o' + id, name: names.get(id) || `Object ${id}`, label: '', objects: [id] }; })];
  if (choices.length && !choices.some(c => c.id === pick)) pick = choices[0].id;
  if (!choices.length) pick = '';
  const allow = choices.find(c => c.id === pick)?.objects;
  const keep = allow ? new Set(allow) : null;
  if (items.length) for (const it of items.filter(i => !keep || keep.has(i.getAttribute('objectid')))) emit(root, it.getAttribute('objectid'), S.clone().multiply(mat(it.getAttribute('transform'))), 0);
  else { objectIn(root, ''); for (const id of objIndex.get(root).keys()) emit(root, id, S.clone(), 0); }
  const parts = [];
  for (const [color, arrs] of byColor) {
    const len = arrs.reduce((a, x) => a + x.length, 0), pos = new Float32Array(len);
    let o = 0; for (const a of arrs) { pos.set(a, o); o += a.length; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    parts.push({ geo, color: color || null });
  }
  return { parts, choices: choices.map(({ objects, ...c }) => c), pick };
}

// Quarter-turn rotation as a matrix (X, then Y, then Z in object space, as THREE.Euler 'XYZ').
export function rotMatrix(rot = [0, 0, 0], scale = 1) {
  const e = new THREE.Euler(rot[0] * Math.PI / 2, rot[1] * Math.PI / 2, rot[2] * Math.PI / 2);
  return new THREE.Matrix4().makeRotationFromEuler(e).scale(new THREE.Vector3(scale, scale, scale));
}

// Pick the quarter-turn orientation whose box best matches the target (w, h, d); null entries are ignored.
// Among equal fits, the fewest turns win. With front=true, of the two ways to face the result, the one with
// more of its surface toward the front wins (a printed panel's plate in front, its ribs behind).
export function autoOrient(parts, target, front = true) {
  let best = null;
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) {
    const s = sizeOf(parts, rotMatrix([x, y, z]));
    let err = 0;
    target.forEach((t, i) => { if (t) err += Math.abs(s[i] - t) / t; });
    err += (x + y + z) * 1e-4;
    if (!best || err < best.err - 1e-9) best = { err, rot: [x, y, z] };
  }
  if (!front) return best.rot;
  const c = centroid(parts), score = rot => {
    const m = rotMatrix(rot), b = new THREE.Box3();
    for (const p of parts) b.union(p.geo.boundingBox.clone().applyMatrix4(m));
    const z = c.clone().applyMatrix4(m).z;
    return (z - b.min.z) / Math.max(1e-6, b.max.z - b.min.z);
  };
  const flipped = [best.rot[0], (best.rot[1] + 2) % 4, best.rot[2]];
  return score(flipped) > score(best.rot) + 0.02 ? flipped : best.rot;
}
function centroid(parts) {
  const c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let total = 0;
  for (const p of parts) {
    const pos = p.geo.attributes.position, idx = p.geo.index, n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); d.fromBufferAttribute(pos, i2);
      const area = b.clone().sub(a).cross(d.clone().sub(a)).length() / 2;
      c.addScaledVector(a.add(b).add(d), area / 3); total += area;
    }
  }
  return total ? c.divideScalar(total) : c;
}

export function toB64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export function fromB64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer; }
