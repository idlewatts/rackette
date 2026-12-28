// Rackette UI: rack elevation, inspector, builds, undo, sharing.
import { TYPES, COLORS, FRAMES, DRIVES, U, newItem, newContent, newBuild, normalize, sampleBuild, canPlace, placeAt, topFree, occupancy, reorder, isRear, faceOf, CABLE_COLORS,
  uLabel, rangeLabel, driveLayout, fanLayout, gridLayout, FAN_SIZES, driveFit, contentsLayout, canHold, parsePorts, portCounts, stats, nameFromUrl, isUrl, uid, clamp, num } from './model.js';
import * as store from './store.js';
import { createView } from './scene.js';
import { renderTrees } from './trees.js';
import { renderLegend } from './diagram.js';
import { VENT_STYLES } from './faces.js';
import { productOf, productsFor, applyProduct } from './products.js';
import { parseModel, isModelFile, autoOrient, sizeOf, rotMatrix, toB64, fromB64, mkey } from './models.js';
import { OFF, OFF_GROUPS, KINDS, ADAPTERS, WHERE, plugOf, newOff, newLink, normalizeWiring, pruneLinks, nodes, owner, portsOf, powerTree, netTree, supplyOf,
  wiringWarnings, extraPorts, outletBackup, batteryOf, routes, buyLen, fmtM, cableLen, linkColor, sampleWiring, trayHost } from './wiring.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (p, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;
const money = n => (n ? n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : '');

let builds = [], build = null, sel = null, view = 'angle', xray = false, labels = true, wires = 'all', openLink = null, mode = '3d', wfilter = 'all', rackOnly = false;
const photos = new Map(); // image id -> HTMLImageElement
const models = new Map(); // model id -> parsed { parts, tris, size } (null while loading or broken)
const undo = [], redo = []; let typingKey = null;

// ---------- persistence ----------
let saveT = 0;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { build.updated = Date.now(); store.putBuild(build).catch(() => {}); store.setMeta('current', build.id); }, 250);
}
function snapshot() { return JSON.stringify(build); }
function pushUndo() { undo.push(snapshot()); if (undo.length > 150) undo.shift(); redo.length = 0; syncUndo(); }
function syncUndo() { $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length; }
function restore(json) { build = JSON.parse(json); if (sel && !find(sel) && !findOff(sel)) sel = null; refresh(); save(); }

// Change the build. Structural changes re-render the inspector; typing does not (keeps focus).
function change(fn, { insp = true, coalesce = null } = {}) {
  if (!coalesce || coalesce !== typingKey) pushUndo();
  typingKey = coalesce;
  fn();
  pruneLinks(build);
  save();
  renderSlots(); renderScene(); renderUsage();
  if (insp) renderInsp();
}
const find = id => build.items.find(i => i.id === id);
const findOff = id => (build.off || []).find(o => o.id === id);
const findLink = id => build.links.find(l => l.id === id);

// ---------- photos ----------
async function loadPhoto(id) {
  if (!id || photos.has(id)) return;
  photos.set(id, null);
  const data = await store.getImage(id).catch(() => null);
  if (!data) return;
  const img = new Image(); img.src = data;
  try { await img.decode(); } catch { return; }
  photos.set(id, img); renderScene(); renderSlots();
}
function loadAllPhotos() { for (const it of build.items) { loadPhoto(it.img); loadModel(it.model); for (const c of it.contents) { loadPhoto(c.img); loadModel(c.model); } } }
const raw = new Map(); // model id -> { name, buf }
async function loadModel(m) {
  if (!m?.id) return;
  const key = mkey(m);
  if (models.has(key)) return models.get(key);
  models.set(key, null);
  let rec = raw.get(m.id);
  if (!rec) { rec = await store.getModel(m.id).catch(() => null); if (rec) raw.set(m.id, rec); }
  if (!rec) return null;
  let p; try { p = parseModel(rec.buf, rec.name, m.pick); } catch { return null; }
  models.set(key, p); renderScene(); if (sel) renderInsp();
  return p;
}
// Read an STL/3MF, store it, and return { id, name, parsed }.
async function addModel(file) {
  if (file.size > 80e6) throw new Error('That file is over 80 MB');
  const buf = await file.arrayBuffer();
  const parsed = parseModel(buf, file.name);
  const id = 'mdl_' + uid();
  await store.putModel(id, { name: file.name, buf });
  raw.set(id, { name: file.name, buf });
  models.set(mkey({ id, pick: parsed.pick }), parsed);
  return { id, name: file.name, parsed };
}
const unitTarget = it => [254, it.h * U - 0.6, ['blank', 'patch', 'io', 'screen', 'fan'].includes(it.type) ? null : num(it.depth)];
async function reuseModel(it, id) {
  const src = rackModels().find(m => m.id === id); if (!src) return;
  const p = await loadModel(src); if (!p) return toast("That model didn't load");
  const front = ['storage', 'shelf', 'fan'].includes(it.type) || (canHold(it.type) && it.contents.length);
  change(() => { it.model = { id: src.id, name: src.name, pick: src.pick, rot: autoOrient(p.parts, unitTarget(it)), off: [0, 0, 0], scale: 1, mode: front ? 'front' : 'unit', fileColors: true }; });
  if (p.choices?.length) toast('Pick the plate for this unit under 3D model');
}
// Switch a unit's model to another plate/object of the same file, then re-orient it.
async function pickPlate(it, pick) {
  const ref = { ...it.model, pick };
  const p = await loadModel(ref);
  if (!p) return toast("That plate didn't load");
  change(() => { it.model.pick = pick; it.model.rot = autoOrient(p.parts, unitTarget(it)); });
}
async function setItemModel(file, id = sel) {
  const it = id && find(id);
  if (!it) return toast('Select a unit first, then drop its STL or 3MF');
  let m; try { m = await addModel(file); } catch (e) { return toast(e.message || "That file didn't load"); }
  const hh = it.h * U - 0.6, rot = autoOrient(m.parsed.parts, unitTarget(it));
  sel = it.id;
  const front = ['storage', 'shelf', 'fan'].includes(it.type) || (canHold(it.type) && it.contents.length);
  change(() => { it.model = { id: m.id, name: m.name, pick: m.parsed.pick, rot, off: [0, 0, 0], scale: 1, mode: front ? 'front' : 'unit', fileColors: true }; });
  if (m.parsed.choices.length) toast(`${m.name} has ${m.parsed.choices.length} ${m.parsed.choices[0].label ? 'plates' : 'objects'}: pick one under 3D model`);
  const sz = sizeOf(m.parsed.parts, rotMatrix(rot)).map(Math.round);
  toast(`${m.name}: ${sz.join(' × ')} mm${sz[1] > hh + 2 ? `, taller than ${it.h}U` : ''}`);
}
async function setContentModel(file, it, i) {
  let m; try { m = await addModel(file); } catch (e) { return toast(e.message || "That file didn't load"); }
  const c = it.contents[i];
  const rot = autoOrient(m.parsed.parts, [num(c.w), num(c.h), num(c.d)], false);
  const sz = sizeOf(m.parsed.parts, rotMatrix(rot)).map(v => Math.round(v));
  change(() => { c.model = { id: m.id, name: m.name, pick: m.parsed.pick, rot, scale: 1, fileColors: true }; [c.w, c.h, c.d] = sz; if (!c.name) c.name = m.name.replace(/\.(stl|3mf)$/i, ''); });
}
function handleFile(f, id) {
  if (isModelFile(f)) return setItemModel(f, id);
  if (f.type.startsWith('image/')) return setItemPhoto(f, id);
  toast('Drop a photo, an STL or a 3MF');
}
async function addPhoto(file) {
  const data = await store.readPhoto(file);
  const id = 'img_' + uid();
  await store.putImage(id, data);
  const img = new Image(); img.src = data; await img.decode().catch(() => {});
  photos.set(id, img);
  return id;
}
async function setItemPhoto(file, id = sel) {
  const it = id && find(id);
  if (!it) return toast('Select a unit first, then paste or drop its photo');
  const imgId = await addPhoto(file);
  sel = it.id;
  change(() => { it.img = imgId; it.face = it.type !== 'shelf'; });
  toast(it.type === 'shelf' ? 'Photo added' : 'Photo added and shown on the front panel');
}
const photoUrl = id => photos.get(id)?.src || '';

// ---------- view ----------
let scene;
// Rack only: the 3D view drops off-rack devices (except ones sitting on top of the rack) and every cable to them.
function inView(b) {
  if (!rackOnly) return b;
  const off = (b.off || []).filter(o => o.where === 'top');
  const keep = new Set([...b.items.flatMap(i => [i.id, ...(i.contents || []).map(c => c.id)]), ...off.map(o => o.id)]);
  return { ...b, off, links: (b.links || []).filter(l => keep.has(l.from) && keep.has(l.to)), allLinks: b.links }; // allLinks: patch cords still follow hidden cables
}
function renderScene() {
  if (mode === 'wiring') renderTrees($('#wiring'), build, { sel, filter: wfilter, onPick: id => select(id) });
  else scene?.set({ build: inView(build), sel, xray, labels, wires, photos, models, view });
  renderLegend($('#legend'), mode === 'wiring' ? build : inView(build), mode === 'wiring' ? { mode, filter: wfilter } : { mode, filter: wires });
}
// Key: open or folded, remembered.
{
  const shut = (() => { let v = null; try { v = localStorage.getItem('rackette.key'); } catch {} return v ? v === 'shut' : innerWidth < 760; })();
  const set = v => { $('#legend').classList.toggle('shut', v); $('#legendBtn').setAttribute('aria-expanded', !v); };
  set(shut);
  $('#legendBtn').addEventListener('click', () => { const v = !$('#legend').classList.contains('shut'); set(v); try { localStorage.setItem('rackette.key', v ? 'shut' : 'open'); } catch {} });
}
// 3D | Wiring: the wiring panel covers the view; the 3D scene catches up when it comes back.
$('#mode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.m === mode) return;
  mode = b.dataset.m; for (const x of $('#mode').children) x.classList.toggle('on', x === b);
  const w = mode === 'wiring';
  $('#view').classList.toggle('wmode', w); $('#wiring').hidden = !w; $('#wfilter').hidden = !w; 
  $('#view').setAttribute('aria-label', w ? 'Wiring diagram' : '3D rack view');
  if (!w) $('#wiring').innerHTML = '';
  renderScene();
});
$('#wfilter').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; wfilter = b.dataset.f; for (const x of $('#wfilter').children) x.classList.toggle('on', x === b); renderScene(); });

// ---------- elevation ----------
function renderSlots() {
  const el = $('#slots'), occ = occupancy(build), rocc = occupancy(build, null, 'rear'), anyRear = build.items.some(isRear), rows = [], ww = wireWarnMap(true);
  // With rear-mounted units the list gets a second column: front units on the left, rear ones beside them.
  const fcol = (u, h) => (anyRear && rocc.slice(u, u + h).some(Boolean) ? 'grid-column:2' : 'grid-column:2/-1');
  $('#unitsOut').textContent = build.units + 'U';
  for (let u = build.units; u >= 1; u--) {
    const r = build.units - u + 1;
    rows.push(`<span class="un" style="grid-row:${r}">${uLabel(build, u)}</span>`);
    if (!occ[u]) rows.push(`<button class="free${u === 1 || occ[u - 1] ? ' last' : ''}" style="grid-row:${r};${fcol(u, 1)}" data-u="${u}">+ Add at U${uLabel(build, u)}</button>`);
  }
  for (const it of build.items) {
    if (it.u + it.h - 1 > build.units) continue;
    const T = TYPES[it.type], top = build.units - (it.u + it.h - 1) + 1;
    const sub = [rangeLabel(build, it) + (isRear(it) ? ' rear' : ''), (it.name ? T.label : '') + (it.sub ? (it.name ? ' • ' : '') + it.sub : ''), it.type === 'storage' ? `${driveLayout(it).count} drives` : '', it.type === 'fan' ? `${fanLayout(it).count} × ${it.opts.size} mm` : '', it.contents.length && canHold(it.type) ? `${it.contents.length} behind` : ''].filter(Boolean).join(' · ');
    const wl = [...itemWarnings(it), ...(ww.get(it.id) || []), ...it.contents.flatMap(c => ww.get(c.id) || [])];
    const warn = wl.length ? `<svg class="warn" viewBox="0 0 24 24" role="img" aria-label="${esc(wl.join('; '))}"><title>${esc(wl.join('\n'))}</title><path d="M12 3 2 21h20zM12 10v5M12 18h.01"/></svg>` : '';
    rows.push(`<div class="unit${it.id === sel ? ' sel' : ''}${isRear(it) ? ' rear' : ''}" role="button" tabindex="0" data-id="${it.id}" style="grid-row:${top}/span ${it.h};${isRear(it) ? 'grid-column:3' : fcol(it.u, it.h)};--t:${T.tint}">
      ${icon(T.icon)}<span class="tx"><b>${esc(it.name || T.label)}</b>${it.h > 1 || true ? `<small>${esc(sub)}</small>` : ''}</span>
      ${warn}${it.img && photoUrl(it.img) && it.h > 1 ? `<img class="th" alt="" src="${photoUrl(it.img)}">` : ''}</div>`);
  }
  el.style.gridTemplateRows = `repeat(${build.units}, var(--row))`;
  el.style.gridTemplateColumns = anyRear ? '34px minmax(0,1.25fr) minmax(0,1fr)' : '';
  el.innerHTML = rows.join('');
  $('#offlist').innerHTML = (build.off || []).map(o => {
    const K = OFF[o.kind] || OFF.device, w = WHERE.find(x => x[0] === o.where)?.[1] || '';
    return `<div class="offr${o.id === sel ? ' sel' : ''}" role="button" tabindex="0" data-id="${o.id}" style="--t:${K.tint}">${icon(K.icon)}<b>${esc(o.name || K.label)}${o.sub ? `<i class="osub"> • ${esc(o.sub)}</i>` : ''}</b><small>${esc(w)}${o.where === 'away' && num(o.dist) ? ' · ' + fmtM(num(o.dist)) : ''}</small>${ww.has(o.id) ? `<svg class="warn" viewBox="0 0 24 24" role="img" aria-label="${esc(ww.get(o.id).join('; '))}"><title>${esc(ww.get(o.id).join('\n'))}</title><path d="M12 3 2 21h20zM12 10v5M12 18h.01"/></svg>` : ''}</div>`;
  }).join('') || '<p class="note" style="margin:0;padding:2px 2px 6px">Wall outlet, UPS, modem, USB radios, cameras…</p>';
}
// Triangles in the rack list: real problems only. A device with no power cable yet is just a rack still being wired.
function wireWarnMap(problemsOnly = false) { const m = new Map(); for (const w of wiringWarnings(build)) { if (problemsOnly && /no power cable|loose end/.test(w.s)) continue; if (!m.has(w.id)) m.set(w.id, []); m.get(w.id).push(w.s); } return m; }
$('#offlist').addEventListener('click', e => { const r = e.target.closest('.offr'); if (r) select(r.dataset.id); });
$('#offlist').addEventListener('keydown', e => { const r = e.target.closest('.offr'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(r.dataset.id); } });
$('#addOff').addEventListener('click', e => {
  showPop(e.currentTarget, OFF_GROUPS.map(([g, ks]) => `<h4 class="ph4">${g}</h4>` + ks.map(k => `<button data-k="${k}" style="--t:${OFF[k].tint}">${icon(OFF[k].icon, '')}${OFF[k].label}</button>`).join('')).join(''), d => {
    const o = newOff(d.k); change(() => build.off.push(o)); select(o.id);
  });
});
function renderUsage() {
  const s = stats(build);
  $('#usage').textContent = `${s.used} of ${build.units}U used · ${s.free}U free · ${build.depth} mm deep`;
  renderFlag();
}
// Bottom-right of the 3D view: anything over capacity (ports, outlets, watts, PoE). Loose ends and
// unpowered devices are left out: that's just a rack still being wired.
const flagged = () => wiringWarnings(build).filter(w => !/no power cable|loose end/.test(w.s));
function renderFlag() {
  const w = flagged(), el = $('#flag');
  el.hidden = !w.length;
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20zM12 10v5M12 18h.01"/></svg>${w.length} over capacity`;
  el.title = w.map(x => x.s).join('\n');
}
$('#flag').addEventListener('click', e => {
  const w = flagged(), N = nodes(build);
  showPop(e.currentTarget, `<h4 class="ph4">Over capacity</h4>` + w.map(x => `<button data-id="${esc(N.get(x.id) ? owner(N.get(x.id)) : '')}"><svg class="warn" viewBox="0 0 24 24"><path d="M12 3 2 21h20zM12 10v5M12 18h.01"/></svg>${esc(x.s)}</button>`).join(''), d => { if (d.id) select(d.id); });
});

// drag units in the elevation: the others make room live, in the list and in 3D
let drag = null;
$('#slots').addEventListener('pointerdown', e => {
  const el = e.target.closest('.unit'); if (!el || e.button) return;
  const it = find(el.dataset.id);
  if (isRear(it)) { select(it.id); return; } // rear units move with Bottom U in the inspector
  drag = { el, it, y: e.clientY, moved: false, row: el.parentElement.querySelector('.un').offsetHeight, plan: null, key: '' };
  el.setPointerCapture(e.pointerId);
});
$('#slots').addEventListener('pointermove', e => {
  if (!drag) return;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) < 4) return;
  if (!drag.moved) { drag.moved = true; drag.el.classList.add('drag'); $('#slots').classList.add('dragging'); }
  const it = drag.it, maxDy = (build.units - it.u - it.h + 1) * drag.row, minDy = -(it.u - 1) * drag.row;
  drag.el.style.transform = `translateY(${clamp(dy, -maxDy, -minDy)}px)`;
  const plan = reorder(build, it.id, it.u - Math.round(dy / drag.row));
  const key = [...plan].join();
  if (key === drag.key) return;
  drag.key = key; drag.plan = plan;
  for (const el of $('#slots').querySelectorAll('.unit')) {
    if (el === drag.el) continue;
    const o = find(el.dataset.id), nu = plan.get(o.id) ?? o.u;
    el.style.transform = `translateY(${(o.u - nu) * drag.row}px)`;
  }
  scene?.set({ build: inView({ ...build, items: build.items.map(i => (plan.has(i.id) ? { ...i, u: plan.get(i.id) } : i)) }), sel: it.id, xray, labels, wires, photos, models, view });
});
function applyPlan(plan) {
  if (!plan || build.items.every(i => !plan.has(i.id) || plan.get(i.id) === i.u)) return false;
  change(() => { for (const i of build.items) if (plan.has(i.id)) i.u = plan.get(i.id); });
  return true;
}
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null; $('#slots').classList.remove('dragging');
  if (!d.moved) { select(d.it.id); return; }
  sel = d.it.id;
  if (!applyPlan(d.plan)) { renderSlots(); renderScene(); }
  renderInsp();
}
$('#slots').addEventListener('pointerup', endDrag);
$('#slots').addEventListener('pointercancel', () => { drag = null; $('#slots').classList.remove('dragging'); renderSlots(); renderScene(); });
$('#slots').addEventListener('click', e => {
  const f = e.target.closest('.free'); if (f) openAdd(f, +f.dataset.u);
});
$('#slots').addEventListener('keydown', e => {
  const el = e.target.closest('.unit'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(el.dataset.id); }
});

// ---------- add popover ----------
const pop = $('#pop');
function closePop() { pop.hidden = true; pop.innerHTML = ''; }
function showPop(anchor, html, onClick) {
  pop.innerHTML = html; pop.hidden = false;
  const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = clamp(r.left, 8, innerWidth - pw - 8) + 'px';
  pop.style.top = (r.bottom + ph + 8 > innerHeight ? Math.max(8, r.top - ph - 4) : r.bottom + 4) + 'px';
  pop.onclick = e => { const b = e.target.closest('button'); if (b) { closePop(); onClick(b.dataset); } };
  pop.querySelector('button')?.focus();
}
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#addBtn,#menuBtn,.free,#addOff,[data-act=addl],#flag')) closePop(); });
function openAdd(anchor, u) {
  if (u == null) u = topFree(build);
  if (u == null) return toast('The rack is full: add units with + next to the height');
  const html = Object.entries(TYPES).map(([k, T]) => `<button data-t="${k}" style="--t:${T.tint}">${icon(T.icon, '')}${T.label}<small>${T.h}U</small></button>`).join('');
  showPop(anchor, html, d => addItem(d.t, u));
}
function addItem(type, u) {
  const p = placeAt(build, u, TYPES[type].h);
  if (!p) return toast('That slot is taken');
  const it = newItem(type, p.u, p.h);
  if (type === 'storage' && p.h < TYPES.storage.h) it.opts.grid = 'auto';
  change(() => build.items.push(it));
  select(it.id);
  if (p.h < TYPES[type].h) toast(`Only ${p.h}U free there, so it's ${p.h}U for now`);
}

// ---------- selection ----------
function select(id) {
  sel = id && (find(id) || findOff(id)) ? id : null;
  openLink = null;
  renderSlots(); renderScene(); renderInsp();
}

// ---------- inspector ----------
function itemWarnings(it) {
  const w = [];
  if (num(it.depth) > build.depth - 5 && it.type !== 'blank') w.push(`${num(it.depth)} mm deep; the rack is ${build.depth} mm`);
  if (it.type === 'storage') {
    const L = driveLayout(it), d = DRIVES[it.opts.drive] || DRIVES['3.5'];
    if (L.tooWide) w.push(`${L.cols} across doesn't fit: the most that fit side by side is ${L.fit.maxCols}`);
    else if (!L.ok) w.push(`${L.rows} ${L.rows > 1 ? 'rows need' : 'row needs'} ${L.need}U`);
    if (!L.count) w.push(`No ${d.name} fits ${it.opts.orient === 'upright' ? 'upright' : 'flat'} in ${it.h}U`);
    if (num(it.depth) < d.d + 8) w.push(`Drives are ${d.d} mm long; the unit is ${num(it.depth)} mm deep`);
  }
  if (it.type === 'fan') {
    const L = fanLayout(it);
    if (L.tooWide) w.push(`${L.cols} across doesn't fit: ${L.fit.maxCols} × ${it.opts.size} mm fit side by side`);
    else if (!L.ok) w.push(`${L.rows} ${L.rows > 1 ? 'rows need' : 'row needs'} ${L.need}U`);
    if (!L.count) w.push(`A ${it.opts.size} mm fan needs ${L.need}U`);
  }
  if (canHold(it.type) && it.contents.length) w.push(...contentsLayout(it).warn);
  // A front and a rear unit in the same U must not meet in the middle.
  for (const o of build.items) {
    if (o === it || faceOf(o) === faceOf(it) || o.u > it.u + it.h - 1 || it.u > o.u + o.h - 1) continue;
    const need = num(it.depth) + num(o.depth);
    if (need > build.depth) w.push(`Runs into ${o.name || TYPES[o.type].label} on the ${faceOf(o)} rails: ${num(it.depth)} + ${num(o.depth)} mm > ${build.depth} mm deep`);
  }
  return w;
}

const field = (label, html, id) => `<div class="f"><label${id ? ` for="${id}"` : ''}>${label}</label>${html}</div>`;
const seg = (key, cur, opts) => `<div class="segi" role="group">${opts.map(([v, l]) => `<button type="button" data-seg="${key}" data-v="${esc(v)}" class="${String(cur) === String(v) ? 'on' : ''}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
const stepper = (key, v, label) => `<div class="step" role="group" aria-label="${label}"><button type="button" data-step="${key}" data-d="-1" aria-label="Less">−</button><input type="number" data-k="${key}" value="${v}" aria-label="${label}"><button type="button" data-step="${key}" data-d="1" aria-label="More">+</button></div>`;
const swatches = (key, cur, map) => `<div class="sw">${Object.entries(map).map(([k, c]) => `<button type="button" data-seg="${key}" data-v="${k}" title="${k}" aria-label="${k}" style="background:${c}" class="${cur === k ? 'on' : ''}"></button>`).join('')}${key === 'color' ? `<input type="color" data-k="color" value="${/^#/.test(cur) ? cur : '#5a6270'}" title="Custom colour" aria-label="Custom colour">` : ''}</div>`;

// The unit panel: a header that says what it is and where, then tabs so only one kind of setting shows at once.
let inspTab = 'item', offTab = 'item';
const PORT_TYPES = new Set(['network', 'patch', 'power', 'ups', 'io']);
const tabBar = (list, cur) => `<div class="itabs" role="tablist" aria-label="Settings">${list.map(([k, l, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === cur}" class="${k === cur ? 'on' : ''}">${l}${n ? ` <span class="ct">${n}</span>` : ''}</button>`).join('')}</div>`;
const closeBtn = `<button class="ib" data-act="close" title="Back to rack (Esc)" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
const sumRow = (text, dup, del) => `<div class="isum"><span>${esc(text)}</span>
      <button class="ib sm" data-act="${dup}" title="Duplicate (Ctrl+D)" aria-label="Duplicate"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg></button>
      <button class="ib sm" data-act="${del}" title="Remove (Delete)" aria-label="Remove"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></div>`;
const warnBox = warns => (warns.length ? `<div class="iwarn" role="status">${warns.map(w => `<p>${esc(w)}</p>`).join('')}</div>` : '');
const linkOut = v => (isUrl(v) ? `<a class="link" href="${esc(v.trim())}" target="_blank" rel="noopener noreferrer">${esc(new URL(v.trim()).hostname.replace(/^www\./, ''))} ↗</a>` : '');
const mm = v => Math.round(v * 10) / 10;

function renderInsp() {
  const el = $('#insp');
  const it = sel && find(sel);
  if (!it) { const off = sel && findOff(sel); return off ? renderOff(off) : renderSummary(); }
  const T = TYPES[it.type], P = productOf(it), choices = productsFor(it.type);
  const ids = new Set([it.id, ...(canHold(it.type) ? it.contents.map(c => c.id) : [])]), ww = wireWarnMap();
  const warns = [...itemWarnings(it), ...[...ids].flatMap(id => ww.get(id) || [])];
  const nCables = build.links.filter(l => ids.has(l.from) || ids.has(l.to)).length;
  const inside = canHold(it.type) && (it.contents.length || ['shelf', 'screen', 'compute', 'custom', 'fan', 'blank'].includes(it.type));
  const tabs = [['item', 'Item'], ['fit', 'Fit'], ['ports', 'Ports'], ...(inside ? [['inside', 'Inside', it.contents.length]] : []), ['cables', 'Cables', nCables]];
  if (!tabs.some(t => t[0] === inspTab)) inspTab = 'item';
  const size = P ? `${mm(P.w)} × ${mm(P.d)} × ${mm(P.h)} mm` : `${it.depth} mm deep`;
  const summary = [rangeLabel(build, it), isRear(it) ? 'rear rails' : 'front rails', size, num(it.watts) ? `${num(it.watts)} W` : ''].filter(Boolean).join(' · ');
  const body = {
    item: () => `
      ${choices.length || P ? field('Product', `<select id="f-prod" data-k="product" aria-label="Real product"><option value="">None: draw it from the settings</option>${choices.map(([k, p]) => `<option value="${k}"${it.product === k ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`, 'f-prod') : ''}
      ${P ? `<p class="note">${esc(P.note)} Drawn at its real size in a mounting plate.</p>` : (() => {
        const n = (it.name + ' ' + it.link).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
        const hit = choices.find(([k, p]) => [p.name, p.short, k.replace(/-/g, ' ')].some(x => n.includes(x.toLowerCase().replace(/[^a-z0-9]+/g, ' '))));
        return hit ? `<p class="note">This looks like a ${esc(hit[1].name)}. <button class="btn sm" data-act="useprod" data-v="${hit[0]}">Use the real model</button></p>` : '';
      })()}
      ${field('Type', `<select data-k="type" aria-label="Unit type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === it.type ? ' selected' : ''}>${t.label}</option>`).join('')}</select>`)}
      ${field('Subtitle', `<input type="text" id="f-sub" data-k="sub" value="${esc(it.sub || '')}" placeholder="Where or what for, e.g. Office, Media server">`, 'f-sub')}
      ${field('Link', `<textarea id="f-link" data-k="link" rows="2" placeholder="Paste a product link or description">${esc(it.link)}</textarea>`, 'f-link')}
      ${linkOut(it.link) ? `<div class="f"><span></span>${linkOut(it.link)}</div>` : ''}
      <div class="f2">${field('Price $', `<input type="number" data-k="price" value="${esc(it.price)}" min="0" step="1" aria-label="Price">`)}${field('Watts', `<input type="number" data-k="watts" value="${esc(it.watts)}" min="0" step="1" aria-label="Watts">`)}</div>
      ${it.type === 'power' || it.type === 'ups' ? '' : field('Power in', seg('psu', it.psu || '', ADAPTERS))}
      ${field('Notes', `<textarea data-k="notes" rows="2" aria-label="Notes">${esc(it.notes)}</textarea>`)}
      <div class="sec"><h3>Photo</h3>
        <div class="photo${it.img ? ' has' : ''}" data-drop="item" tabindex="0" role="button" aria-label="Photo of the real item">
          ${it.img ? `<img alt="Photo of ${esc(it.name || T.label)}" src="${photoUrl(it.img)}">` : 'Drop, paste (Ctrl+V) or click to add a photo of the real thing'}
        </div>
        ${it.img ? `<div class="prow">${it.type !== 'shelf' ? `<label class="chk"><input type="checkbox" data-k="face"${it.face ? ' checked' : ''}> Show on the front panel</label>` : ''}<span class="sp"></span><button class="btn sm" data-act="photo">Replace</button><button class="btn sm bad" data-act="unphoto">Remove</button></div>` : ''}
      </div>`,
    fit: () => `
      <div class="f2">${field('Bottom U', stepper('u', uLabel(build, it.u), 'Bottom U'))}${field('Height', stepper('h', it.h, 'Height in U'))}</div>
      ${field('Rails', seg('mount', faceOf(it), [['front', 'Front'], ['rear', 'Rear']]))}
      ${field('Depth', `<input type="number" id="f-depth" data-k="depth" value="${it.depth}" min="1" step="5" aria-label="Depth in mm">`, 'f-depth')}
      ${field(P ? 'Plate' : 'Colour', swatches('color', it.color, COLORS))}
      ${PORT_TYPES.has(it.type) ? '' : typeSection(it)}
      ${modelSection(it)}`,
    ports: () => `
      ${P && it.type === 'network' && !num(it.opts.ports) ? `<div><h3>Plate keystones</h3>${field('Keystones', stepper('opts.keys', num(it.opts.keys), 'Keystones printed into the plate beside it'))}
        <p class="note">A mini patch in the ${esc(P.short)}'s plate, wired to the nearest switch. Cables from gear in the rack (an uplink, a mini PC) come through these; house runs stay on the patch panel.</p></div>` : ''}
      ${P && it.type === 'network' ? `<div><h3>${esc(P.kind)} ports</h3><p class="note">${num(it.opts.ports) ? `${num(it.opts.ports)} numbered RJ45 on the front${P.poe ? `, ${P.poe.ports} with PoE+ (${P.poe.w} W budget)` : ''}, as on the real ${esc(P.short)}.` : `None on the front: every jack on the ${esc(P.short)} is on the back.`}</p></div>`
        : PORT_TYPES.has(it.type) ? typeSection(it).replace('<div class="sec">', '<div>') : ''}
      <div class="sec"><h3>Other jacks</h3>
      ${P ? `<p class="note">Set by the ${esc(P.short)}: ${esc(portCounts(parsePorts(it.io.back)) || 'none')} on the back${it.io.front ? `, ${esc(portCounts(parsePorts(it.io.front)))} on the front` : ''}. Choose no product on the Item tab to edit them.</p>` : `
        ${field('Front', `<input type="text" id="f-iof" data-k="io.front" value="${esc(it.io.front)}" placeholder="${it.type === 'io' ? 'usbc, 2x usba, hdmi' : 'none'}">`, 'f-iof')}
        ${field('Rear', `<input type="text" id="f-iob" data-k="io.back" value="${esc(it.io.back)}" placeholder="e.g. iec, rj45, dc">`, 'f-iob')}
        <p class="note">Comma list: usbc, usba, hdmi, dp, rj45, sfp, power, iec, dc, audio, sd, fan, switch. Use “2x usba” for several.</p>`}</div>`,
    inside: () => contentsSection(it).replace('<div class="sec">', '<div>'),
    cables: () => cablesSection(ids, it.contents.length && canHold(it.type) ? it.contents[0].id : it.id).replace('<div class="sec">', '<div>'),
  };
  el.innerHTML = `
    <div class="ih" style="--t:${T.tint}">${icon(T.icon)}
      <input type="text" class="ttl" id="f-name" data-k="name" value="${esc(it.name)}" placeholder="${esc(T.label)}" aria-label="Name">${closeBtn}
    </div>
    ${sumRow(summary, 'dup', 'del')}
    ${warnBox(warns)}
    ${tabBar(tabs, inspTab)}
    <div class="ipane" role="tabpanel">${body[inspTab]()}</div>`;
}

const modelMode = m => m.mode || (m.replace === false ? 'extra' : 'unit');
// Model files already used somewhere in this rack, to reuse without dropping the file again.
function rackModels(skip) {
  const seen = new Map();
  for (const i of build.items) for (const m of [i.model, ...i.contents.map(c => c.model)]) if (m && m.id !== skip && !seen.has(m.id)) seen.set(m.id, m);
  return [...seen.values()];
}
function modelSection(it) {
  const m = it.model;
  if (!m) {
    const reuse = rackModels();
    return `<div class="photo model" data-drop="model" tabindex="0" role="button" aria-label="Add a 3D model" style="margin-top:8px;min-height:44px">Drop or click to add an STL / 3MF of the printed panel, cover or shelf</div>
      ${reuse.length ? `<div class="f" style="margin-top:6px"><label for="reuse">Or reuse</label><select id="reuse" data-reuse="1"><option value="">A model already in this rack…</option>${reuse.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</select></div>` : ''}`;
  }
  const p = models.get(mkey(m)), sz = p ? sizeOf(p.parts, rotMatrix(m.rot, num(m.scale, 1) || 1)).map(v => Math.round(v)) : null;
  const hasColors = p && p.parts.some(x => x.color);
  return `<div class="sec"><h3>3D model</h3>
    <p class="note" style="margin:0 0 6px"><b>${esc(m.name)}</b>${p ? ` · ${sz.join(' × ')} mm · ${p.tris.toLocaleString()} triangles` : ' · loading…'}</p>
    ${p?.choices?.length ? field(p.choices[0].label ? 'Plate' : 'Object', `<select data-m="pick" aria-label="Which plate or object">${p.choices.map(c => `<option value="${esc(c.id)}"${c.id === m.pick ? ' selected' : ''}>${esc(c.label ? `${c.label}: ${c.name}` : c.name)}</option>`).join('')}</select>`) : ''}
    ${sz && Math.abs(Math.ceil((sz[1] - 1) / U) - it.h) >= 1 ? `<p class="note w">It's ${sz[1]} mm tall, so it takes ${Math.max(1, Math.ceil((sz[1] - 1) / U))}U; this unit is ${it.h}U. <button class="btn sm" data-act="mfitU">Match</button></p>` : ''}
    ${sz && sz[0] > 262 ? `<p class="note w">It's ${sz[0]} mm wide: is this a 19″ panel? A 10″ panel is 254 mm.</p>` : sz && sz[0] < 200 && it.type !== 'shelf' ? `<p class="note">It's ${sz[0]} mm wide: a 6″ panel is about 155 mm, a 10″ panel 254 mm.</p>` : ''}
    <div class="prow" style="margin:0 0 6px"><span class="l note" style="margin:0">Rotate</span>
      <button class="btn sm" data-mrot="0" title="Quarter turn around the side-to-side axis">↻ X</button><button class="btn sm" data-mrot="1" title="Quarter turn around the vertical axis">↻ Y</button><button class="btn sm" data-mrot="2" title="Quarter turn around the front-to-back axis">↻ Z</button>
      <button class="btn sm" data-act="mauto" title="Guess the orientation from the unit's size">Auto</button></div>
    <div class="dims" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px">
      ${['X', 'Y', 'Z'].map((a, i) => `<label class="note" style="display:flex;flex-direction:column;gap:2px;margin:0">Nudge ${a}<input type="number" step="1" data-m="off.${i}" value="${num(m.off?.[i])}"></label>`).join('')}
      <label class="note" style="display:flex;flex-direction:column;gap:2px;margin:0">Scale<input type="number" step="0.01" min="0.01" data-m="scale" value="${num(m.scale, 1)}"></label></div>
    ${field('Model is', seg('m.mode', modelMode(m), [['unit', 'Whole unit'], ['front', 'Front cover'], ['extra', 'Extra part']]))}
    <p class="note" style="margin:-3px 0 6px">${{ unit: 'Replaces the drawn panel and body. Drives and items behind still show.', front: 'Replaces only the drawn front panel. The body, drives and items behind stay.', extra: 'Drawn on top of the unit, which stays as it is.' }[modelMode(m)]}</p>
    <div class="prow">
      ${hasColors ? `<label class="chk"><input type="checkbox" data-m="fileColors"${m.fileColors !== false ? ' checked' : ''}> File colours</label>` : ''}
      <span class="sp"></span><button class="btn sm" data-act="model">Replace</button><button class="btn sm bad" data-act="unmodel">Remove</button></div>
    <p class="note">Its front sits flush with the rack face and its bottom on U${uLabel(build, it.u)}. Use ↻ if it faces the wrong way.</p></div>`;
}

const holeSize = o => field('Holes', seg('opts.holes', o.holes || 'm', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]));

function typeSection(it) {
  const o = it.opts;
  const body = {
    screen: () => field('Diagonal″', `<input type="number" data-k="opts.size" value="${o.size}" min="2" max="20" step="0.1">`) + field('Aspect', seg('opts.aspect', o.aspect, [['16:9', '16:9'], ['16:10', '16:10'], ['16:5', '16:5'], ['5:3', '5:3'], ['4:3', '4:3'], ['32:9', 'Bar']])),
    network: () => field('Kind', seg('opts.kind', o.kind, [['Switch', 'Switch'], ['Router', 'Router'], ['Firewall', 'Firewall'], ['Access point', 'AP']])) +
      `<div class="f2">${field('RJ45', stepper('opts.ports', o.ports, 'RJ45 ports'))}${field('SFP', stepper('opts.sfp', o.sfp, 'SFP cages'))}</div>` +
      field('', `<label class="chk"><input type="checkbox" data-k="opts.poe"${o.poe ? ' checked' : ''}> PoE</label>`) +
      (o.poe ? `<div class="f2">${field('PoE budget W', `<input type="number" data-k="opts.poeW" value="${esc(o.poeW)}" min="0" step="1">`)}${field('PoE ports', `<input type="number" data-k="opts.poePorts" value="${esc(o.poePorts)}" min="0" step="1">`)}</div>` : ''),
    patch: () => {
      const sws = build.items.filter(i => i.type === 'network');
      return field('Ports', stepper('opts.ports', o.ports, 'Keystone ports'))
        + field('Patched to', `<select data-k="opts.to" aria-label="Switch these ports run to"><option value="auto"${(o.to || 'auto') === 'auto' ? ' selected' : ''}>Nearest switch</option><option value="none"${o.to === 'none' ? ' selected' : ''}>No cables</option>${sws.map(s => `<option value="${s.id}"${o.to === s.id ? ' selected' : ''}>${esc(rangeLabel(build, s))} · ${esc(s.name || 'Switch')}</option>`).join('')}</select>`)
        + (o.to !== 'none' ? field('Cabled', stepper('opts.cabled', o.cabled ?? o.ports, 'Cabled ports')) + field('From port', stepper('opts.at', o.at || 1, 'First switch port the cables plug into')) + field('Cable', `<div class="sw">${Object.entries(CABLE_COLORS).map(([k, c]) => `<button type="button" data-seg="opts.cable" data-v="${k}" title="${k}" aria-label="${k}" style="background:${c}" class="${(o.cable || 'blue') === k ? 'on' : ''}"></button>`).join('')}<button type="button" data-seg="opts.cable" data-v="rainbow" title="rainbow" aria-label="rainbow" style="background:conic-gradient(#2f7fe0,#3fbf6f,#f2c230,#e8833a,#d9473f,#9b6bd6,#2f7fe0)" class="${o.cable === 'rainbow' ? 'on' : ''}"></button></div>`) : '')
        + (o.to !== 'none' && sws.length > 1 ? field('Then to', `<select data-k="opts.to2" aria-label="Second switch the next ports run to"><option value=""${!o.to2 ? ' selected' : ''}>Nothing</option>${sws.filter(s => s.id !== o.to).map(s => `<option value="${s.id}"${o.to2 === s.id ? ' selected' : ''}>${esc(rangeLabel(build, s))} · ${esc(s.name || 'Switch')}</option>`).join('')}</select>`) + (o.to2 ? field('Cabled', stepper('opts.cabled2', o.cabled2 ?? 0, 'Ports cabled to the second switch')) + field('From port', stepper('opts.at2', o.at2 || 1, 'First port on the second switch')) : '') : '')
        + (o.to !== 'none' && !sws.length ? `<p class="note">Add a switch and cables run to it.</p>` : '')
        + `<p class="note">Show or hide cables under the 3D view.</p>`;
    },
    io: () => `<p class="note">Set the ports in I/O → Front below; they fill this panel.</p>`,
    storage: () => storageSection(it),
    fan: () => fanSection(it),
    compute: () => field('Kind', seg('opts.kind', o.kind, [['Mini PC', 'Mini PC'], ['SBC', 'SBC'], ['Server', 'Server'], ['Blades', 'Blades']])) + field('Nodes', stepper('opts.nodes', o.nodes, 'Nodes side by side')),
    power: () => field('Outlets', stepper('opts.outlets', o.outlets, 'Outlets')) + field('Outlets on', seg('opts.face', o.face === 'rear' ? 'rear' : 'front', [['front', 'Front'], ['rear', 'Rear']])) + trayField(it) + field('Type', seg('opts.style', o.style, [['us', 'US'], ['eu', 'EU'], ['uk', 'UK'], ['usb', 'USB-C PD']])) + field('Max W', `<input type="number" data-k="opts.maxW" value="${esc(o.maxW)}" min="0" step="10" placeholder="Rated load">`),
    ups: () => field('Outlets', stepper('opts.outlets', o.outlets, 'Outlets')) + field('Max W', `<input type="number" data-k="opts.maxW" value="${esc(o.maxW)}" min="0" step="10" placeholder="Rated watts">`) + outletMap(it.id),
    shelf: () => field('Front', seg('opts.lip', o.lip === 'vent' ? 'vslot' : o.lip, [['open', 'Open'], ...VENT_STYLES])) + (o.lip !== 'open' ? holeSize(o) : ''),
    blank: () => field('Style', seg('opts.style', o.style, [['solid', 'Solid'], ...VENT_STYLES, ['brush', 'Brush strip']])) + (VENT_STYLES.some(v => v[0] === o.style) ? holeSize(o) : '') + `<p class="note">For an exact printed design, drop its STL or 3MF above. With a multi-plate 3MF you pick the plate.</p>`,
  }[it.type];
  return body ? `<div class="sec"><h3>${TYPES[it.type].label}</h3>${body()}</div>` : '';
}

function gridPicker(it, L, status) {
  const fit = L.fit;
  const gw = clamp(Math.max(fit.maxCols, L.cols) + 1, 3, 9), gh = clamp(Math.max(fit.maxRows, L.rows) + 1, 2, 8);
  let cells = '';
  for (let r = 1; r <= gh; r++) for (let c = 1; c <= gw; c++) {
    const hi = c <= L.cols && r <= L.rows, inFit = c <= fit.maxCols && r <= fit.maxRows;
    cells += `<button type="button" data-grid="${c}x${r}" class="${inFit ? 'fit' : ''}${hi ? ' hi' : ''}${hi && !inFit ? ' out' : ''}" aria-label="${c} across, ${r} high"></button>`;
  }
  return field('Layout', seg('opts.grid', it.opts.grid === 'auto' ? 'auto' : 'grid', [['auto', 'Fill the space'], ['grid', 'Pick a grid']]))
    + `<div class="f"><span class="l">Grid</span><div><div class="gp" style="grid-template-columns:repeat(${gw},22px)" aria-label="Across and high">${cells}</div>
        <p class="note${L.ok ? '' : ' w'}">${status}</p></div></div>`;
}
function fanSection(it) {
  const o = it.opts, L = fanLayout(it), fit = L.fit;
  const status = L.ok
    ? `${L.cols} across × ${L.rows} high = <b>${L.count}</b> fan${L.count === 1 ? '' : 's'}. Up to ${fit.maxCols} × ${fit.maxRows} fit in ${it.h}U.`
    : L.tooWide ? `Only ${fit.maxCols} fit side by side; try a smaller fan.`
    : `${L.rows} high needs ${L.need}U. <button class="btn sm" data-act="fitU">Make it ${L.need}U</button>`;
  const big = FAN_SIZES.filter(s => s > fit.f.w && packNeedU(s, it) === it.h);
  return field('Size mm', seg('opts.size', o.size, FAN_SIZES.map(s => [s, String(s)])))
    + (L.count && big.length ? `<p class="note" style="margin:-2px 0 7px 94px">${big.join(' / ')} mm also ${big.length > 1 ? 'fit' : 'fits'} in ${it.h}U.</p>` : '')
    + field('Thickness', seg('opts.thick', o.thick, [[10, '10'], [15, '15'], [25, '25'], [38, '38']]))
    + gridPicker(it, L, status)
    + field('Guard', seg('opts.guard', o.guard, [['grill', 'Grill'], ['open', 'Open'], ['filter', 'Dust filter']]))
    + field('Airflow', seg('opts.airflow', o.airflow, [['in', 'Intake'], ['out', 'Exhaust']]))
    + field('Blades', seg('opts.color', o.color, [['black', 'Black'], ['grey', 'Grey'], ['white', 'White']]));
}
// Smallest U that holds one fan of size s.
function packNeedU(s, it) { return fanLayout({ ...it, opts: { ...it.opts, size: s, grid: 'grid', cols: 1, rows: 1 } }).need; }

function storageSection(it) {
  const o = it.opts, L = driveLayout(it), fit = L.fit;
  const tb = L.count * num(o.tb);
  const status = L.ok
    ? `${L.cols} across × ${L.rows} high = <b>${L.count}</b> drive${L.count === 1 ? '' : 's'}${tb ? ` · ${tb} TB raw` : ''}. Up to ${fit.maxCols} × ${fit.maxRows} fit in ${it.h}U.`
    : L.tooWide ? `Only ${fit.maxCols} fit side by side${it.opts.orient === 'flat' ? '; try Upright' : ''}.`
    : `${L.rows} high needs ${L.need}U. <button class="btn sm" data-act="fitU">Make it ${L.need}U</button>`;
  return field('Drive', seg('opts.drive', o.drive, Object.entries(DRIVES).map(([k, d]) => [k, d.name])))
    + field('Lying', seg('opts.orient', o.orient, [['flat', 'Flat'], ['upright', 'Upright']]))
    + gridPicker(it, L, status)
    + field('Front', seg('opts.cover', o.cover, [['open', 'Uncovered'], ['bays', 'Hot-swap bays'], ...VENT_STYLES]))
    + (o.cover !== 'open' && o.cover !== 'bays' ? holeSize(o) : '')
    + field('TB each', `<input type="number" data-k="opts.tb" value="${esc(o.tb)}" min="0" step="1">`);
}

// Where the bricks on this PDU's outlets sit: behind the PDU, or in another unit (a fan panel, a shelf).
function trayField(it) {
  const hosts = build.items.filter(x => x !== it && canHold(x.type) && x.type !== 'power').sort((a, b) => b.u - a.u), cur = trayHost(build, it)?.id || '';
  if (!hosts.length) return '';
  return field('Bricks in', `<select data-k="opts.tray" aria-label="Where this PDU's power bricks sit"><option value="">Behind the PDU</option>${hosts.map(x => `<option value="${x.id}"${cur === x.id ? ' selected' : ''}>${esc(rangeLabel(build, x))} · ${esc(x.name || TYPES[x.type].label)}</option>`).join('')}</select>`);
}

function contentsSection(it) {
  const holders = [...build.items].filter(x => x !== it && canHold(x.type)).sort((a, b) => b.u - a.u);
  const moveSel = holders.length ? `<select data-c="move" aria-label="Move to another unit" title="Move to another unit" class="mv"><option value="">Move…</option>${holders.map(x => `<option value="${x.id}">${esc(rangeLabel(build, x))} · ${esc(x.name || TYPES[x.type].label)}</option>`).join('')}</select>` : '';
  const boxes = it.contents.map((c, i) => `
    <div class="box" data-ci="${i}">
      <div class="bh"><input type="text" data-c="name" value="${esc(c.name)}" placeholder="Item ${i + 1}" aria-label="Item name">${moveSel}
        <button class="ib" data-cact="up" aria-label="Move left" title="Move left"${i ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <button class="ib" data-cact="del" aria-label="Remove item" title="Remove"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="dims"><label>Width mm<input type="number" data-c="w" value="${c.w}" min="5"></label><label>Height mm<input type="number" data-c="h" value="${c.h}" min="2"></label><label>Depth mm<input type="number" data-c="d" value="${c.d}" min="5"></label></div>
      <input type="text" data-c="sub" value="${esc(c.sub || '')}" placeholder="Subtitle: where or what for" aria-label="Item subtitle" style="margin-bottom:6px">
      <input type="text" data-c="link" value="${esc(c.link)}" placeholder="Link or description" aria-label="Item link" style="margin-bottom:6px">
      <input type="text" data-c="io" value="${esc(c.io)}" placeholder="Ports, e.g. dc, rj45, 3x usba" aria-label="Item ports" style="margin-bottom:6px">
      <div class="bt">${swatches('c.color', c.color, COLORS)}<span class="sp"></span>
        ${c.img && photoUrl(c.img) ? `<img alt="" src="${photoUrl(c.img)}">` : ''}<button class="btn sm" data-cact="photo">${c.img ? 'Photo ✓' : 'Photo'}</button><button class="btn sm" data-cact="model" title="Attach an STL or 3MF">${c.model ? 'Model ✓' : 'STL/3MF'}</button></div>
      ${c.model ? `<div class="bt" style="margin-top:6px"><span class="note" style="margin:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.model.name)}</span><button class="btn sm" data-cact="crot" data-ax="0">↻X</button><button class="btn sm" data-cact="crot" data-ax="1">↻Y</button><button class="btn sm" data-cact="crot" data-ax="2">↻Z</button><button class="btn sm bad" data-cact="cunmodel" aria-label="Remove model">✕</button></div>` : ''}
      <div class="f2" style="margin-top:6px"><input type="number" data-c="price" value="${esc(c.price)}" placeholder="Price $" aria-label="Price"><input type="number" data-c="watts" value="${esc(c.watts)}" placeholder="Watts" aria-label="Watts"></div>
      <div class="segi" role="group" aria-label="Power in" style="margin-top:6px">${ADAPTERS.map(([v, l]) => `<button type="button" data-seg="c.psu" data-v="${v}" class="${(c.psu || '') === v ? 'on' : ''}" aria-pressed="${(c.psu || '') === v}">${l}</button>`).join('')}</div>
    </div>`).join('');
  return `<div class="sec"><h3>Behind the panel <span class="sp"></span><button class="btn sm" data-act="addc">+ Item</button></h3>
    ${boxes || `<p class="note">Nothing on this ${it.type === 'shelf' ? 'shelf' : 'unit'} yet. Add mini PCs, a router or a hub that sits behind the panel.${it.type === 'fan' ? ' To put power bricks here, pick this unit under Bricks in on the PDU.' : ''}</p>`}
    ${it.contents.length ? `<p class="note">Items line up left to right; one that doesn't fit the width starts a row further back.</p>` : ''}</div>`;
}

// ---------- cables ----------
const lseg = (key, cur, opts) => `<div class="segi" role="group">${opts.map(([v, l]) => `<button type="button" data-lseg="${key}" data-v="${esc(v)}" class="${String(cur) === String(v) ? 'on' : ''}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
function addCable(anchor, end) {
  const opts = [['power', 'in', 'Power in', 'from an outlet, UPS or PDU'], ['power', 'out', 'Powers…', 'another device'], ['eth', 'out', 'Ethernet', ''], ['usb', 'out', 'USB', 'this end is the host'], ['video', 'out', 'HDMI / DP', ''], ['other', 'out', 'Other', '']];
  showPop(anchor, opts.map(([k, d, l, s]) => `<button data-k="${k}" data-d="${d}" style="--t:${KINDS[k].color}"><i class="dot" style="--c:${KINDS[k].color}"></i>${l}${s ? `<small>${s}</small>` : ''}</button>`).join(''), d => {
    const l = d.d === 'in' ? newLink(d.k, '', end) : newLink(d.k, end, '');
    if (d.k === 'power' && d.d === 'in') { const src = (build.off || []).find(o => o.kind === 'ups') || build.items.find(i => i.type === 'power' || i.type === 'ups') || (build.off || []).find(o => o.kind === 'outlet'); if (src && src.id !== end) l.from = src.id; }
    openLink = l.id; change(() => build.links.push(l));
  });
}
// UPS outlet map: one chip per outlet, green = battery + surge, amber = surge only. Click to switch; used outlets
// show what's plugged in.
function outletMap(id) {
  const N = nodes(build), n = N.get(id), B = batteryOf(n);
  if (!B || !B.outlets) return '';
  const plugged = new Map();
  for (const l of build.links) if (l.from === id && l.kind === 'power' && l.fp) plugged.set(l.fp.replace(/^Rear /, ''), N.get(l.to)?.name || 'a device');
  const chips = [], ranges = k => { const xs = []; for (let i = 1; i <= B.outlets; i++) if (B.set.has(i) === (k === 'b')) xs.push(i);
    return xs.reduce((a, i) => { const r = a.at(-1); if (r && r[1] === i - 1) r[1] = i; else a.push([i, i]); return a; }, []).map(([x, y]) => (x === y ? x : `${x}–${y}`)).join(', '); };
  for (let i = 1; i <= B.outlets; i++) {
    const bat = B.set.has(i), who = plugged.get('Outlet ' + i);
    chips.push(`<button type="button" class="oc ${bat ? 'bat' : 'srg'}${who ? ' used' : ''}" data-bat="${i}" aria-pressed="${bat}" title="Outlet ${i}: ${bat ? 'battery + surge' : 'surge only'}${who ? ' · ' + esc(who) : ' · free'} (click to switch)">${i}</button>`);
  }
  const used = k => [...plugged.keys()].filter(p => { const m = /^Outlet (\d+)$/.exec(p); return m && B.set.has(+m[1]) === (k === 'b'); }).length;
  return `<div class="f"><span class="l">Outlet map</span><div class="omap">${chips.join('')}</div></div>
    <p class="note" style="margin:-2px 0 7px"><i class="ok bat"></i>Battery + surge: ${ranges('b') || 'none'}${B.battery ? ` (${used('b')} used)` : ''}<br><i class="ok srg"></i>Surge only, off in an outage: ${ranges('s') || 'none'}${B.surge ? ` (${used('s')} used)` : ''}<br>Click an outlet to switch it. Filled = something plugged in.</p>`;
}
function nodeSelect(key, cur, N) {
  const opt = (id, label) => `<option value="${id}"${id === cur ? ' selected' : ''}>${esc(label)}</option>`;
  const rack = [...build.items].sort((a, b) => b.u - a.u).flatMap(it => [opt(it.id, `${rangeLabel(build, it)} · ${N.get(it.id).name}`), ...(canHold(it.type) ? it.contents.map(c => opt(c.id, `   ↳ ${N.get(c.id).name}`)) : [])]);
  const off = (build.off || []).map(o => opt(o.id, N.get(o.id).name));
  return `<select data-l="${key}" aria-label="Device">${opt('', 'Choose…')}<optgroup label="In the rack">${rack.join('')}</optgroup>${off.length ? `<optgroup label="Off the rack">${off.join('')}</optgroup>` : ''}</select>`;
}
function portSelect(key, l, id, N) {
  const n = N.get(id); if (!n) return '';
  const cur = l[key], used = new Set();
  for (const x of build.links) if (x !== l) { if (x.from === id && x.fp) used.add(x.fp); if (x.to === id && x.tp) used.add(x.tp); }
  const ps = portsOf(n), extra = extraPorts(n, l.kind, key === 'fp' ? 'from' : 'to').filter(x => !ps.some(p => p.label === x));
  if (cur && !ps.some(p => p.label === cur) && !extra.includes(cur)) extra.unshift(cur);
  const o = (v, label) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  return `<select data-l="${key}" aria-label="Port"><option value="">Any port</option>${ps.map(p => { const ob = outletBackup(n, p.label); return o(p.label, p.label + (ob === 'battery' ? ' · battery' : ob === 'surge' ? ' · surge only' : '') + (used.has(p.label) ? ' (used)' : '')); }).join('')}${extra.length ? `<optgroup label="Not in its I/O (over capacity)">${extra.map(x => o(x, x + ' +')).join('')}</optgroup>` : ''}</select>`;
}
function cablesSection(ids, end) {
  const N = nodes(build), mine = build.links.filter(l => ids.has(l.from) || ids.has(l.to));
  const R = new Map(routes(build).map(r => [r.link.id, r])), T = powerTree(build);
  const rows = mine.map(l => {
    const selfFrom = ids.has(l.from), self = selfFrom ? l.from : l.to, other = selfFrom ? l.to : l.from;
    const sp = selfFrom ? l.fp : l.tp, op = selfFrom ? l.tp : l.fp, on = N.get(other), sn = N.get(self);
    const who = ids.size > 1 && sn ? `${esc(sn.name)}${sp ? ' ' + esc(sp) : ''}` : esc(sp || '');
    const r = R.get(l.id), w = l.kind === 'power' || l.poe || (l.kind === 'usb' && l.bus !== false) ? (selfFrom ? T.draw.get(l.to) : 0) : 0;
    const head = `<button type="button" class="lh" data-lact="toggle" aria-expanded="${openLink === l.id}"><i class="dot" style="--c:${linkColor(l)}"></i>
      <span class="lt"><b>${KINDS[l.kind].short}${l.poe && l.kind === 'eth' ? '+PoE' : ''}</b> ${who ? who + ' ' : ''}${selfFrom ? '→' : '←'} ${on ? esc(on.name) : '<i>choose</i>'}${op ? ` · ${esc(op)}` : ''}</span>
      <small>${w ? W(w) + ' · ' : ''}${r ? fmtM(cableLen(r)) : ''}</small></button>`;
    if (openLink !== l.id) return `<div class="lk" data-li="${l.id}">${head}</div>`;
    const kindSpecific = l.kind === 'power' ? field('Plug', lseg('psu', plugOf(l, N), ADAPTERS)) + (N.get(l.to) ? `<p class="note" style="margin:-3px 0 7px">Set on ${esc(N.get(l.to).name)}. Bricks on a rack PDU sit in the tray behind it.</p>` : '')
      : l.kind === 'eth' ? field('', `<label class="chk"><input type="checkbox" data-l="poe"${l.poe ? ' checked' : ''}> PoE powers the far end</label>`)
      : l.kind === 'usb' ? field('', `<label class="chk"><input type="checkbox" data-l="bus"${l.bus !== false ? ' checked' : ''}> Powered by the USB port</label>`) : '';
    return `<div class="lk open" data-li="${l.id}">${head}<div class="lb">
      ${field('Type', lseg('kind', l.kind, Object.entries(KINDS).map(([k, K]) => [k, K.short])))}
      ${field(l.kind === 'power' ? 'Source' : 'From', `<div class="pp">${nodeSelect('from', l.from, N)}${portSelect('fp', l, l.from, N)}</div>`)}
      <div class="f"><span></span><button type="button" class="btn sm" data-lact="swap" title="Swap the two ends">⇅ Swap ends</button></div>
      ${field(l.kind === 'power' ? 'Powers' : 'To', `<div class="pp">${nodeSelect('to', l.to, N)}${portSelect('tp', l, l.to, N)}</div>`)}
      ${kindSpecific}
      <div class="f2">${field('Length m', `<input type="number" data-l="len" value="${esc(l.len)}" min="0" step="0.1" placeholder="${r ? '≈ ' + (cableLen({ ...r, link: { ...l, len: '' } })).toFixed(1) : ''}">`)}</div>
      ${field('Colour', `<div class="sw">${[['', KINDS[l.kind].color], ...Object.entries(CABLE_COLORS)].map(([k, c]) => `<button type="button" data-lseg="color" data-v="${k ? c : ''}" title="${k || 'default'}" aria-label="${k || 'default'}" style="background:${c}" class="${(l.color || '') === (k ? c : '') ? 'on' : ''}"></button>`).join('')}</div>`)}
      <div class="prow"><input type="text" data-l="note" value="${esc(l.note)}" placeholder="Note, e.g. through the wall plate" aria-label="Cable note" style="flex:1"><button class="btn sm bad" data-lact="del">Remove</button></div>
    </div></div>`;
  }).join('');
  return `<div class="sec"><h3>Cables <span class="sp"></span><button class="btn sm" data-act="addl" data-end="${end}">+ Cable</button></h3>${rows || '<p class="note">No cables yet: add its power and network.</p>'}</div>`;
}

function renderOff(o) {
  const el = $('#insp'), K = OFF[o.kind] || OFF.device;
  const ww = wireWarnMap().get(o.id) || [], supplies = ['outlet', 'ups', 'hub'].includes(o.kind) || num(o.outlets) || num(o.maxW);
  const nCables = build.links.filter(l => l.from === o.id || l.to === o.id).length;
  const tabs = [['item', 'Item'], ['where', 'Where'], ['ports', 'Ports'], ['cables', 'Cables', nCables]];
  if (!tabs.some(t => t[0] === offTab)) offTab = 'item';
  const whereLabel = (WHERE.find(w => w[0] === o.where) || [, o.where])[1];
  const summary = [K.label, whereLabel, num(o.dist) ? `${fmtM(num(o.dist))} cable run` : '', num(o.watts) ? `${num(o.watts)} W` : ''].filter(Boolean).join(' · ');
  const body = {
    item: () => `
      ${field('Type', `<select data-o="kind" aria-label="Device type">${OFF_GROUPS.map(([g, ks]) => `<optgroup label="${g}">${ks.map(k => `<option value="${k}"${k === o.kind ? ' selected' : ''}>${OFF[k].label}</option>`).join('')}</optgroup>`).join('')}</select>`)}
      ${field('Subtitle', `<input type="text" id="o-sub" data-o="sub" value="${esc(o.sub || '')}" placeholder="Where or what for, e.g. Upstairs, Living room">`, 'o-sub')}
      ${field('Link', `<textarea data-o="link" rows="2" placeholder="Paste a product link or description" aria-label="Link">${esc(o.link)}</textarea>`)}
      ${linkOut(o.link) ? `<div class="f"><span></span>${linkOut(o.link)}</div>` : ''}
      <div class="f2">${field('Price $', `<input type="number" data-o="price" value="${esc(o.price)}" min="0" step="1" aria-label="Price">`)}${field('Watts', `<input type="number" data-o="watts" value="${esc(o.watts)}" min="0" step="0.5" aria-label="Watts">`)}</div>
      ${supplies ? '' : field('Power in', `<div class="segi" role="group">${ADAPTERS.map(([v, l]) => `<button type="button" data-oseg="psu" data-v="${v}" class="${(o.psu || '') === v ? 'on' : ''}" aria-pressed="${(o.psu || '') === v}">${l}</button>`).join('')}</div>`)}
      ${field('Notes', `<textarea data-o="notes" rows="2" aria-label="Notes">${esc(o.notes)}</textarea>`)}`,
    where: () => `
      ${field('Sits', `<div class="segi" role="group">${WHERE.map(([v, l]) => `<button type="button" data-oseg="where" data-v="${v}" class="${o.where === v ? 'on' : ''}" aria-pressed="${o.where === v}">${l}</button>`).join('')}</div>`)}
      ${field('Cable run m', `<input type="number" data-o="dist" value="${esc(o.dist)}" min="0" step="0.1" aria-label="Cable run from the rack in metres">`)}
      <p class="note" style="margin:-3px 0 7px">${o.where === 'away' ? 'Away devices (another room, outside) show behind the rack; their cables are sized from this distance.' : 'How far it sits from the rack; cable lengths use it.'}</p>
      <div class="dims3"><label>Width mm<input type="number" data-o="w" value="${o.w}" min="5"></label><label>Height mm<input type="number" data-o="h" value="${o.h}" min="2"></label><label>Depth mm<input type="number" data-o="d" value="${o.d}" min="2"></label></div>
      ${field('Colour', `<div class="sw">${Object.entries(COLORS).map(([k, c]) => `<button type="button" data-oseg="color" data-v="${k}" title="${k}" aria-label="${k}" style="background:${c}" class="${o.color === k ? 'on' : ''}"></button>`).join('')}</div>`)}`,
    ports: () => `
      ${field('Ports', `<input type="text" data-o="ports" value="${esc(o.ports)}" placeholder="e.g. 4x rj45, usbc, dc" aria-label="Ports">`)}
      ${supplies ? `<div class="f2">${field('Outlets', `<input type="number" data-o="outlets" value="${esc(o.outlets)}" min="0" step="1">`)}${field('Max W', `<input type="number" data-o="maxW" value="${esc(o.maxW)}" min="0" step="10">`)}</div>` : ''}
      ${o.kind === 'ups' ? outletMap(o.id) : ''}`,
    cables: () => cablesSection(new Set([o.id]), o.id).replace('<div class="sec">', '<div>'),
  };
  el.innerHTML = `
    <div class="ih" style="--t:${K.tint}">${icon(K.icon)}
      <input type="text" class="ttl" id="o-name" data-o="name" value="${esc(o.name)}" placeholder="${esc(K.label)}" aria-label="Name">${closeBtn}
    </div>
    ${sumRow(summary, 'odup', 'odel')}
    ${warnBox(ww)}
    ${tabBar(tabs, offTab)}
    <div class="ipane" role="tabpanel">${body[offTab]()}</div>`;
}

// Power and network trees for the rack summary.
const W = w => (w ? `${Math.round(w * 10) / 10} W` : '');
function powerSection() {
  const T = powerTree(build);
  if (!T.roots.length && !T.loose.length) return '';
  const rows = [];
  const walk = (id, d, via, seen) => {
    if (seen.has(id)) return; seen.add(id);
    const n = T.N.get(id), s = supplyOf(n), ks = T.kids.get(id) || [];
    const mains = ks.filter(l => l.kind === 'power'), poe = ks.filter(l => l.kind === 'eth');
    const cap = [];
    if (s.outlets && mains.length) cap.push(`${mains.length}/${s.outlets} outlets`);
    if (s.maxW) cap.push(`${Math.round(mains.reduce((a, l) => a + T.draw.get(l.to), 0))}/${s.maxW} W`);
    if (poe.length) cap.push(`PoE ${Math.round(poe.reduce((a, l) => a + T.draw.get(l.to), 0))}${s.poeW ? '/' + s.poeW : ''} W`);
    const over = (s.outlets && mains.length > s.outlets) || (s.maxW && T.draw.get(id) - n.watts > s.maxW);
    rows.push(`<button type="button" class="tn" data-pick="${owner(n)}" style="--d:${d};--t:${n.tint}"><i></i><span>${esc(n.name)}${via ? `<em>${via.kind === 'eth' ? 'PoE' : via.kind === 'usb' ? 'USB' : via.kind === 'power' && n.psu === 'brick' ? 'brick' : via.kind === 'power' && n.psu === 'charger' ? 'charger' : ''}${via.fp ? ` · ${esc(via.fp)}` : ''}${(ob => (ob ? ` · ${ob === 'battery' ? 'battery' : 'surge only'}` : ''))(outletBackup(T.N.get(via.from), via.fp))}</em>` : ''}${cap.length ? `<em class="${over ? 'w' : ''}">${cap.join(' · ')}</em>` : ''}</span><b>${W(T.draw.get(id))}</b></button>`);
    for (const l of ks) walk(l.to, d + 1, l, seen);
  };
  const seen = new Set();
  for (const r of T.roots) walk(r, 0, null, seen);
  const total = T.roots.reduce((a, r) => a + T.draw.get(r), 0);
  return `<div class="sec"><h3>Power <span class="sp"></span><span class="note" style="margin:0">${total ? `${Math.round(total)} W from the wall` : ''}</span></h3>
    <div class="tree">${rows.join('')}</div>
    ${T.loose.length ? `<p class="note w">No power cable yet: ${T.loose.map(n => esc(n.name)).join(', ')}</p>` : ''}</div>`;
}
function networkSection() {
  const T = netTree(build), others = build.links.filter(l => l.kind !== 'eth' && l.kind !== 'power' && l.from && l.to);
  if (!T.roots.length && !others.length) return '';
  const rows = [], seen = new Set();
  const walk = (id, d, via) => {
    if (seen.has(id)) return; seen.add(id);
    const n = T.N.get(id);
    rows.push(`<button type="button" class="tn" data-pick="${owner(n)}" style="--d:${d};--t:${n.tint}"><i></i><span>${esc(n.name)}${via ? `<em>${[via.fp, via.tp && via.tp !== via.fp ? '→ ' + via.tp : ''].filter(Boolean).map(esc).join(' ')}</em>` : ''}</span><b></b></button>`);
    for (const l of T.kids.get(id) || []) walk(l.to, d + 1, l);
  };
  for (const r of T.roots) walk(r, 0, null);
  const N = T.N, other = others.map(l => `<button type="button" class="tn" data-pick="${owner(N.get(l.to))}" style="--d:0;--t:${linkColor(l)}"><i></i><span>${esc(N.get(l.from).name)} → ${esc(N.get(l.to).name)}<em>${KINDS[l.kind].short}</em></span><b></b></button>`).join('');
  return `<div class="sec"><h3>Network</h3><div class="tree">${rows.join('')}</div>${other ? `<h3 style="margin:10px 0 6px">USB & video</h3><div class="tree">${other}</div>` : ''}</div>`;
}
function cableBuy() {
  const groups = new Map(), N = nodes(build); let bricks = 0, chargers = 0;
  for (const r of routes(build)) {
    const l = r.link, m = buyLen(l.kind, cableLen(r)), k = l.kind;
    if (!groups.has(k)) groups.set(k, { kind: l.kind, sizes: new Map() });
    const g = groups.get(k); g.sizes.set(m, (g.sizes.get(m) || 0) + 1);
    const p = plugOf(l, N); if (p === 'brick') bricks++; if (p === 'charger') chargers++;
  }
  const lines = [...groups.values()].map(g => ({ g, text: `${KINDS[g.kind].label}: ${[...g.sizes].sort((a, b) => a[0] - b[0]).map(([m, n]) => `${n} × ${fmtM(m)}`).join(', ')}` }));
  if (bricks || chargers) lines.push({ text: `Plugs: ${[bricks ? `${bricks} power brick${bricks > 1 ? 's' : ''}` : '', chargers ? `${chargers} USB charger${chargers > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')} need${bricks + chargers === 1 ? 's' : ''} outlet space` });
  return lines;
}

function renderSummary() {
  const el = $('#insp'), s = stats(build);
  const sorted = [...build.items].sort((a, b) => b.u - a.u);
  const rows = sorted.map(it => {
    const T = TYPES[it.type], url = isUrl(it.link) ? it.link.trim() : '';
    const name = esc(it.name || T.label), sub = canHold(it.type) ? it.contents : [];
    return `<tr><td>${rangeLabel(build, it)}</td><td>${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${name}</a>` : name}</td><td class="n">${money(num(it.price))}</td></tr>`
      + sub.map(c => `<tr class="sub"><td></td><td>↳ ${isUrl(c.link) ? `<a class="link" href="${esc(c.link.trim())}" target="_blank" rel="noopener noreferrer">${esc(c.name || 'Item')}</a>` : esc(c.name || 'Item')}</td><td class="n">${money(num(c.price))}</td></tr>`).join('');
  }).join('');
  const offRows = (build.off || []).map(o => { const url = isUrl(o.link) ? o.link.trim() : '', name = esc(o.name || OFF[o.kind].label); return `<tr><td>off</td><td>${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${name}</a>` : name}</td><td class="n">${money(num(o.price))}</td></tr>`; }).join('');
  el.innerHTML = `
    <div class="ih"><h2 style="flex:1">This rack</h2><button class="btn sm" data-act="copy">Copy parts list</button></div>
    ${field('Name', `<input type="text" id="r-name" data-r="name" value="${esc(build.name)}">`, 'r-name')}
    <div class="f2">${field('Height', stepper('r.units', build.units, 'Rack height in U'))}${field('Depth mm', `<input type="number" data-r="depth" value="${build.depth}" min="80" step="10" aria-label="Rack depth in mm">`)}</div>
    ${field('Frame', swatches('r.frame', build.frame, FRAMES))}
    ${field('Sides', seg('r.sides', build.sides, [['glass', 'Glass'], ['open', 'Open']]))}
    ${field('U1 is', seg('r.numbering', build.numbering, [['bottom', 'Bottom'], ['top', 'Top']]))}
    <div class="sec"><h3>Totals</h3>
      <div class="stats"><span><b>${s.used}</b>/${build.units}U used</span>${s.drives ? `<span><b>${s.drives}</b> drives${s.tb ? ` · <b>${s.tb}</b> TB raw` : ''}</span>` : ''}${s.fans ? `<span><b>${s.fans}</b> fans</span>` : ''}${s.watts ? `<span><b>${s.watts}</b> W</span>` : ''}</div>
      ${s.back ? `<p class="note"><b>Rear needs:</b> ${esc(s.back)}</p>` : ''}${s.front ? `<p class="note"><b>Front I/O:</b> ${esc(s.front)}</p>` : ''}
    </div>
    ${powerSection()}${networkSection()}
    ${(() => { const c = cableBuy(); return c.length ? `<div class="sec"><h3>Cables to buy</h3>${c.map(x => `<p class="note">${esc(x.text)}</p>`).join('')}<p class="note">Lengths are estimates from the 3D layout plus slack, rounded up to common sizes.</p></div>` : ''; })()}
    ${(() => { const w = wiringWarnings(build).filter(x => !/no power cable/.test(x.s)); return w.length ? `<div class="sec">${w.map(x => `<p class="note w">${esc(x.s)}</p>`).join('')}</div>` : ''; })()}
    <div class="sec"><h3>Parts</h3>
      ${rows || offRows ? `<table class="bom"><tbody>${rows}${offRows}</tbody>${s.price ? `<tfoot><tr><td></td><td>Total</td><td class="n">${money(s.price)}</td></tr></tfoot>` : ''}</table>` : `<p class="note">Empty rack. Click a slot on the left or + Add.</p>`}
    </div>
    <p class="note" style="margin-top:14px">Click a unit to edit it. Paste a product link into Item, and paste or drop a photo onto a unit. ${store.persistent() ? 'Racks are saved in this browser.' : 'This browser blocks storage, so use Share or Export to keep your rack.'}</p>`;
}

// inspector events
// Depth a unit needs for what it holds behind the panel (capped at the rack's depth).
const fitDepth = it => (it.contents.length ? Math.min(Math.round(Math.max(...contentsLayout(it).boxes.map(b => b.z + b.d / 2)) + 6), num(build.depth, 250)) : 0);
function setPath(obj, path, v) { const k = path.split('.'); const last = k.pop(); let o = obj; for (const p of k) o = o[p]; o[last] = v; }
function getPath(obj, path) { return path.split('.').reduce((o, p) => o?.[p], obj); }
const NUMERIC = new Set(['opts.cabled', 'opts.cabled2', 'opts.at', 'opts.at2', 'opts.keys', 'opts.thick', 'depth', 'opts.size', 'opts.ports', 'opts.sfp', 'opts.nodes', 'opts.outlets', 'opts.tb']);
const NUM_OFF = new Set(['w', 'h', 'd', 'dist']);

$('#insp').addEventListener('input', e => {
  const t = e.target, it = sel && find(sel);
  if (t.dataset.l && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    const l = findLink(t.closest('[data-li]').dataset.li), k = t.dataset.l;
    change(() => { l[k] = t.value; }, { insp: false, coalesce: l.id + k }); return;
  }
  if (t.dataset.o && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    const o = findOff(sel), k = t.dataset.o; if (!o) return;
    change(() => { o[k] = NUM_OFF.has(k) ? num(t.value, o[k]) : t.value; if (k === 'link' && isUrl(t.value) && !o.name) { o.name = nameFromUrl(t.value); const n = $('#o-name'); if (n) n.value = o.name; } }, { insp: false, coalesce: o.id + k });
    if (k === 'name') renderSlots();
    return;
  }
  if (t.dataset.r) {
    const k = t.dataset.r;
    change(() => { build[k] = k === 'depth' ? clamp(num(t.value, 250), 80, 1200) : t.value; if (k === 'name') syncBuildList(); }, { insp: false, coalesce: 'r' + k });
    return;
  }
  if (t.dataset.c && it && t.dataset.c !== 'move') {
    const i = +t.closest('[data-ci]').dataset.ci, c = it.contents[i], k = t.dataset.c;
    if (k === 'link' && isUrl(t.value) && !c.name) { c.name = nameFromUrl(t.value); t.closest('.box').querySelector('[data-c=name]').value = c.name; }
    change(() => { c[k] = ['w', 'h', 'd'].includes(k) ? num(t.value, c[k]) : t.value; }, { insp: false, coalesce: sel + 'c' + i + k });
    return;
  }
  if (t.dataset.m && it?.model && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    const k = t.dataset.m;
    change(() => { if (k === 'scale') it.model.scale = Math.max(0.01, num(t.value, 1)); else { it.model.off ||= [0, 0, 0]; it.model.off[+k.split('.')[1]] = num(t.value, 0); } }, { insp: false, coalesce: sel + k });
    return;
  }
  if (!t.dataset.k || !it) return;
  const k = t.dataset.k;
  if (k === 'type' || k === 'product' || t.type === 'checkbox' || k === 'color') return; // handled on change
  if (k === 'u' || k === 'h' || k === 'r.units') return;               // handled on change / steppers
  change(() => {
    let v = t.value;
    if (NUMERIC.has(k)) v = num(v, getPath(it, k));
    setPath(it, k, v);
    if (k === 'link' && isUrl(v) && !it.name) { it.name = nameFromUrl(v); const n = $('#f-name'); if (n) n.value = it.name; }
  }, { insp: false, coalesce: sel + k });
});
$('#insp').addEventListener('change', e => {
  const t = e.target, it = sel && find(sel); typingKey = null;
  if (t.dataset.c === 'move' && it && t.value) { // same id, so its cables come along
    const i = +t.closest('[data-ci]').dataset.ci, to = find(t.value), c = it.contents[i];
    return change(() => {
      it.contents.splice(i, 1); to.contents.push(c);
      to.depth = Math.max(num(to.depth), fitDepth(to));
      toast(`Moved ${c.name || 'the item'} to ${to.name || TYPES[to.type].label}`);
    });
  }
  if (t.dataset.l) {
    const l = findLink(t.closest('[data-li]').dataset.li), k = t.dataset.l;
    if (t.type === 'checkbox') return change(() => { l[k] = t.checked; });
    if (t.tagName === 'SELECT') return change(() => { l[k] = t.value; if (k === 'from') l.fp = ''; if (k === 'to') l.tp = ''; });
    return; // typed fields: keep the inspector as is so the next click lands
  }
  if (t.dataset.o) {
    const o = findOff(sel), k = t.dataset.o; if (!o) return;
    if (k === 'kind') return change(() => { const f = newOff(t.value); Object.assign(o, { kind: t.value, w: f.w, h: f.h, d: f.d, where: f.where, dist: f.dist, outlets: o.outlets || f.outlets, maxW: o.maxW || f.maxW, ports: o.ports || f.ports, watts: o.watts || f.watts, psu: o.psu || f.psu }); });
    return;
  }
  if (t.dataset.r) return renderSummary();
  const k = t.dataset.k;
  if (k === 'r.units') return setUnits(Math.round(num(t.value, build.units)));
  if (!it) return;
  if (t.dataset.m === 'pick') return pickPlate(it, t.value);
  if (t.dataset.reuse && t.value) return reuseModel(it, t.value);
  if (t.dataset.m && t.type === 'checkbox') return change(() => { it.model[t.dataset.m] = t.checked; });
  if (t.dataset.m) return renderInsp();
  if (k === 'product') return change(() => applyProduct(it, t.value));
  if (k === 'type') return change(() => {
    const fresh = newItem(t.value, it.u, it.h);
    it.type = t.value; it.opts = fresh.opts; it.depth = fresh.depth;
    if (!it.io.front && fresh.io.front) it.io.front = fresh.io.front;
  });
  if (k === 'u') return moveTo(it, fromLabel(num(t.value, it.u)), it.h);
  if (k === 'h') return moveTo(it, it.u, Math.round(num(t.value, it.h)));
  if (t.type === 'checkbox') return change(() => setPath(it, k, t.checked));
  if (k === 'color') return change(() => { it.color = t.value; });
  if (k === 'opts.to' || k === 'opts.to2') return renderInsp();
  if (t.dataset.c === 'name' || NUMERIC.has(k) || ['w', 'h', 'd'].includes(t.dataset.c)) renderInsp(); // refresh warnings
});
const fromLabel = n => (build.numbering === 'top' ? build.units - n + 1 : n);
function moveTo(it, u, h) {
  h = clamp(h, 1, build.units);
  if (!canPlace(build, it.id, u, h)) {
    // growing from the bottom is blocked: try growing upwards... or downwards
    if (h > it.h && canPlace(build, it.id, it.u - (h - it.h), h)) u = it.u - (h - it.h);
    else { toast(u < 1 || u + h - 1 > build.units ? "That's outside the rack" : 'Those slots are taken'); return renderInsp(); }
  }
  change(() => { it.u = u; it.h = h; });
}
function setUnits(n) {
  n = clamp(n, 1, 42);
  const top = Math.max(0, ...build.items.map(i => i.u + i.h - 1));
  if (n < top) { toast(`U${uLabel(build, top)} is in use: move or remove that unit first`); return renderInsp(); }
  change(() => { build.units = n; }, { insp: !sel });
}

$('#insp').addEventListener('click', e => {
  const c = e.target.closest('[data-bat]'); if (!c) return;
  const n = nodes(build).get(sel), B = batteryOf(n); if (!B) return;
  const i = +c.dataset.bat, set = new Set(B.set); set.has(i) ? set.delete(i) : set.add(i);
  change(() => { const v = [...set].sort((a, b) => a - b); if (n.kind === 'off') n.ref.battery = v; else n.ref.opts.battery = v; });
});
$('#insp').addEventListener('click', async e => {
  const b = e.target.closest('button,[data-drop]'); if (!b) return;
  const it = sel && find(sel);
  if (b.dataset.tab) { if (find(sel)) inspTab = b.dataset.tab; else offTab = b.dataset.tab; renderInsp(); return $(`#insp [data-tab="${b.dataset.tab}"]`)?.focus(); }
  if (b.dataset.pick) return select(b.dataset.pick);
  if (b.dataset.lseg) {
    const l = findLink(b.closest('[data-li]').dataset.li);
    if (b.dataset.lseg === 'psu') { const n = nodes(build).get(l.to); return n && change(() => { n.ref.psu = b.dataset.v; }); }
    return change(() => { l[b.dataset.lseg] = b.dataset.v; });
  }
  if (b.dataset.lact) {
    const l = findLink(b.closest('[data-li]').dataset.li); if (!l) return;
    if (b.dataset.lact === 'toggle') { openLink = openLink === l.id ? null : l.id; return renderInsp(); }
    if (b.dataset.lact === 'del') return change(() => { build.links = build.links.filter(x => x !== l); });
    if (b.dataset.lact === 'swap') return change(() => { [l.from, l.to, l.fp, l.tp] = [l.to, l.from, l.tp, l.fp]; });
  }
  if (b.dataset.act === 'addl') return addCable(b, b.dataset.end);
  if (b.dataset.oseg) { const o = findOff(sel); return change(() => { o[b.dataset.oseg] = b.dataset.v; }); }
  if (b.dataset.act === 'odel') return removeSel();
  if (b.dataset.act === 'odup') { const o = findOff(sel), c = { ...structuredClone(o), id: uid() }; change(() => build.off.push(c)); return select(c.id); }
  if (b.dataset.step) {
    const k = b.dataset.step, d = +b.dataset.d;
    if (k === 'r.units') return setUnits(build.units + d);
    if (k === 'u') return moveTo(it, it.u + (build.numbering === 'top' ? -d : d), it.h);
    if (k === 'h') return moveTo(it, it.u, it.h + d);
    const lim = { 'opts.cabled': [0, 48], 'opts.cabled2': [0, 48], 'opts.at': [1, 48], 'opts.at2': [1, 48], 'opts.keys': [0, 4], 'opts.ports': [0, 48], 'opts.sfp': [0, 8], 'opts.nodes': [1, 12], 'opts.outlets': [1, 12] }[k] || [0, 99];
    return change(() => setPath(it, k, clamp(num(getPath(it, k), k.startsWith('opts.at') ? 1 : 0) + d, ...lim)));
  }
  if (b.dataset.seg) {
    const k = b.dataset.seg, v = b.dataset.v;
    if (k.startsWith('r.')) return change(() => { build[k.slice(2)] = v; });
    if (k === 'mount') {
      if (v === faceOf(it)) return;
      if (!canPlace(build, it.id, it.u, it.h, v)) { toast(`The ${v} rails at ${rangeLabel(build, it)} are taken`); return renderInsp(); }
      return change(() => { if (v === 'rear') it.mount = 'rear'; else delete it.mount; });
    }
    if (k === 'm.mode') return change(() => { it.model.mode = v; delete it.model.replace; });
    if (k === 'c.color' || k === 'c.psu') { const c = it.contents[+b.closest('[data-ci]').dataset.ci]; return change(() => { c[k.slice(2)] = v; }); }
    if (k === 'opts.grid') return change(() => {
      if (v === 'auto') it.opts.grid = 'auto';
      else { const L = gridLayout(it); it.opts.grid = 'grid'; it.opts.cols = Math.max(1, L.cols); it.opts.rows = Math.max(1, L.rows); }
    });
    return change(() => { setPath(it, k, v); if (k === 'opts.thick') it.depth = Math.max(num(v) + 2, fitDepth(it)); });
  }
  if (b.dataset.grid) { const [c, r] = b.dataset.grid.split('x').map(Number); return change(() => Object.assign(it.opts, { grid: 'grid', cols: c, rows: r })); }
  if (b.dataset.cact) {
    const i = +b.closest('[data-ci]').dataset.ci;
    if (b.dataset.cact === 'del') return change(() => it.contents.splice(i, 1));
    if (b.dataset.cact === 'up') return change(() => { const [c] = it.contents.splice(i, 1); it.contents.splice(i - 1, 0, c); });
    if (b.dataset.cact === 'photo') return pickFile(async f => { const id = await addPhoto(f); change(() => { it.contents[i].img = id; }); });
    if (b.dataset.cact === 'model') return pickModel(f => setContentModel(f, it, i));
    if (b.dataset.cact === 'cunmodel') return change(() => { it.contents[i].model = null; });
    if (b.dataset.cact === 'crot') { const c = it.contents[i], ax = +b.dataset.ax; return change(() => { c.model.rot[ax] = (c.model.rot[ax] + 1) % 4; const sz = sizeOf(models.get(mkey(c.model))?.parts || [], rotMatrix(c.model.rot)); if (models.get(mkey(c.model))) [c.w, c.h, c.d] = sz.map(v => Math.round(v)); }); }
  }
  if (b.dataset.mrot) { const ax = +b.dataset.mrot; return change(() => { it.model.rot[ax] = (it.model.rot[ax] + 1) % 4; }); }
  if (b.dataset.drop === 'item') return pickFile(f => setItemPhoto(f));
  if (b.dataset.drop === 'model') return pickModel(f => setItemModel(f));
  switch (b.dataset.act) {
    case 'dup': return duplicate();
    case 'del': return removeSel();
    case 'close': return select(null);
    case 'useprod': return change(() => applyProduct(it, b.dataset.v));
    case 'photo': return pickFile(f => setItemPhoto(f));
    case 'unphoto': return change(() => { it.img = null; it.face = false; });
    case 'model': return pickModel(f => setItemModel(f));
    case 'unmodel': return change(() => { it.model = null; });
    case 'mauto': { const p = models.get(mkey(it.model)); if (!p) return; return change(() => { it.model.rot = autoOrient(p.parts, unitTarget(it)); }); }
    case 'mfitU': { const p = models.get(mkey(it.model)); if (!p) return; const sz = sizeOf(p.parts, rotMatrix(it.model.rot, num(it.model.scale, 1) || 1)); return moveTo(it, it.u, Math.max(1, Math.ceil((sz[1] - 1) / U))); }
    case 'addc': return change(() => {
      const c = newContent(); it.contents.push(c);
      // Make room behind the panel (a screen is only its display module deep) so the item fits in the same U.
      it.depth = Math.max(num(it.depth), fitDepth(it));
      if (!xray && it.type !== 'shelf') toast('Turn on X-ray to see items behind the panel');
    });
    case 'fitU': return moveTo(it, it.u, gridLayout(it).need);
    case 'copy': return copyParts();
  }
});
$('#insp').addEventListener('keydown', e => { if (e.target.dataset.drop && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click(); } });
$('#insp').addEventListener('dragover', e => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); z.classList.add('drop'); } });
$('#insp').addEventListener('dragleave', e => e.target.closest?.('[data-drop]')?.classList.remove('drop'));
$('#insp').addEventListener('drop', e => {
  const z = e.target.closest('[data-drop]'); if (!z) return; e.preventDefault();
  const f = [...e.dataTransfer.files][0]; if (f) handleFile(f);
});

let fileCb = null;
function pickFile(cb) { fileCb = cb; $('#file').value = ''; $('#file').click(); }
$('#file').addEventListener('change', e => { const f = e.target.files[0]; if (f && fileCb) fileCb(f); fileCb = null; });
function pickModel(cb) { fileCb = cb; $('#modelFile').value = ''; $('#modelFile').click(); }
$('#modelFile').addEventListener('change', e => { const f = e.target.files[0]; if (f && fileCb) fileCb(f); fileCb = null; });

// paste an image anywhere (or a link while nothing is focused)
document.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (f) { e.preventDefault(); setItemPhoto(f); }
});

function duplicate() {
  const it = sel && find(sel); if (!it) return;
  const p = placeAt(build, topFreeNear(it), it.h);
  if (!p || p.h < it.h) return toast(`No free ${it.h}U run for a copy`);
  const c = structuredClone(it); c.id = uid(); c.u = p.u; c.contents.forEach(x => (x.id = uid()));
  change(() => build.items.push(c)); select(c.id);
}
function topFreeNear(it) {
  const occ = occupancy(build);
  for (let u = it.u + it.h; u <= build.units; u++) if (!occ[u]) { const p = placeAt(build, u, it.h); if (p && p.h >= it.h) return u; }
  for (let u = it.u - 1; u >= 1; u--) if (!occ[u]) { const p = placeAt(build, u, it.h); if (p && p.h >= it.h) return u; }
  return topFree(build);
}
function removeSel() {
  const off = sel && findOff(sel);
  if (off) { change(() => { build.off = build.off.filter(o => o !== off); }); sel = null; refresh(); return toast(`Removed ${off.name || OFF[off.kind].label} · Ctrl+Z brings it back`); }
  const it = sel && find(sel); if (!it) return;
  change(() => { build.items = build.items.filter(i => i !== it); });
  sel = null; renderInsp(); renderSlots(); renderScene();
  toast(`Removed ${it.name || TYPES[it.type].label} · Ctrl+Z brings it back`);
}

function partsText() {
  const s = stats(build), out = [`${build.name} (${build.units}U, 10-inch rack)`];
  for (const it of [...build.items].sort((a, b) => b.u - a.u)) {
    const T = TYPES[it.type];
    out.push(`${rangeLabel(build, it)}  ${it.name || T.label}${num(it.price) ? ` · ${money(num(it.price))}` : ''}${isUrl(it.link) ? ` · ${it.link.trim()}` : ''}`);
    if (it.type === 'fan') { const L = fanLayout(it); out.push(`      ${L.count}× ${it.opts.size} mm fan (${it.opts.airflow === 'in' ? 'intake' : 'exhaust'})`); }
    if (it.type === 'storage') { const L = driveLayout(it); out.push(`      ${L.count}× ${DRIVES[it.opts.drive].name}${num(it.opts.tb) ? ` ${num(it.opts.tb)} TB` : ''}`); }
    if (canHold(it.type)) for (const c of it.contents) out.push(`      ↳ ${c.name || 'Item'}${num(c.price) ? ` · ${money(num(c.price))}` : ''}${isUrl(c.link) ? ` · ${c.link.trim()}` : ''}`);
  }
  if (build.off?.length) {
    out.push('Off the rack');
    for (const o of build.off) out.push(`      ${o.name || OFF[o.kind].label}${num(o.price) ? ` · ${money(num(o.price))}` : ''}${isUrl(o.link) ? ` · ${o.link.trim()}` : ''}`);
  }
  const cb = cableBuy();
  if (cb.length) { out.push('Cables'); for (const c of cb) out.push('      ' + c.text); }
  out.push(`${s.used}/${build.units}U used${s.watts ? ` · ${s.watts} W` : ''}${s.price ? ` · ${money(s.price)}` : ''}`);
  if (s.back) out.push(`Rear: ${s.back}`);
  return out.join('\n');
}
async function copyParts() {
  try { await navigator.clipboard.writeText(partsText()); toast('Parts list copied'); }
  catch { dialog('Parts list', `<textarea readonly style="height:220px;font:12px ui-monospace,monospace">${esc(partsText())}</textarea>`); }
}

// ---------- builds ----------
function syncBuildList() {
  $('#builds').innerHTML = builds.map(b => `<option value="${b.id}"${b.id === build.id ? ' selected' : ''}>${esc(b.id === build.id ? build.name : b.name)}</option>`).join('');
}
async function openBuild(b) {
  build = normalizeWiring(normalize(b)); sel = null; openLink = null; undo.length = redo.length = 0; syncUndo();
  if (!builds.some(x => x.id === build.id)) builds.unshift(build); else builds = builds.map(x => (x.id === build.id ? build : x));
  store.setMeta('current', build.id);
  syncBuildList(); loadAllPhotos(); refresh();
}
function refresh() { renderSlots(); renderUsage(); renderInsp(); renderScene(); syncUndo(); }
$('#builds').addEventListener('change', e => { const b = builds.find(x => x.id === e.target.value); if (b) openBuild(b); });

$('#menuBtn').addEventListener('click', e => {
  showPop(e.currentTarget, `
    <button data-m="new">New empty rack</button><button data-m="sample">New from sample</button><button data-m="dupb">Duplicate this rack</button>
    <hr><button data-m="export">Export file (with photos and models)</button><button data-m="import">Import file…</button><button data-m="png">Save picture</button>
    <hr><button data-m="delb" style="color:var(--bad)">Delete this rack</button>`, d => menu(d.m));
});
async function menu(m) {
  if (m === 'new') { const b = newBuild('Rack ' + (builds.length + 1), 8); await store.putBuild(b); openBuild(b); }
  if (m === 'sample') { const b = sampleWiring(sampleBuild()); await store.putBuild(b); openBuild(b); }
  if (m === 'dupb') { const b = structuredClone(build); b.id = uid(); b.name = build.name + ' copy'; await store.putBuild(b); openBuild(b); }
  if (m === 'export') exportFile();
  if (m === 'import') { $('#importFile').value = ''; $('#importFile').click(); }
  if (m === 'png') savePng();
  if (m === 'delb') dialog('Delete this rack?', `<p>“${esc(build.name)}” and its photos leave this browser. Exported files and share links still work.</p>`, [['Delete', 'bad', async () => {
    await store.delBuild(build.id); builds = builds.filter(b => b.id !== build.id);
    if (!builds.length) { const b = sampleWiring(sampleBuild()); await store.putBuild(b); builds = [b]; }
    openBuild(builds[0]); gcImages();
  }]]);
}
function download(name, href) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.append(a); a.click(); a.remove(); }
const slug = s => (s || 'rack').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rack';
async function exportFile() {
  const images = {};
  const ids = build.items.flatMap(i => [i.img, ...i.contents.map(c => c.img)]).filter(Boolean);
  for (const id of ids) { const d = await store.getImage(id).catch(() => null); if (d) images[id] = d; }
  const mids = build.items.flatMap(i => [i.model?.id, ...i.contents.map(c => c.model?.id)]).filter(Boolean), modelData = {};
  for (const id of mids) { const r = await store.getModel(id).catch(() => null); if (r) modelData[id] = { name: r.name, b64: toB64(r.buf) }; }
  const blob = new Blob([JSON.stringify({ app: 'rackette', v: 1, build, images, models: modelData })], { type: 'application/json' });
  download(slug(build.name) + '.rackette.json', URL.createObjectURL(blob));
}
$('#importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const b = normalize(data.build || data); b.id = uid();
    for (const [id, d] of Object.entries(data.images || {})) if (/^data:image\//.test(d)) await store.putImage(id, d);
    for (const [id, d] of Object.entries(data.models || {})) if (d?.b64 && /\.(stl|3mf)$/i.test(d.name || '')) await store.putModel(id, { name: d.name, buf: fromB64(d.b64) });
    await store.putBuild(b); openBuild(b); toast(`Imported “${b.name}”`);
  } catch { toast("That file isn't a Rackette rack"); }
});
function savePng() { download(slug(build.name) + '.png', scene.snapshot()); }
async function gcImages() {
  const all = await store.listBuilds().catch(() => []), keep = new Set();
  for (const b of all) for (const i of b.items || []) { if (i.img) keep.add(i.img); for (const c of i.contents || []) if (c.img) keep.add(c.img); }
  for (const k of await store.imageKeys().catch(() => [])) if (!keep.has(k)) store.delImage(k);
  const km = new Set();
  for (const b of all) for (const i of b.items || []) { if (i.model) km.add(i.model.id); for (const c of i.contents || []) if (c.model) km.add(c.model.id); }
  for (const k of await store.modelKeys().catch(() => [])) if (!km.has(k)) store.delModel(k);
}

// ---------- share ----------
$('#shareBtn').addEventListener('click', async () => {
  const b = structuredClone(build);
  delete b.id; for (const i of b.items) { i.img = null; i.face = false; i.model = null; for (const c of i.contents) { c.img = null; c.model = null; } }
  let url = '', base = location.href.split('#')[0];
  try {
    const code = await store.encode(b); url = base + '#r=' + code;
    // Short link when the server keeps a copy (#s=<id>); otherwise the long link carries the whole rack.
    const r = await fetch('api/s', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: code, signal: AbortSignal.timeout(4000) });
    if (r.ok) { const { id } = await r.json(); if (/^[\w-]{10}$/.test(id)) url = base + '#s=' + id; }
  } catch { }
  const hasPhotos = build.items.some(i => i.img || i.model || i.contents.some(c => c.img || c.model));
  dialog('Share this rack', `
    <p>Anyone with the link opens a copy of this rack.${hasPhotos ? ' Photos and 3D models stay out of links; use Export file to send them too.' : ''}</p>
    <input type="text" readonly value="${esc(url)}" id="shareUrl" aria-label="Share link">`,
    [['Copy link', 'pri', async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { $('#shareUrl')?.select(); toast('Press Ctrl+C to copy'); return false; } }],
     ['Export file', '', () => exportFile()]]);
  setTimeout(() => $('#shareUrl')?.select(), 50);
});
async function fromHash() {
  const m = location.hash.match(/^#([rs])=([\w-]+)/); if (!m) return false;
  try {
    let code = m[2];
    if (m[1] === 's') { const r = await fetch('api/s/' + code); if (!r.ok) throw 0; code = (await r.text()).trim(); }
    const b = normalize(await store.decode(code)); b.id = uid();
    await store.putBuild(b); history.replaceState(null, '', location.pathname + location.search);
    await openBuild(b); toast(`Opened shared rack “${b.name}”`); return true;
  } catch {
    history.replaceState(null, '', location.pathname + location.search);
    dialog("That share link didn't open", `<p>Rackette couldn't find the rack in <code>${esc(m[0])}</code>, so nothing was loaded. Check that the whole link was copied: chat apps sometimes cut off its last character.</p><p>You're looking at your last open rack, unchanged.</p>`);
    return false;
  }
}
addEventListener('hashchange', fromHash);

// ---------- dialog / toast ----------
function dialog(title, html, actions = []) {
  const d = $('#dlg');
  d.innerHTML = `<h2>${esc(title)}</h2>${html}<div class="row">${actions.map(([l, c], i) => `<button class="btn ${c}" data-i="${i}">${l}</button>`).join('')}<button class="btn" data-i="x">Close</button></div>`;
  d.onclick = async e => {
    if (e.target === d) return d.close();
    const b = e.target.closest('button[data-i]'); if (!b) return;
    if (b.dataset.i === 'x') return d.close();
    const r = await actions[+b.dataset.i][2]();
    if (r !== false) d.close();
  };
  d.showModal();
}
let toastT = 0;
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }

// ---------- top-level controls ----------
document.querySelector('.elev .ph').addEventListener('click', e => { const b = e.target.closest('[data-units]'); if (b) setUnits(build.units + +b.dataset.units); });
$('#addBtn').addEventListener('click', e => openAdd(e.currentTarget));
$('#views').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  view = b.dataset.view; for (const x of $('#views').children) x.classList.toggle('on', x === b);
  scene.frame(view);
});
$('#rackonly').addEventListener('click', e => { rackOnly = !rackOnly; e.currentTarget.classList.toggle('on', rackOnly); e.currentTarget.setAttribute('aria-pressed', rackOnly); renderScene(); });
$('#xray').addEventListener('click', e => { xray = !xray; e.currentTarget.classList.toggle('on', xray); e.currentTarget.setAttribute('aria-pressed', xray); renderScene(); });
$('#labels').addEventListener('click', e => { labels = !labels; e.currentTarget.classList.toggle('on', labels); e.currentTarget.setAttribute('aria-pressed', labels); renderScene(); });
$('#wires').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; wires = b.dataset.w; for (const x of $('#wires').children) x.classList.toggle('on', x === b); renderScene(); });
$('#snap').addEventListener('click', savePng);
$('#undo').addEventListener('click', () => { if (undo.length) { redo.push(snapshot()); typingKey = null; restore(undo.pop()); } });
$('#redo').addEventListener('click', () => { if (redo.length) { undo.push(snapshot()); typingKey = null; restore(redo.pop()); } });

document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); $(e.shiftKey ? '#redo' : '#undo').click(); return; }
  if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); $('#redo').click(); return; }
  if (typing) return;
  if (e.key === 'Escape') { if (!pop.hidden) closePop(); else select(null); }
  if (sel && findOff(sel) && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); return removeSel(); }
  const it = sel && find(sel); if (!it) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    applyPlan(reorder(build, it.id, 0, e.key === 'ArrowUp' ? 1 : -1));
  }
});

// ---------- start ----------
(async function start() {
  try {
    scene = createView($('#view'), $('#tags'), { onPick: id => select(id), onDrop: (f, id) => handleFile(f, id || sel) });
  } catch (err) {
    $('#view').insertAdjacentHTML('beforeend', '<p class="hint" style="top:40%;left:0;right:0;text-align:center">This browser could not start WebGL, so the 3D view is off. Everything else works.</p>');
    scene = { set() {}, frame() {}, snapshot: () => '' };
  }
  builds = (await store.listBuilds().catch(() => [])) || [];
  builds.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (await fromHash()) return;
  const cur = await store.getMeta('current').catch(() => null);
  let b = builds.find(x => x.id === cur) || builds[0];
  if (!b) { b = sampleWiring(sampleBuild()); await store.putBuild(b).catch(() => {}); builds = [b]; }
  openBuild(b);
  gcImages();
})();
