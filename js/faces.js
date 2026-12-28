// Canvas textures for faceplates, rear panels, drives and boxes. Drawing happens in millimetres.
import { U, GAP, PANEL_W, INNER_W, EAR, HOLE_X, COLORS, PORTS, driveLayout, fanLayout, parsePorts, clamp, num } from './model.js';

const PX = 4; // texture pixels per mm

export const panelColor = c => COLORS[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : COLORS.black);
export function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => clamp(Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f), 0, 255);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(ch).map(v => v.toString(16).padStart(2, '0')).join('');
}
function rng(seed) {
  let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) | 0;
  return () => ((s = (s * 1664525 + 1013904223) | 0) >>> 0) / 4294967296;
}
function canvas(wmm, hmm, px = PX) {
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(wmm * px)); c.height = Math.max(8, Math.round(hmm * px));
  const g = c.getContext('2d'); g.scale(c.width / wmm, c.height / hmm);
  return [c, g];
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function text(g, s, x, y, size, color, align = 'left', weight = 600) {
  g.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y);
}
function fit(g, s, max, size, weight = 600) {
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  if (g.measureText(s).width <= max) return s;
  while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}
function cut(g, draw) { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; draw(); g.restore(); }

function metal(g, x, y, w, h, base, seed) {
  g.fillStyle = base; g.fillRect(x, y, w, h);
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, 'rgba(255,255,255,.07)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.12)');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  const r = rng(seed), light = lum(base) > 0.5;
  g.lineWidth = 0.12;
  for (let i = 0; i < h * 1.6; i++) {
    const yy = y + r() * h;
    g.strokeStyle = light ? `rgba(0,0,0,${0.02 + r() * 0.04})` : `rgba(255,255,255,${0.012 + r() * 0.025})`;
    g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
  }
}
function screw(g, x, y) {
  const gr = g.createRadialGradient(x - 1, y - 1, 0.5, x, y, 3.6);
  gr.addColorStop(0, '#e9ecef'); gr.addColorStop(1, '#6f757c');
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(x + 0.3, y + 0.4, 3.7, 0, 7); g.fill();
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
  g.strokeStyle = '#41464c'; g.lineWidth = 0.7; g.beginPath();
  g.moveTo(x - 1.8, y); g.lineTo(x + 1.8, y); g.moveTo(x, y - 1.8); g.lineTo(x, y + 1.8); g.stroke();
}
function ears(g, h, hh) {
  const ex = PANEL_W / 2 - HOLE_X;
  for (let k = 0; k < h; k++) {
    const y = hh - (k + 0.5) * U + GAP / 2;
    screw(g, ex, y); screw(g, PANEL_W - ex, y);
  }
}
function led(g, x, y, color, r = 0.9) {
  g.fillStyle = color; g.shadowColor = color; g.shadowBlur = 2.5;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.shadowBlur = 0;
}
function slits(g, x, y, w, h, color, horiz = true) {
  g.fillStyle = color;
  if (horiz) for (let yy = y; yy + 1.6 <= y + h; yy += 3.4) { rr(g, x, yy, w, 1.6, 0.8); g.fill(); }
  else for (let xx = x; xx + 1.6 <= x + w; xx += 3.4) { rr(g, xx, y, 1.6, h, 0.8); g.fill(); }
}
function cover(g, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); g.restore();
}
function gridFit(n, cw, ch, aw, ah, maxRows = 8) {
  let best = { rows: 1, cols: n, s: 0 };
  for (let rows = 1; rows <= Math.min(n, maxRows); rows++) {
    const cols = Math.ceil(n / rows), s = Math.min(1, aw / (cols * cw), ah / (rows * ch));
    if (s > best.s + 0.01) best = { rows, cols, s };
  }
  return best;
}

// ---- ports ----
function port(g, k, x, y, s, ink, label) {
  const P = PORTS[k] || { w: 12, h: 6 }, w = P.w * s, h = P.h * s, x0 = x - w / 2, y0 = y - h / 2;
  const hole = '#0a0b0c';
  switch (k) {
    case 'usbc': g.fillStyle = hole; rr(g, x0, y0, w, h, h / 2); g.fill(); g.fillStyle = '#9aa0a6'; rr(g, x0 + w * 0.22, y - 0.35 * s, w * 0.56, 0.7 * s, 0.3); g.fill(); break;
    case 'usba': g.fillStyle = hole; rr(g, x0, y0, w, h, 0.4); g.fill(); g.fillStyle = '#2f6fd6'; g.fillRect(x0 + 1.2 * s, y0 + 0.9 * s, w - 2.4 * s, h * 0.38); break;
    case 'hdmi': case 'dp':
      g.fillStyle = hole; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + w, y0);
      if (k === 'hdmi') { g.lineTo(x0 + w, y0 + h * 0.55); g.lineTo(x0 + w - 2 * s, y0 + h); g.lineTo(x0 + 2 * s, y0 + h); g.lineTo(x0, y0 + h * 0.55); }
      else { g.lineTo(x0 + w, y0 + h); g.lineTo(x0 + 2.2 * s, y0 + h); g.lineTo(x0, y0 + h * 0.6); }
      g.closePath(); g.fill(); g.fillStyle = '#c9a54a'; g.fillRect(x0 + 2.5 * s, y - 0.4 * s, w - 5 * s, 0.8 * s); break;
    case 'rj45': rj45(g, x0, y0, w, h, false, s); break;
    case 'sfp': g.fillStyle = '#8b9096'; rr(g, x0, y0, w, h, 0.4); g.fill(); g.fillStyle = hole; g.fillRect(x0 + 0.8 * s, y0 + 0.8 * s, w - 1.6 * s, h - 1.6 * s); break;
    case 'button': g.strokeStyle = '#8b9096'; g.lineWidth = 0.9 * s; g.beginPath(); g.arc(x, y, w / 2 - 0.5, 0, 7); g.stroke(); led(g, x, y, '#4da3ff', 1.2 * s); break;
    case 'iec': g.fillStyle = hole; g.beginPath(); g.moveTo(x0 + 3 * s, y0); g.lineTo(x0 + w - 3 * s, y0); g.lineTo(x0 + w, y0 + 4 * s); g.lineTo(x0 + w, y0 + h); g.lineTo(x0, y0 + h); g.lineTo(x0, y0 + 4 * s); g.closePath(); g.fill();
      g.fillStyle = '#b8bcc0'; for (const dx of [-6, 0, 6]) g.fillRect(x + dx * s - 0.6 * s, y - (dx ? 0 : 3) * s - 1.5 * s, 1.2 * s, 3.5 * s); break;
    case 'dc': g.fillStyle = hole; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill(); g.fillStyle = '#b8bcc0'; g.beginPath(); g.arc(x, y, 0.9 * s, 0, 7); g.fill(); break;
    case 'audio': g.fillStyle = hole; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill(); g.strokeStyle = '#7b8086'; g.lineWidth = 0.5; g.stroke(); break;
    case 'sd': g.fillStyle = hole; rr(g, x0, y0, w, h, 0.4); g.fill(); break;
    case 'toggle': g.fillStyle = hole; rr(g, x0, y0, w, h, 1); g.fill(); g.fillStyle = '#d9473f'; rr(g, x0 + 1 * s, y0 + 1 * s, w / 2, h - 2 * s, 0.8); g.fill(); break;
    case 'serial': g.fillStyle = hole; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + w, y0); g.lineTo(x0 + w - 2 * s, y0 + h); g.lineTo(x0 + 2 * s, y0 + h); g.closePath(); g.fill(); break;
    case 'fan': {
      g.fillStyle = hole; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill();
      g.strokeStyle = '#6f757c'; g.lineWidth = 0.6;
      for (let r = w / 2 - 1; r > 2; r -= 3.2 * s) { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }
      for (let a = 0; a < 4; a++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a * 1.571 + 0.785) * w / 2, y + Math.sin(a * 1.571 + 0.785) * w / 2); g.stroke(); }
      break;
    }
    default: g.fillStyle = hole; rr(g, x0, y0, w, h, 0.8); g.fill(); text(g, label.slice(0, 6), x, y, 2.6 * s, '#9aa0a6', 'center', 600);
  }
}
function rj45(g, x, y, w, h, leds, s = 1) {
  g.fillStyle = '#0a0b0c'; rr(g, x, y, w, h, 0.5); g.fill();
  g.fillStyle = '#1b1d20'; g.fillRect(x + w * 0.3, y + h - 2.2 * s, w * 0.4, 2.2 * s);
  g.fillStyle = '#b59a4b'; for (let i = 0; i < 8; i++) g.fillRect(x + w * 0.18 + i * w * 0.0875, y + 1 * s, 0.45 * s, 2 * s);
  if (leds) { led(g, x + 1.6 * s, y + h - 1.4 * s, leds[0], 0.7 * s); led(g, x + w - 1.6 * s, y + h - 1.4 * s, leds[1], 0.7 * s); }
}
// A row (or rows) of ports centred in a box. Returns nothing; draws captions when there is room.
function portRow(g, list, x, y, w, h, ink, captions = true) {
  if (!list.length) return;
  const gap = 5, total = list.reduce((a, p) => a + (PORTS[p.k]?.w || 12) + gap, -gap);
  const maxH = Math.max(...list.map(p => PORTS[p.k]?.h || 6));
  const cap = captions && h >= maxH + 9;
  const s = Math.min(1, w / total, (h - (cap ? 7 : 2)) / maxH);
  let xx = x + (w - total * s) / 2;
  const cy = y + h / 2 - (cap ? 3 : 0);
  for (const p of list) {
    const pw = (PORTS[p.k]?.w || 12) * s;
    port(g, p.k, xx + pw / 2, cy, s, ink, p.n);
    if (cap) text(g, p.n, xx + pw / 2, cy + maxH * s / 2 + 3.6, 2.4, ink, 'center', 600);
    xx += pw + gap * s;
  }
}
function portWidth(list) { return list.reduce((a, p) => a + (PORTS[p.k]?.w || 12) + 5, -5); }

// Vent patterns shared by covers, shelves and blank panels. k scales hole size and pitch.
export const VENT_STYLES = [['mesh', 'Mesh'], ['vent', 'Slots'], ['vslot', 'Vertical slots'], ['hex', 'Hex'], ['round', 'Round holes'], ['diamond', 'Diamond'], ['grid', 'Square grid'], ['diagonal', 'Diagonal']];
const HOLE_K = { s: 0.65, m: 1, l: 1.6 };
function ventCut(g, st, x0, y0, w, h, size = 'm') {
  const k = HOLE_K[size] || 1;
  const V = {
    mesh: () => { const p = 4.2 * k, r = 1.55 * k; for (let y = y0 + r + 0.4, j = 0; y + r <= y0 + h; y += p * 0.866, j++) for (let x = x0 + r + 0.4 + (j % 2 ? p / 2 : 0); x + r <= x0 + w; x += p) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } },
    vent: () => { const sw = 26 * Math.min(k, 1.2), sh = 2.2 * k; for (let y = y0 + 1; y + sh <= y0 + h; y += sh + 2.4 * k) for (let x = x0 + 2; x + sw <= x0 + w; x += sw + 4) { rr(g, x, y, sw, sh, sh / 2); g.fill(); } },
    vslot: () => { const sw = 2.4 * k; for (let x = x0 + 2; x + sw <= x0 + w; x += sw + 2.8 * k) { rr(g, x, y0 + 1, sw, h - 2, sw / 2); g.fill(); } },
    hex: () => { const r = 3 * k, px = r * 1.732 + 1.4 * k, py = r * 1.5 + 1.2 * k; for (let j = 0, y = y0 + r + 0.5; y + r <= y0 + h; y += py, j++) for (let x = x0 + r + (j % 2 ? px / 2 : 0); x + r <= x0 + w; x += px) { g.beginPath(); for (let q = 0; q < 6; q++) { const a = Math.PI / 6 + q * Math.PI / 3; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); } },
    round: () => { const r = 2.2 * k, p = 6 * k; for (let j = 0, y = y0 + r + 0.5; y + r <= y0 + h; y += p * 0.866, j++) for (let x = x0 + r + (j % 2 ? p / 2 : 0); x + r <= x0 + w; x += p) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } },
    grid: () => { const q = 4 * k, p = 6 * k; for (let y = y0 + 1; y + q <= y0 + h; y += p) for (let x = x0 + 1; x + q <= x0 + w; x += p) { rr(g, x, y, q, q, 0.5); g.fill(); } },
    diagonal: () => { const t = 2.6 * k, p = 6 * k; g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); for (let x = x0 - h; x < x0 + w; x += p) { g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x + t, y0 + h); g.lineTo(x + t + h, y0); g.lineTo(x + h, y0); g.closePath(); g.fill(); } g.restore(); },
    diamond: () => { const r = 3 * k, p = 7.2 * k; for (let j = 0, y = y0 + r + 0.5; y + r <= y0 + h; y += p / 2, j++) for (let x = x0 + r + (j % 2 ? p / 2 : 0); x + r <= x0 + w; x += p) { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill(); } },
  };
  if (!V[st]) return false;
  cut(g, V[st]); return true;
}

// ---- face drawers ----
const FACE = {
  screen(g, it, c) {
    const o = it.opts, d = clamp(num(o.size, 7), 2, 20) * 25.4;
    const [aw, ah] = String(o.aspect || '16:9').split(':').map(Number);
    let sw = d * aw / Math.hypot(aw, ah), sh = d * ah / Math.hypot(aw, ah);
    const s = Math.min(1, (c.iw - 2) / sw, (c.hh - 3) / sh); sw *= s; sh *= s;
    const x = c.ix + (c.iw - sw) / 2, y = (c.hh - sh) / 2;
    g.fillStyle = '#050607'; rr(g, x - 1, y - 1, sw + 2, sh + 2, 1); g.fill();
    const gr = g.createLinearGradient(x, y, x + sw, y + sh); gr.addColorStop(0, '#0f2338'); gr.addColorStop(1, '#14324a');
    g.fillStyle = gr; g.fillRect(x, y, sw, sh);
    const r = rng(it.id), pad = sw * 0.04, cw = (sw - pad * 4) / 3, ch = (sh - pad * 3) * 0.5;
    g.fillStyle = 'rgba(160,200,255,.14)'; g.fillRect(x, y, sw, Math.max(2.5, sh * 0.09));
    const cols = ['#5fd4a0', '#6aa8ff', '#ffb35c'];
    for (let i = 0; i < 3; i++) {
      const cx = x + pad + i * (cw + pad), cy = y + sh * 0.16;
      g.fillStyle = 'rgba(255,255,255,.06)'; rr(g, cx, cy, cw, ch, 1); g.fill();
      g.strokeStyle = cols[i]; g.lineWidth = Math.max(0.35, sh * 0.012); g.beginPath();
      for (let k = 0; k <= 12; k++) { const px = cx + 1 + k * (cw - 2) / 12, py = cy + ch * (0.75 - r() * 0.5); k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke();
    }
    for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,255,255,.1)'; rr(g, x + pad, y + sh * 0.16 + ch + pad + i * sh * 0.07, (sw - pad * 2) * (0.4 + r() * 0.6), sh * 0.035, 0.5); g.fill(); }
    c.glow = true;
  },
  network(g, it, c) {
    const o = it.opts, nP = clamp(Math.round(num(o.ports)), 0, 48), nS = clamp(Math.round(num(o.sfp)), 0, 8);
    const left = 34, ax = c.ix + left, aw = c.iw - left - 4;
    const label = fit(g, it.name || o.kind || 'Switch', left - 6, 3);
    text(g, label, c.ix + 3, c.hh / 2 - 3, 3, c.ink, 'left');
    if (o.poe) text(g, 'PoE+', c.ix + 3, c.hh / 2 + 3, 2.6, '#f2b84b', 'left', 700);
    led(g, c.ix + 4, c.hh - 4.5, '#43d17c');
    const JW = 11.6, JH = 9.6, PXX = 13.4, PY = 12.4, SW = 14.2, SP = 16.4;
    const rowsMax = Math.max(1, Math.floor((c.hh - 5) / PY));
    let rows = 1, s = 1;
    for (rows = 1; rows <= rowsMax; rows++) {
      const w = Math.ceil(nP / rows) * PXX + (nS ? 4 + Math.ceil(nS / rows) * SP : 0);
      s = Math.min(1, aw / w); if (s >= 1) break;
    }
    rows = Math.min(rows, rowsMax);
    const pc = Math.ceil(nP / rows), sc = Math.ceil(nS / rows);
    const tw = (pc * PXX + (nS ? 4 + sc * SP : 0)) * s, th = (rows * PY - (PY - JH)) * s;
    let x0 = ax + (aw - tw) / 2; const y0 = (c.hh - th) / 2, r = rng(it.id);
    for (let i = 0; i < nP; i++) {
      const col = Math.floor(i / rows), row = i % rows;
      const on = r() > 0.35;
      rj45(g, x0 + col * PXX * s, y0 + row * PY * s, JW * s, JH * s, [on ? '#43d17c' : '#1c2a20', on && r() > 0.5 ? '#f2b84b' : '#2a2618'], s);
      (c.ports ||= []).push({ x: x0 + col * PXX * s + JW * s / 2, y: y0 + row * PY * s + JH * s / 2, w: JW * s, h: JH * s });
    }
    x0 += (pc * PXX + 4) * s;
    for (let i = 0; i < nS; i++) {
      const col = Math.floor(i / rows), row = i % rows, x = x0 + col * SP * s, y = y0 + row * PY * s;
      g.fillStyle = '#8b9096'; rr(g, x, y, SW * s, JH * s, 0.4); g.fill();
      g.fillStyle = '#0a0b0c'; g.fillRect(x + 0.9 * s, y + 0.9 * s, (SW - 1.8) * s, (JH - 1.8) * s);
    }
  },
  patch(g, it, c) {
    const n = clamp(Math.round(num(it.opts.ports)), 1, 48), CW = 16.6, CH = 21;
    const f = gridFit(n, CW, CH, c.iw - 8, c.hh - 4);
    const tw = f.cols * CW * f.s, th = f.rows * CH * f.s, x0 = c.ix + (c.iw - tw) / 2, y0 = (c.hh - th) / 2;
    for (let i = 0; i < n; i++) {
      const col = i % f.cols, row = Math.floor(i / f.cols), x = x0 + col * CW * f.s, y = y0 + row * CH * f.s;
      text(g, String(i + 1), x + CW * f.s / 2, y + 2.6 * f.s, 2.4 * f.s, c.dim, 'center', 600);
      g.fillStyle = '#ececea'; rr(g, x + 1 * f.s, y + 4.6 * f.s, 14.6 * f.s, 15.4 * f.s, 1); g.fill();
      rj45(g, x + 2.4 * f.s, y + 6.4 * f.s, 11.8 * f.s, 10 * f.s, null, f.s);
      (c.ports ||= []).push({ x: x + 8.3 * f.s, y: y + 11.4 * f.s, w: 11.8 * f.s, h: 10 * f.s });
    }
  },
  io(g, it, c) { /* drawn by the common front I/O pass */ c.ioMain = true; },
  storage(g, it, c) {
    const L = driveLayout(it), cv = it.opts.cover, cx = PANEL_W / 2, cy = c.hh / 2;
    const win = [c.ix + 2, 2.6, c.iw - 4, c.hh - 5.2];
    if (cv === 'open') { cut(g, () => { rr(g, ...win, 1.5); g.fill(); }); c.cut = true; }
    else if (cv !== 'bays' && ventCut(g, cv, win[0] + 1, win[1] + 1, win[2] - 2, win[3] - 2, it.opts.holes)) {
      c.cut = true;
      L.pos.forEach((p, i) => led(g, c.ix + 0.9, cy - p.y, i % 3 ? '#4da3ff' : '#43d17c', 0.6));
    } else {
      const r = rng(it.id);
      for (const p of L.pos) {
        const x = cx + p.x - L.f.w / 2, y = cy - p.y - L.f.h / 2;
        g.fillStyle = 'rgba(0,0,0,.55)'; rr(g, x - 0.6, y - 0.6, L.f.w + 1.2, L.f.h + 1.2, 1); g.fill();
        g.fillStyle = shade(c.base, c.light ? -0.08 : 0.1); rr(g, x, y, L.f.w, L.f.h, 0.8); g.fill();
        const up = L.f.h > L.f.w;
        if (up) { slits(g, x + 2, y + 3, L.f.w - 4, L.f.h * 0.6, 'rgba(0,0,0,.45)', true); g.fillStyle = shade(c.base, c.light ? -0.25 : 0.25); rr(g, x + 1.2, y + L.f.h - 9, L.f.w - 2.4, 6, 1); g.fill(); led(g, x + L.f.w / 2, y + 1.8, '#4da3ff', 0.6); }
        else { slits(g, x + 3, y + 2, L.f.w * 0.55, L.f.h - 4, 'rgba(0,0,0,.45)', false); g.fillStyle = shade(c.base, c.light ? -0.25 : 0.25); rr(g, x + L.f.w - 18, y + 1.5, 15, Math.max(2, L.f.h - 3), 1); g.fill(); led(g, x + L.f.w * 0.62, y + L.f.h / 2 - 2, '#4da3ff', 0.7); led(g, x + L.f.w * 0.62, y + L.f.h / 2 + 2, r() > 0.4 ? '#43d17c' : '#1c2a20', 0.7); }
      }
    }
  },
  fan(g, it, c) {
    const L = fanLayout(it), cx = PANEL_W / 2, cy = c.hh / 2, o = it.opts;
    const blade = o.color === 'white' ? '#d9dcdf' : o.color === 'grey' ? '#7c8289' : '#1e2023';
    L.pos.forEach((p, i) => {
      const s = L.f.w, x = cx + p.x, y = cy - p.y, r = s * 0.46;
      g.fillStyle = '#121315'; rr(g, x - s / 2, y - s / 2, s, s, s * 0.08); g.fill();
      g.fillStyle = 'rgba(255,255,255,.06)'; for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(x + dx * s * 0.41, y + dy * s * 0.41, s * 0.03, 0, 7); g.fill(); }
      g.fillStyle = '#050506'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      const rot = rng(it.id + i)() * 6.28;
      g.fillStyle = blade;
      for (let k = 0; k < 7; k++) {
        const a = rot + k * 2 * Math.PI / 7;
        g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3);
        g.quadraticCurveTo(x + Math.cos(a + 0.5) * r * 0.75, y + Math.sin(a + 0.5) * r * 0.75, x + Math.cos(a + 0.75) * r * 0.95, y + Math.sin(a + 0.75) * r * 0.95);
        g.quadraticCurveTo(x + Math.cos(a + 0.2) * r * 0.85, y + Math.sin(a + 0.2) * r * 0.85, x + Math.cos(a - 0.25) * r * 0.3, y + Math.sin(a - 0.25) * r * 0.3);
        g.fill();
      }
      g.fillStyle = '#2a2d31'; g.beginPath(); g.arc(x, y, r * 0.3, 0, 7); g.fill();
      if (o.airflow === 'in' || o.airflow === 'out') {
        g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(0.5, s * 0.012);
        g.beginPath(); g.arc(x, y, r * 0.16, 0, 7); g.stroke();
        if (o.airflow === 'out') { g.beginPath(); g.arc(x, y, r * 0.05, 0, 7); g.fillStyle = 'rgba(255,255,255,.55)'; g.fill(); }
        else { const q = r * 0.11; g.beginPath(); g.moveTo(x - q, y - q); g.lineTo(x + q, y + q); g.moveTo(x + q, y - q); g.lineTo(x - q, y + q); g.stroke(); }
      }
      if (o.guard === 'grill') {
        g.strokeStyle = c.light ? '#9aa0a6' : '#5b6168'; g.lineWidth = Math.max(0.5, s * 0.014);
        for (let rr2 = r; rr2 > r * 0.25; rr2 -= Math.max(3, s * 0.09)) { g.beginPath(); g.arc(x, y, rr2, 0, 7); g.stroke(); }
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
      } else if (o.guard === 'filter') {
        g.fillStyle = c.light ? 'rgba(210,214,218,.72)' : 'rgba(40,43,47,.72)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        g.fillStyle = 'rgba(0,0,0,.35)'; const p2 = Math.max(1.2, s * 0.03);
        for (let yy = y - r; yy < y + r; yy += p2) for (let xx = x - r; xx < x + r; xx += p2) if ((xx - x) ** 2 + (yy - y) ** 2 < r * r) g.fillRect(xx, yy, p2 * 0.45, p2 * 0.45);
      }
    });
  },
  compute(g, it, c) {
    const n = clamp(Math.round(num(it.opts.nodes, 1)), 1, 12), gap = 1.6, bw = (c.iw - 4 - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const x = c.ix + 2 + i * (bw + gap), y = 2.2, h = c.hh - 4.4;
      g.fillStyle = shade(c.base, c.light ? -0.06 : 0.07); rr(g, x, y, bw, h, 1.2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.4; g.stroke();
      if (bw >= 36) {
        slits(g, x + 4, y + 3, bw - 8, h * 0.45, 'rgba(0,0,0,.45)', true);
        port(g, 'button', x + 7, y + h - 6, 0.8, c.ink, '');
        port(g, 'usba', x + 19, y + h - 6, 0.8, c.ink, ''); port(g, 'usbc', x + 31, y + h - 6, 0.8, c.ink, '');
        if (i === 0 && bw > 60) text(g, fit(g, it.name || it.opts.kind, bw - 44, 2.6), x + bw - 3, y + h - 6, 2.6, c.dim, 'right');
      } else {
        slits(g, x + 2, y + 3, bw - 4, h - 12, 'rgba(0,0,0,.45)', bw < 16 ? false : true);
        led(g, x + bw / 2, y + h - 5, '#43d17c', 0.8);
      }
    }
  },
  power(g, it, c) {
    port(g, 'toggle', c.ix + 10, c.hh / 2, Math.min(1.4, (c.hh - 8) / 8), c.ink, '');
    led(g, c.ix + 10, c.hh / 2 - 8, '#e5483f', 0.8);
    if (it.opts.face === 'rear') { // outlets on the back: the front is just the switch and a name
      text(g, fit(g, it.name || 'PDU', c.iw - 40, 3.2), c.ix + 22, c.hh / 2, 3.2, c.dim, 'left');
      return;
    }
    outlets(g, it.opts, c.ix + 22, c.iw - 26, c.hh, c.ink, c.dim);
  },
  shelf(g, it, c) {
    const lip = Math.min(10, c.hh * 0.3);
    const st = it.opts.lip === 'vent' ? 'vslot' : it.opts.lip;
    if (!ventCut(g, st, c.ix + 3, 3, c.iw - 6, c.hh - lip - 5, it.opts.holes)) cut(g, () => g.fillRect(c.ix, 0, c.iw, c.hh - lip));
    c.cut = true; c.ioBox = [c.ix, c.hh - lip, c.iw, lip];
  },
  blank(g, it, c) {
    const st = it.opts.style;
    const m = Math.min(5, c.hh * 0.12);
    if (ventCut(g, st, c.ix + 6, m, c.iw - 12, c.hh - 2 * m, it.opts.holes)) c.cut = true;
    else if (st === 'brush') {
      const h = Math.min(c.hh * 0.42, 16), y = (c.hh - h) / 2, x = c.ix + 10, w = c.iw - 20;
      g.fillStyle = '#060708'; rr(g, x, y, w, h, h / 2); g.fill();
      g.strokeStyle = '#2b2e33'; g.lineWidth = 0.35;
      for (let xx = x + 2; xx < x + w - 2; xx += 0.9) { g.beginPath(); g.moveTo(xx, y + 1); g.lineTo(xx + 0.4, y + h / 2 - 0.4); g.moveTo(xx, y + h - 1); g.lineTo(xx + 0.4, y + h / 2 + 0.4); g.stroke(); }
    } else if (it.name) text(g, fit(g, it.name, c.iw - 20, 3.4), PANEL_W / 2, c.hh / 2, 3.4, c.dim, 'center');
  },
  ups(g, it, c) {
    const lh = Math.min(18, c.hh - 10), lw = lh * 2.1, x = c.ix + 8, y = (c.hh - lh) / 2;
    g.fillStyle = '#0b0c0d'; rr(g, x - 1, y - 1, lw + 2, lh + 2, 1); g.fill();
    g.fillStyle = '#2f5a45'; g.fillRect(x, y, lw, lh);
    text(g, '120V', x + 2, y + lh * 0.3, lh * 0.26, '#a9f5c9', 'left', 700);
    g.fillStyle = '#a9f5c9'; g.fillRect(x + 2, y + lh * 0.62, lw * 0.6, lh * 0.18);
    for (let i = 0; i < 3; i++) port(g, 'button', x + lw + 9 + i * 10, c.hh / 2, 0.8, c.ink, '');
    slits(g, c.ix + c.iw * 0.62, 4, c.iw * 0.34, c.hh - 8, 'rgba(0,0,0,.5)', true);
    if (it.name) text(g, fit(g, it.name, c.iw * 0.2, 2.8), x, c.hh - 3.2, 2.6, c.dim, 'left');
  },
  custom(g, it, c) {
    text(g, fit(g, it.name || 'Custom', c.iw - 30, 3.6), c.ix + 6, c.hh / 2, 3.6, c.ink, 'left');
    led(g, c.ix + c.iw - 6, c.hh / 2, '#43d17c');
  },
};

// A PDU's outlets (or USB-C PD ports) spread over x..x+w on a strip hh tall.
function outlets(g, o, ax, aw, hh, ink, dim) {
  const n = clamp(Math.round(num(o.outlets, 4)), 1, 12);
  if (o.style === 'usb') {
    const f = gridFit(n, 22, 14, aw, hh - 4);
    const tw = f.cols * 22 * f.s, x0 = ax + (aw - tw) / 2, y0 = (hh - f.rows * 14 * f.s) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + (i % f.cols) * 22 * f.s + 11 * f.s, y = y0 + Math.floor(i / f.cols) * 14 * f.s + 6 * f.s;
      port(g, 'usbc', x, y, f.s * 1.2, ink, ''); text(g, 'PD', x, y + 5.4 * f.s, 2.4 * f.s, dim, 'center');
    }
    return;
  }
  const sz = Math.min(hh - 6, 34), f = gridFit(n, sz + 4, sz + 4, aw, hh - 2);
  const step = (sz + 4) * f.s, tw = f.cols * step, x0 = ax + (aw - tw) / 2, y0 = (hh - f.rows * step) / 2;
  for (let i = 0; i < n; i++) {
    const s = sz * f.s, x = x0 + (i % f.cols) * step + 2 * f.s, y = y0 + Math.floor(i / f.cols) * step + 2 * f.s;
    g.fillStyle = '#e6e5df'; rr(g, x, y, s, s, o.style === 'eu' ? s / 2 : s * 0.18); g.fill();
    g.fillStyle = '#1b1c1e';
    if (o.style === 'eu') { for (const dx of [-0.2, 0.2]) { g.beginPath(); g.arc(x + s * (0.5 + dx), y + s / 2, s * 0.06, 0, 7); g.fill(); } }
    else if (o.style === 'uk') { g.fillRect(x + s * 0.45, y + s * 0.18, s * 0.1, s * 0.22); g.fillRect(x + s * 0.22, y + s * 0.6, s * 0.2, s * 0.1); g.fillRect(x + s * 0.58, y + s * 0.6, s * 0.2, s * 0.1); }
    else { g.fillRect(x + s * 0.3, y + s * 0.25, s * 0.08, s * 0.28); g.fillRect(x + s * 0.62, y + s * 0.25, s * 0.08, s * 0.32); g.beginPath(); g.arc(x + s * 0.5, y + s * 0.74, s * 0.07, Math.PI, 0); g.lineTo(x + s * 0.57, y + s * 0.82); g.lineTo(x + s * 0.43, y + s * 0.82); g.fill(); }
  }
}

// Front panel. Returns { canvas, cut, glow }.
export function drawFace(it, photo) {
  const hh = it.h * U - GAP, base = panelColor(it.color), light = lum(base) > 0.5;
  const [cv, g] = canvas(PANEL_W, hh);
  metal(g, 0, 0, PANEL_W, hh, base, it.id);
  const c = { ix: EAR, iw: INNER_W, hh, base, light, ink: light ? '#24272b' : '#e3e6ea', dim: light ? '#5d636b' : '#8d949c' };
  const front = parsePorts(it.io.front);
  if (photo && it.face) {
    if (it.type === 'shelf') FACE.shelf(g, it, c);
    else cover(g, photo, 0, 0, PANEL_W, hh);
  } else {
    let strip = null;
    if (front.length && it.type !== 'io' && it.type !== 'shelf') {
      const w = Math.min(portWidth(front) + 8, c.iw * 0.45);
      strip = [c.ix + c.iw - w, 0, w, hh]; c.iw -= w + 2;
      g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(strip[0] + 1, 2, 0.4, hh - 4);
    }
    (FACE[it.type] || FACE.custom)(g, it, c);
    if (it.type === 'io') { portRow(g, front, c.ix + 4, 0, c.iw - 8, hh, c.dim); if (it.name) text(g, fit(g, it.name, 40, 2.4), c.ix + 2, 3.4, 2.4, c.dim, 'left'); }
    else if (it.type === 'shelf' && front.length) { const b = c.ioBox; portRow(g, front, b[0] + 4, b[1], b[2] - 8, b[3], c.dim, false); }
    else if (strip) portRow(g, front, strip[0] + 3, strip[1], strip[2] - 6, strip[3], c.dim);
  }
  ears(g, it.h, hh);
  // RJ45 jack centres in panel mm (x from the left edge, y from the top), for cables.
  return { canvas: cv, cut: !!c.cut, glow: !!c.glow && !(photo && it.face), ports: photo && it.face ? [] : c.ports || [] };
}

// Rear panel of a unit: its rear I/O on the body colour.
export function drawBack(it, w, h) {
  const base = shade(panelColor(it.color), lum(panelColor(it.color)) > 0.5 ? -0.12 : 0.06), light = lum(base) > 0.5;
  const [cv, g] = canvas(w, h);
  metal(g, 0, 0, w, h, base, it.id + 'b');
  const list = parsePorts(it.io.back), ink = light ? '#4a5057' : '#9aa1a9';
  if (it.type === 'power' && it.opts.face === 'rear') { // rear outlets, outlet 1 on the left seen from behind
    const ow = list.length ? w * 0.68 : w;
    outlets(g, it.opts, 6, ow - 12, h, light ? '#24272b' : '#e3e6ea', ink);
    if (list.length) portRow(g, list, ow, 0, w - ow - 4, h, ink);
    return cv;
  }
  portRow(g, list, 4, 0, w - 8, h, ink);
  return cv;
}

// Front of an item sitting behind the panel (photo or a labelled box).
export function drawBoxFace(c, w, h, photo) {
  const base = panelColor(c.color), light = lum(base) > 0.5;
  const [cv, g] = canvas(w, h, Math.min(PX, 900 / Math.max(w, h)));
  metal(g, 0, 0, w, h, base, c.id);
  if (photo) cover(g, photo, 0, 0, w, h);
  else {
    const size = clamp(Math.min(h * 0.22, w * 0.1), 2.4, 7);
    text(g, fit(g, c.name || 'Item', w - 6, size), w / 2, h / 2, size, light ? '#3a3f45' : '#c6cbd1', 'center');
    led(g, w - 4, h - 4, '#43d17c', 0.8);
  }
  return cv;
}

export function driveLabel(tb) {
  const [cv, g] = canvas(101.6, 147, 2.5);
  metal(g, 0, 0, 101.6, 147, '#a7adb3', 'd');
  g.fillStyle = '#f3f3f0'; rr(g, 8, 10, 85.6, 110, 2); g.fill();
  g.fillStyle = '#2f6fd6'; g.fillRect(8, 10, 85.6, 16);
  text(g, num(tb) ? `${num(tb)} TB` : 'HDD', 50.8, 45, 12, '#1d1f22', 'center', 800);
  g.fillStyle = '#c7c7c2'; for (let i = 0; i < 5; i++) g.fillRect(16, 64 + i * 9, 50 + (i * 13) % 20, 2.4);
  return cv;
}
export function driveEnd() {
  const [cv, g] = canvas(101.6, 26.1, 3);
  metal(g, 0, 0, 101.6, 26.1, '#8f959b', 'e');
  g.fillStyle = '#3b3f44'; for (const x of [6, 95.6]) { g.beginPath(); g.arc(x, 6.3, 1.3, 0, 7); g.fill(); g.beginPath(); g.arc(x, 19.8, 1.3, 0, 7); g.fill(); }
  return cv;
}
// One rail strip, one U tall, with the three square cage-nut holes.
export function railTex(color, holeX) {
  const [cv, g] = canvas(20, U, 8);
  metal(g, 0, 0, 20, U, color, 'r');
  g.fillStyle = '#050505';
  for (const y of [6.35, 22.225, 38.1]) g.fillRect(holeX - 4.75, U - y - 4.75, 9.5, 9.5);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, 20, 0.3);
  return cv;
}
export function textSprite(s, color) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 40px ui-monospace, SFMono-Regular, Menlo, monospace'; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(s, 48, 34);
  return c;
}
export function shadowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return c;
}

// ---- real products ----
// One face of a product (front, or rear as seen from behind), drawn at its true size.
export function drawProductFace(p, face) {
  const [cv, g] = canvas(p.w, p.h, 6), light = lum(p.body) > 0.5, ink = light ? '#5b6168' : '#a3a9b0';
  g.fillStyle = p.body; rr(g, 0, 0, p.w, p.h, p.radius || 2); g.fill();
  const gr = g.createLinearGradient(0, 0, 0, p.h);
  gr.addColorStop(0, 'rgba(255,255,255,.18)'); gr.addColorStop(0.55, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.10)');
  g.fillStyle = gr; rr(g, 0, 0, p.w, p.h, p.radius || 2); g.fill();
  for (const e of p[face] || []) productPart(g, e, ink, light);
  return cv;
}
function productPart(g, e, ink, light) {
  const cap = e.cap ? () => text(g, e.cap, e.x, e.y + 8.2, 2.3, ink, 'center', 600) : () => {};
  switch (e.t) {
    case 'lcm': { // small status display behind a glossy pill
      g.fillStyle = '#0b0f14'; rr(g, e.x - e.w / 2, e.y - e.h / 2, e.w, e.h, e.h / 2); g.fill();
      g.fillStyle = '#1d6fb8'; rr(g, e.x - e.w / 2 + 3.2, e.y - e.h / 2 + 2.2, e.w - 6.4, e.h - 4.4, 1); g.fill();
      g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(e.x - e.w / 2 + 5, e.y - 1.6, e.w * 0.45, 0.9); g.fillRect(e.x - e.w / 2 + 5, e.y + 0.8, e.w * 0.3, 0.7);
      break;
    }
    case 'led': led(g, e.x, e.y, '#4da3ff', 1.1); break;
    case 'pin': g.fillStyle = light ? '#9aa0a6' : '#14161a'; g.beginPath(); g.arc(e.x, e.y, 0.8, 0, 7); g.fill(); break;
    case 'rj45': {
      const w = 11.6, h = 9.6;
      g.fillStyle = light ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.08)'; rr(g, e.x - w / 2 - 0.7, e.y - h / 2 - 0.7, w + 1.4, h + 1.4, 1); g.fill();
      rj45(g, e.x - w / 2, e.y - h / 2, w, h, [e.poe ? '#f2b84b' : '#43d17c', e.fast ? '#4da3ff' : '#43d17c']);
      cap(); break;
    }
    default: port(g, e.t, e.x, e.y, 1, ink, e.cap || e.t); cap();
  }
}
// The unit's front: a mounting plate in the unit's colour with an opening the product's front shows through.
export function drawPlate(it, p, seatAt) {
  const hh = it.h * U - GAP, base = panelColor(it.color);
  const [cv, g] = canvas(PANEL_W, hh);
  metal(g, 0, 0, PANEL_W, hh, base, it.id);
  const pad = 1.2;
  cut(g, () => { rr(g, seatAt.x - pad, seatAt.y - pad, p.w + pad * 2, p.h + pad * 2, (p.radius || 2) + pad); g.fill(); });
  ears(g, it.h, hh);
  // Front RJ45 centres in panel mm, numbered like the switch's ports, for patch cables. Keystones in the plate
  // (a mini patch) take their place: then the plate's ports are its keystones.
  let ports = (p.front || []).filter(e => e.t === 'rj45' && !e.io).map(e => ({ x: seatAt.x + e.x, y: seatAt.y + e.y, w: 11.6, h: 9.6 }));
  if (seatAt.keys) {
    ports = [];
    const dim = lum(base) > 0.5 ? '#555a60' : '#aab0b6';
    for (let i = 0; i < seatAt.keys; i++) {
      const x = seatAt.kx + i * 16.6, y = seatAt.ky;
      text(g, String.fromCharCode(65 + i), x + 8.3, y + 2.6, 2.4, dim, 'center', 600);
      g.fillStyle = '#ececea'; rr(g, x + 1, y + 4.6, 14.6, 15.4, 1); g.fill();
      rj45(g, x + 2.4, y + 6.4, 11.8, 10, null, 1);
      ports.push({ x: x + 8.3, y: y + 11.4, w: 11.8, h: 10 });
    }
  }
  return { canvas: cv, cut: true, glow: false, ports };
}
