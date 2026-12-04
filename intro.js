// Startup animation: an ancient forest dragon flies across a moonlit sky above
// a misty forest, drawn entirely in colored ASCII characters. 6 seconds at most.
//
//   0.0 - 1.0  dark sky, stars, drifting dust and mist, fireflies over the trees
//   1.0 - 2.0  the dragon's outline emerges from the dark, wings already beating
//   2.0 - 3.5  scales, horns, wing membranes and face fill in, color rising
//   3.5 - 4.5  its eye ignites, embers drift from its nostrils, whiskers stream
//   4.5 - 5.5  full detail and color
//   5.5 - 6.0  FriendChat's name appears, holds, and everything fades into the app
//
// How it works: the screen is a grid of character cells. The forest, moon and
// stars are worked out once (a few rows per frame while the screen is still
// dark). The dragon moves, so it is drawn fresh every frame: its body follows a
// swimming spine, its wings flap, and each cell gets a brightness and a color.
// Brightness picks the character (" .:-=+*#%&@" and friends). Characters are
// stamped onto a <canvas> from small pre-colored glyph sheets, which is fast.
//
// Click or press any key to skip. window.skipIntro() ends it from anywhere.
// Turn it off in Settings > Appearance > Animations.

const INTRO_TITLE = 'F R I E N D C H A T';
const T = {
  outline: [1.0, 2.0],
  fill: [2.0, 3.5],
  eye: [3.5, 4.3],
  full: [4.5, 5.4],
  title: [5.2, 5.5],
  leave: 5.75,          // fades out over 0.25 s, gone by 6.0
};
const RAMP = " .`',:;~-=+*#%&@";
const GLYPHS = RAMP + "|/\\_^AvV<>()oO0x";
const GI = {}; for (let i = 0; i < GLYPHS.length; i++) GI[GLYPHS[i]] = i;
const SCRAMBLE = '!@#$%&*+=?/\\|<>~^:;';

// ---------- Math ----------
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return mix(mix(hash(xi, yi), hash(xi + 1, yi), u), mix(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;
const ellipse = (x, y, cx, cy, rx, ry) => { const dx = (x - cx) / rx, dy = (y - cy) / ry; return (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(rx, ry); };
const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
const TP = { t: 0 };
function taper(px, py, ax, ay, bx, by, r0, r1) {
  const bax = bx - ax, bay = by - ay, pax = px - ax, pay = py - ay;
  const t = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay || 1e-9));
  const qx = pax - bax * t, qy = pay - bay * t;
  TP.t = t;
  return Math.sqrt(qx * qx + qy * qy) - (r0 + (r1 - r0) * t);
}
function inPoly(x, y, P) {
  let inside = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- Colors (0..1) ----------
const C = {
  back: [0.08, 0.36, 0.24],      // emerald along the spine
  flank: [0.22, 0.6, 0.4],       // jade on the sides
  shine: [0.72, 0.96, 0.82],     // moonlit highlights
  belly: [0.86, 0.7, 0.36],      // gold belly plates
  horn0: [0.55, 0.38, 0.2],      // bronze at the base of horns and spines
  horn1: [0.96, 0.9, 0.72],      // ivory at the tips
  memNear: [0.22, 0.62, 0.54],    // near wing, lit through by the moon
  memFar: [0.1, 0.32, 0.32],
  bone: [0.78, 0.9, 0.62],
  eye: [1.0, 0.78, 0.2],
  eyeHot: [1.0, 0.96, 0.7],
  ember: [1.0, 0.45, 0.12],
  whisker: [0.85, 0.8, 0.45],
  edge: [0.42, 0.6, 0.66],       // the outline before color arrives
  moon: [1.0, 0.95, 0.78],
  star: [0.75, 0.85, 1.0],
  firefly: [0.8, 1.0, 0.35],
  mist: [0.55, 0.68, 0.75],
};

// ---------- Background: sky, moon, stars, three layers of forest ----------
function* buildBackground(G) {
  const { cols, rows, du, dv, umax } = G;
  const n = cols * rows;
  const B = {
    ch: new Uint8Array(n), r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n),
    tw: new Float32Array(n),      // twinkle phase for stars (0 = not a star)
    leaf: new Uint8Array(n),      // treetop cells that sway
    forest: new Uint8Array(n),    // 1, 2, 3 = far, middle, near treeline
    stars: [],
    ready: false,
  };
  yield B;
  const moon = { u: -umax * 0.52, v: -0.55, r: 0.26 };
  B.moon = moon;
  // Treelines: rolling broadleaf shapes with conifer spires poking up.
  const lines = [
    { base: 0.42, amp: 0.1, spire: 0.09, w: 0.11, col: [0.07, 0.15, 0.2], dens: 0.22, seed: 1 },
    { base: 0.58, amp: 0.1, spire: 0.13, w: 0.15, col: [0.06, 0.2, 0.17], dens: 0.38, seed: 2 },
    { base: 0.76, amp: 0.1, spire: 0.18, w: 0.2, col: [0.05, 0.24, 0.13], dens: 0.55, seed: 3 },
  ];
  const top = (L, u) => {
    const k = Math.floor(u / L.w), f = u / L.w - k;
    const tall = hash(k, L.seed * 7);
    const spire = tall > 0.45 ? L.spire * (0.5 + tall) * (1 - Math.abs(f * 2 - 1)) : 0;
    return L.base - fbm(u * 2.2 + L.seed * 5, L.seed) * L.amp - spire;
  };
  for (let y = 0; y < rows; y++) {
    yield;
    const v = (y + 0.5 - rows / 2) * dv;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const u = (x + 0.5 - cols / 2) * du;
      // Moon, with darker maria and craters
      const md = Math.hypot(u - moon.u, v - moon.v) / moon.r;
      if (md < 1) {
        const crater = fbm((u - moon.u) * 9, (v - moon.v) * 9);
        const limb = Math.sqrt(1 - md * md);
        const lum = clamp(0.45 + limb * 0.4 - (crater > 0.58 ? 0.22 : 0) + (crater < 0.35 ? 0.1 : 0));
        B.ch[i] = GI[RAMP[Math.min(RAMP.length - 1, 5 + ((lum * 11) | 0))]];
        B.r[i] = C.moon[0] * (0.55 + lum * 0.5); B.g[i] = C.moon[1] * (0.55 + lum * 0.5); B.b[i] = C.moon[2] * (0.5 + lum * 0.5);
        continue;
      }
      // Forest, nearest layer first
      let done = false;
      for (let L = 2; L >= 0; L--) {
        const Lc = lines[L];
        const tp = top(Lc, u);
        if (v < tp) continue;
        const depth = (v - tp) / dv;
        const tex = fbm(u * 14 + L * 3, v * 10);
        let lum = Lc.dens * (0.55 + tex * 0.7) * (depth < 1.2 ? 1.25 : 1);
        let c = depth < 1.2 ? (tex > 0.5 ? '^' : 'A') : RAMP[clamp(lum, 0, 0.99) * RAMP.length | 0];
        // Tree trunks show as darker vertical gaps in the nearest layer
        if (L === 2 && depth > 4 && hash(Math.floor(u / 0.05), 3) > 0.82) c = '|';
        const moonlit = depth < 1.2 ? 1.8 : 1;
        B.ch[i] = GI[c] || 0;
        B.r[i] = Lc.col[0] * moonlit * (0.7 + tex * 0.6); B.g[i] = Lc.col[1] * moonlit * (0.7 + tex * 0.6); B.b[i] = Lc.col[2] * moonlit * (0.7 + tex * 0.6);
        B.forest[i] = L + 1;
        B.leaf[i] = depth < 3 ? 1 : 0;
        done = true;
        break;
      }
      if (done) continue;
      // Stars, fewer near the moon and the horizon
      const sh = hash(x * 3 + 1, y * 5 + 2);
      if (sh > 0.985 - 0.01 * clamp(-v) && md > 1.6) {
        B.ch[i] = GI[sh > 0.997 ? '*' : sh > 0.993 ? '+' : '.'];
        B.r[i] = C.star[0]; B.g[i] = C.star[1]; B.b[i] = C.star[2];
        B.tw[i] = 1 + hash(x, y) * 6;
        B.stars.push(i);
      }
    }
  }
  B.ready = true;
}

// ---------- The dragon ----------
const RADII = [[0, 0.05], [0.06, 0.05], [0.17, 0.07], [0.29, 0.13], [0.4, 0.135], [0.52, 0.1], [0.66, 0.062], [0.82, 0.032], [1, 0.006]];
function radiusAt(s) {
  for (let k = 1; k < RADII.length; k++) {
    if (s <= RADII[k][0]) { const [s0, r0] = RADII[k - 1], [s1, r1] = RADII[k]; return mix(r0, r1, smooth(0, 1, (s - s0) / (s1 - s0))); }
  }
  return RADII[RADII.length - 1][1];
}

// Branching horns, in the head's own coordinates (forward, up).
function hornSegs() {
  const segs = [];
  const grow = (x, y, ang, len, r, depth, seed) => {
    let px = x, py = y, a = ang;
    for (let i = 0; i < 5; i++) {
      a += (hash(seed, i) - 0.5) * 0.45 - 0.06;
      const nx = px + Math.cos(a) * len / 5, ny = py + Math.sin(a) * len / 5;
      const r0 = r * (1 - i * 0.17), r1 = r * (1 - (i + 1) * 0.17);
      segs.push([px, py, nx, ny, r0, Math.max(r1, 0.003)]);
      if (depth > 0 && (i === 1 || i === 3)) grow(nx, ny, a + (i === 1 ? 0.75 : -0.65), len * 0.42, r1 * 0.7, depth - 1, seed * 5 + i);
      px = nx; py = ny;
    }
  };
  grow(-0.01, 0.055, 2.55, 0.36, 0.03, 2, 3);   // great horn, swept back like a dead branch
  grow(0.03, 0.05, 2.85, 0.24, 0.02, 1, 17);    // second horn
  return segs;
}
const HORNS = hornSegs();
const FRILLS = [[-0.01, -0.035, -0.15, -0.085, 0.018], [0.01, -0.06, -0.1, -0.14, 0.016], [-0.04, 0.0, -0.18, -0.01, 0.016]];

function headDist(a, b) {
  let d = ellipse(a, b, 0.03, 0.015, 0.11, 0.072);                     // skull
  const k = clamp((a - 0.04) / 0.24);
  const snout = Math.max(a - 0.28, 0.04 - a, b - mix(0.058, 0.026, k), mix(-0.028, -0.008, k) - b);
  d = smin(d, snout, 0.035);
  d = smin(d, ellipse(a, b, 0.27, 0.014, 0.034, 0.024), 0.02);         // nose
  d = smin(d, ellipse(a, b, 0.075, 0.052, 0.06, 0.024), 0.02);         // brow ridge
  return d;
}
function jawDist(a, b) {
  const k = clamp((a + 0.02) / 0.26);
  return Math.max(a - 0.24, -0.02 - a, b - mix(-0.04, -0.03, k), mix(-0.09, -0.048, k) - b);
}
const EYE = { a: 0.085, b: 0.03, ra: 0.026, rb: 0.011 };

function runIntro() {
  const box = document.getElementById('intro');
  if (!box) return;
  let look = {};
  try { look = JSON.parse(localStorage.getItem('fc-look') || '{}'); } catch {}
  const off = localStorage.getItem('fc-intro') === 'off' || look.calm ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (off) { box.remove(); return; }

  const canvas = document.getElementById('intro-canvas');
  const titleEl = document.getElementById('intro-line');
  const ctx = canvas.getContext('2d', { alpha: false });
  let G = null, B = null, bgBuilder = null;
  let atlasBase = null, sheet = null, sheetCtx = null, blob = null;
  const tints = new Map();   // color -> row on the shared sheet
  let F = null;   // per-frame buffers
  let bgCanvas = null;   // the moon and forest, drawn once

  // ----- Layout: about 175 columns wide, sized to the window -----
  const layout = (sync) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    const fs = clamp(W / 175 / 0.6, 6, 13);
    const font = `600 ${Math.round(fs * dpr)}px "Cascadia Code", Consolas, "Courier New", monospace`;
    ctx.font = font;
    const gw = Math.max(3, Math.round(ctx.measureText('M').width));
    const gh = Math.max(5, Math.round(fs * dpr));
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    const cols = Math.floor(canvas.width / gw), rows = Math.floor(canvas.height / gh);
    const dv = 2 / rows, du = dv * (gw / gh);
    G = { cols, rows, du, dv, gw, gh, font, umax: (cols / 2) * du, ox: (canvas.width - cols * gw) / 2, oy: (canvas.height - rows * gh) / 2 };
    // White glyph sheet; colored copies are made on demand.
    atlasBase = document.createElement('canvas');
    atlasBase.width = gw * GLYPHS.length; atlasBase.height = gh;
    const a = atlasBase.getContext('2d');
    a.font = font; a.textBaseline = 'middle'; a.textAlign = 'center'; a.fillStyle = '#fff';
    for (let i = 1; i < GLYPHS.length; i++) a.fillText(GLYPHS[i], i * gw + gw / 2, gh / 2 + 0.5);
    // One shared sheet for every colored copy of the glyphs (one row per color), so
    // the graphics card draws from a single image.
    tints.clear();
    sheet = document.createElement('canvas');
    sheet.width = atlasBase.width; sheet.height = gh * 512;
    sheetCtx = sheet.getContext('2d');
    // A soft round glow, stretched and tinted for mist, the moon's halo and the eye
    blob = document.createElement('canvas');
    blob.width = blob.height = 128;
    const bg2 = blob.getContext('2d');
    const rg = bg2.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.45, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    bg2.fillStyle = rg; bg2.fillRect(0, 0, 128, 128);
    const n = cols * rows;
    F = { z: new Uint8Array(n), ch: new Uint8Array(n), r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n),
      lum: new Float32Array(n), part: new Uint8Array(n), q: new Float32Array(n), reveal: new Float32Array(n) };
    for (let i = 0; i < n; i++) { const x = i % cols, y = (i / cols) | 0; F.reveal[i] = clamp(fbm(x * 0.06, y * 0.11) * 1.15 - 0.08 + hash(x, y) * 0.1); }
    bgCanvas = null;
    bgBuilder = buildBackground(G);
    B = bgBuilder.next().value;
    if (sync) { while (!bgBuilder.next().done); bgBuilder = null; }
  };
  const buildSome = () => {
    if (!bgBuilder) return;
    const until = performance.now() + 5;
    while (performance.now() < until) { if (bgBuilder.next().done) { bgBuilder = null; return; } }
  };

  // Row on the shared sheet for a color (rounded to 8 levels per channel), made the first time it's needed.
  const tint = (r, g, b) => {
    const qr = clamp(r, 0, 1) * 7 + 0.5 | 0, qg = clamp(g, 0, 1) * 7 + 0.5 | 0, qb = clamp(b, 0, 1) * 7 + 0.5 | 0;
    const key = (qr << 6) | (qg << 3) | qb;
    let row = tints.get(key);
    if (row === undefined) {
      row = tints.size;
      const tmp = document.createElement('canvas');
      tmp.width = atlasBase.width; tmp.height = atlasBase.height;
      const x = tmp.getContext('2d');
      x.drawImage(atlasBase, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = `rgb(${(qr / 7 * 255) | 0},${(qg / 7 * 255) | 0},${(qb / 7 * 255) | 0})`;
      x.fillRect(0, 0, tmp.width, tmp.height);
      sheetCtx.drawImage(tmp, 0, row * G.gh);
      tints.set(key, row);
    }
    return row * G.gh;
  };
  // Draw the soft glow image, tinted with additive light
  const glowAt = (x, y, rx, ry, rgba) => {
    ctx.globalAlpha = rgba[3];
    ctx.drawImage(tintBlob(rgba), x - rx, y - ry, rx * 2, ry * 2);
    ctx.globalAlpha = 1;
  };
  const blobTints = new Map();
  const tintBlob = (c) => {
    const key = c[0] + ',' + c[1] + ',' + c[2];
    let b = blobTints.get(key);
    if (!b) {
      b = document.createElement('canvas'); b.width = b.height = 128;
      const x = b.getContext('2d');
      x.drawImage(blob, 0, 0); x.globalCompositeOperation = 'source-in';
      x.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; x.fillRect(0, 0, 128, 128);
      blobTints.set(key, b);
    }
    return b;
  };

  // ----- Drawing the dragon into the frame buffers -----
  // part: 1 body, 2 head, 3 horn/spine, 4 near wing, 5 far wing, 6 eye, 7 whisker, 8 leg, 9 ember
  const put = (i, z, part, lum, c, k = 1) => {
    if (z < F.z[i]) return;
    F.z[i] = z; F.part[i] = part; F.lum[i] = lum;
    F.r[i] = c[0] * k; F.g[i] = c[1] * k; F.b[i] = c[2] * k;
  };
  const cell = (u, v) => [Math.floor(u / G.du + G.cols / 2), Math.floor(v / G.dv + G.rows / 2)];
  const box2 = (u0, v0, u1, v1) => {
    const [x0, y0] = cell(Math.min(u0, u1), Math.min(v0, v1)), [x1, y1] = cell(Math.max(u0, u1), Math.max(v0, v1));
    return [Math.max(0, x0), Math.max(0, y0), Math.min(G.cols - 1, x1), Math.min(G.rows - 1, y1)];
  };
  const U = (x) => (x + 0.5 - G.cols / 2) * G.du, V = (y) => (y + 0.5 - G.rows / 2) * G.dv;
  const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

  // A tapered limb (horns, spines, bones, legs, claws)
  const limb = (ax, ay, bx, by, r0, r1, z, part, colA, colB, lumBase) => {
    const m = Math.max(r0, r1);
    const [x0, y0, x1, y1] = box2(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = taper(U(x), V(y), ax, ay, bx, by, r0, r1);
      if (d < 0) {
        const t = TP.t, depth = clamp(-d / Math.max(m, 1e-3));
        put(y * G.cols + x, z, part, clamp(lumBase * (0.6 + depth * 0.6)), mixc(colA, colB, t));
      }
    }
  };

  function drawDragon(t) {
    const { cols } = G;
    const K = 1.32;
    // Flight path: glides from right to left, rising and falling with each wingbeat
    const beat = t * 2.7 + 4.27;   // wings reach the top of a stroke as the name appears
    const cx = mix(0.12, -0.2, t / 6), cy = 0.1 + 0.05 * Math.sin(beat - 0.6);
    // Spine, head to tail
    const N = 46, sx = new Float32Array(N + 1), sy = new Float32Array(N + 1), sr = new Float32Array(N + 1);
    for (let k = 0; k <= N; k++) {
      const s = k / N;
      // An S-shaped coil that swims through the air
      sx[k] = cx + K * (0.62 - 1.62 * s + 0.08 * Math.sin(s * 9));
      const wave = Math.sin(s * 7.2 - t * 2.2) * (0.03 + 0.2 * s);
      const neck = -0.26 * (1 - smooth(0, 0.34, s));
      const curl = s > 0.8 ? -0.42 * ((s - 0.8) / 0.2) ** 2 : 0;
      sy[k] = cy + K * (neck + wave + curl + 0.06 * smooth(0.25, 0.5, s));
      sr[k] = radiusAt(s) * K;
    }
    const at = (s) => { const f = s * N, k = Math.min(N - 1, f | 0), w = f - k; return [mix(sx[k], sx[k + 1], w), mix(sy[k], sy[k + 1], w), mix(sr[k], sr[k + 1], w), sx[k + 1] - sx[k], sy[k + 1] - sy[k]]; };
    const upAt = (s) => { const [, , , dx, dy] = at(s); const l = Math.hypot(dx, dy) || 1; let ux = dy / l, uy = -dx / l; if (uy > 0) { ux = -ux; uy = -uy; } return [ux, uy]; };

    // --- Wings ---
    const wing = (near) => {
      const ph = beat + (near ? 0 : 0.35);
      const lift = (1 - Math.cos(ph)) / 2;                      // 0 = top of the stroke, 1 = bottom
      const alpha = mix(-2.05, 0.6, lift);                       // span direction on screen
      const L = K * (near ? 1.12 : 0.95) * (0.55 + 0.45 * Math.abs(Math.sin(alpha)));
      const [px, py, pr] = at(0.28), [ux, uy] = upAt(0.28);
      const S = [px + ux * pr * 0.55 + (near ? 0 : 0.03), py + uy * pr * 0.55 + (near ? 0 : -0.02)];
      const [hx, hy, hr] = at(0.54), [hux, huy] = upAt(0.54);
      const H = [hx + hux * hr * 0.4, hy + huy * hr * 0.4];
      const dir = (a, l) => [Math.cos(a) * l, Math.sin(a) * l];
      const e = dir(alpha + 0.6, 0.3 * L), E = [S[0] + e[0], S[1] + e[1]];
      const w = dir(alpha - 0.2, 0.34 * L), Wr = [E[0] + w[0], E[1] + w[1]];
      const back = Math.atan2(H[1] - Wr[1], H[0] - Wr[0]);
      let da = back - (alpha - 0.15); while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const tips = [];
      for (let k = 0; k < 4; k++) {
        const a = alpha - 0.15 + da * (k / 3.6);
        const d = dir(a, L * [0.62, 0.56, 0.47, 0.36][k]);
        tips.push([Wr[0] + d[0], Wr[1] + d[1]]);
      }
      const poly = [S[0], S[1], E[0], E[1], Wr[0], Wr[1]];
      for (let k = 0; k < 4; k++) {
        poly.push(tips[k][0], tips[k][1]);
        const nxt = k < 3 ? tips[k + 1] : H;
        const mx = (tips[k][0] + nxt[0]) / 2, my = (tips[k][1] + nxt[1]) / 2;
        poly.push(mix(mx, Wr[0], 0.2), mix(my, Wr[1], 0.2));     // scalloped edge
      }
      poly.push(H[0], H[1]);
      const z = near ? 5 : 1, part = near ? 4 : 5;
      const mem = near ? C.memNear : C.memFar;
      const facing = 0.35 + 0.45 * (1 - lift);                   // lit more at the top of the stroke
      let u0 = 9, v0 = 9, u1 = -9, v1 = -9;
      for (let k = 0; k < poly.length; k += 2) { u0 = Math.min(u0, poly[k]); u1 = Math.max(u1, poly[k]); v0 = Math.min(v0, poly[k + 1]); v1 = Math.max(v1, poly[k + 1]); }
      const [x0, y0, x1, y1] = box2(u0, v0, u1, v1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = U(x), v = V(y);
        if (!inPoly(u, v, poly)) continue;
        // Veins radiate from the wrist; folds ripple across the membrane.
        let vein = 9;
        for (const tp of tips) vein = Math.min(vein, taper(u, v, Wr[0], Wr[1], tp[0], tp[1], 0, 0));
        const fold = fbm(u * 6 + t * 0.3, v * 6);
        // Brighter toward the leading edge, where the moon shines through thinnest
        const lead = clamp(1 - taper(u, v, S[0], S[1], Wr[0], Wr[1], 0, 0) / (0.5 * L));
        let lum = facing * (0.2 + fold * 0.32) + lead * 0.14;          // thin and translucent
        if (vein < G.du * 1.3) lum += 0.42;                               // veins catch the light
        put(y * cols + x, z, part, clamp(lum * (near ? 1 : 0.65)), mem, 0.7 + lum * 0.8);
      }
      // Bones over the membrane, a thumb claw at the wrist
      const bc = near ? C.bone : mixc(C.bone, C.memFar, 0.5);
      limb(S[0], S[1], E[0], E[1], 0.03 * K, 0.022 * K, z, part, bc, bc, near ? 0.85 : 0.45);
      limb(E[0], E[1], Wr[0], Wr[1], 0.022 * K, 0.015 * K, z, part, bc, bc, near ? 0.85 : 0.45);
      for (const tp of tips) limb(Wr[0], Wr[1], tp[0], tp[1], 0.012 * K, 0.003, z, part, bc, C.horn1, near ? 0.75 : 0.4);
      limb(Wr[0], Wr[1], Wr[0] + 0.03, Wr[1] - 0.04, 0.008, 0.001, z, part, C.horn1, C.horn1, near ? 0.9 : 0.5);
    };
    wing(false);

    // --- Body: a tube along the spine, scaled on top, plated underneath ---
    F.q.fill(2);
    for (let k = 0; k < N; k++) {
      const ax = sx[k], ay = sy[k], bx = sx[k + 1], by = sy[k + 1], ra = sr[k], rb = sr[k + 1];
      const m = Math.max(ra, rb);
      const [x0, y0, x1, y1] = box2(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = U(x), v = V(y);
        const d = taper(u, v, ax, ay, bx, by, ra, rb) ;
        const r = mix(ra, rb, TP.t);
        const q = (d + r) / r;                                    // 0 at the spine, 1 at the skin
        const i = y * cols + x;
        if (q >= 1 || q >= F.q[i] || F.z[i] > 3) continue;
        F.q[i] = q;
        const cross = (bx - ax) * (v - ay) - (by - ay) * (u - ax);
        const a = (cross > 0 ? -1 : 1) * q;                       // -1 = top of the back, 1 = belly
        const s = (k + TP.t) / N;
        const nz = Math.sqrt(Math.max(0, 1 - a * a));
        let lum = clamp(0.8 * nz - 0.55 * a + 0.1);
        const rim = a < -0.82 ? 0.35 : 0;
        const along = s * 1.8 * K, acr = a * r;
        let col, mod;
        if (a > 0.42) {
          const band = (along / (0.034 * K)) % 1;
          mod = band < 0.2 ? 0.45 : 1;
          col = C.belly; lum = clamp(lum * 0.9 + 0.15);
        } else {
          const sc = 0.05 * K, row = Math.floor(acr / (sc * 0.75));
          const cu = along / sc + (row & 1) * 0.5;
          const fu = cu - Math.floor(cu) - 0.5, fv = acr / (sc * 0.75) - row - 0.5;
          const dd = Math.hypot(fu, fv * 0.9);
          mod = dd < 0.36 ? 1 : dd < 0.5 ? 0.42 : 0.82;
          col = mixc(C.back, C.flank, clamp((a + 1) / 1.4));
          if (lum > 0.72) col = mixc(col, C.shine, (lum - 0.72) * 2);
        }
        put(i, 3, 1, clamp(lum * mod + rim), col, 0.45 + lum * 0.75 + rim);
      }
    }
    // Spines along the back, like a ridge of broken branches
    for (let s = 0.07; s < 0.93; s += 0.032) {
      const [px, py, pr] = at(s), [ux, uy] = upAt(s), [, , , dx, dy] = at(s);
      const l = Math.hypot(dx, dy) || 1, bxv = dx / l, byv = dy / l;
      const h = (0.06 - s * 0.04) * K * (0.8 + 0.4 * hash(s * 100 | 0, 1));
      const bx = px + ux * pr * 0.85, by = py + uy * pr * 0.85;
      limb(bx, by, bx + ux * h + bxv * h * 0.7, by + uy * h + byv * h * 0.7, 0.012 * K, 0.001, 3, 3, C.horn0, C.horn1, 0.8);
    }
    // Legs tucked under for flight, with ivory claws
    const leg = (s, kx, ky, fx, fy, z) => {
      const [px, py, pr] = at(s), [ux, uy] = upAt(s);
      const hx = px - ux * pr * 0.6, hy = py - uy * pr * 0.6;
      const kxw = hx + kx * K, kyw = hy + ky * K, fxw = kxw + fx * K, fyw = kyw + fy * K;
      const c = z > 3 ? C.flank : C.back;
      limb(hx, hy, kxw, kyw, 0.035 * K, 0.022 * K, z, 8, c, c, z > 3 ? 0.6 : 0.35);
      limb(kxw, kyw, fxw, fyw, 0.02 * K, 0.014 * K, z, 8, c, c, z > 3 ? 0.55 : 0.3);
      for (let c2 = 0; c2 < 3; c2++) limb(fxw, fyw, fxw + (0.03 + c2 * 0.008) * K, fyw + (0.015 + c2 * 0.012) * K, 0.006, 0.001, z, 8, C.horn1, C.horn1, 0.9);
    };
    leg(0.34, 0.02, 0.1, 0.06, 0.04, 2);
    leg(0.31, 0.05, 0.11, 0.07, 0.03, 4);
    leg(0.56, -0.05, 0.09, -0.09, 0.02, 2);
    leg(0.53, -0.03, 0.1, -0.1, 0.03, 4);
    wing(true);   // the near wing, in front of the body

    // --- Head ---
    const [h0x, h0y] = at(0), [h1x, h1y] = at(0.05);
    let fx = h0x - h1x, fy = h0y - h1y; const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
    fy += 0.18; const fl2 = Math.hypot(fx, fy); fx /= fl2; fy /= fl2;     // head tilts slightly down
    let upx = fy, upy = -fx; if (upy > 0) { upx = -upx; upy = -upy; }
    const HS = 1.45 * K;
    const ox = h0x + fx * 0.02, oy = h0y + fy * 0.02;
    const toW = (a, b) => [ox + (fx * a + upx * b) * HS, oy + (fy * a + upy * b) * HS];
    const toL = (u, v) => { const dx = u - ox, dy = v - oy; return [(dx * fx + dy * fy) / HS, (dx * upx + dy * upy) / HS]; };
    const [hx0, hy0, hx1, hy1] = box2(ox - 0.25 * HS, oy - 0.2 * HS, ox + 0.33 * HS, oy + 0.2 * HS);
    const Lt = [0.35, -0.75, 0.56];
    const eyeOpen = smooth(T.eye[0], T.eye[1], t);
    for (let y = hy0; y <= hy1; y++) for (let x = hx0; x <= hx1; x++) {
      const [a, b] = toL(U(x), V(y));
      const i = y * cols + x;
      const dh = headDist(a, b), dj = jawDist(a, b);
      if (dh < 0) {
        const e = 0.006;
        const hgt = (p, q) => Math.sqrt(clamp(-headDist(p, q) / 0.06));
        const gx = (hgt(a + e, b) - hgt(a - e, b)) / (2 * e), gy = (hgt(a, b + e) - hgt(a, b - e)) / (2 * e);
        let nx = -gx * 0.03, ny = gy * 0.03, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
        let lum = clamp(0.25 + 0.75 * (nx * Lt[0] + ny * -Lt[1] + nz * Lt[2]));
        // Scales, finer toward the nose
        const sc = a > 0.12 ? 0.022 : 0.03;
        const row = Math.floor(b / (sc * 0.8));
        const cu = a / sc + (row & 1) * 0.5;
        const dd = Math.hypot(cu - Math.floor(cu) - 0.5, (b / (sc * 0.8) - row - 0.5) * 0.9);
        let mod = dd < 0.36 ? 1 : dd < 0.5 ? 0.45 : 0.85;
        if (ellipse(a, b, 0.255, 0.03, 0.013, 0.008) < 0) { lum = 0.05; mod = 1; }                 // nostril
        const er = Math.hypot((a - EYE.a) / (EYE.ra * 1.6), (b - EYE.b) / (EYE.rb * 2.6));
        if (er < 1) lum *= 0.3 + 0.7 * er * er;                                                     // eye socket
        let col = mixc(C.back, C.flank, clamp(0.5 - b * 6));
        if (lum > 0.7) col = mixc(col, C.shine, (lum - 0.7) * 2);
        put(i, 6, 2, clamp(lum * mod), col, 0.45 + lum * 0.8);
        // The eye itself
        const ex = (a - EYE.a) / EYE.ra, ey = (b - EYE.b) / (EYE.rb * Math.max(eyeOpen, 0.08));
        if (ex * ex + ey * ey < 1) {
          if (eyeOpen < 0.1) put(i, 7, 2, 0.5, C.back, 0.9);                                        // closed lid
          else if (Math.abs(ex) < 0.18) put(i, 7, 6, 0.15, [0.35, 0.05, 0.02]);                     // slit pupil
          else put(i, 7, 6, 1 - Math.abs(ex) * 0.4, mixc(C.eyeHot, C.eye, Math.abs(ex)), 0.6 + eyeOpen * 0.5);
        }
      } else if (dj < 0) {
        const lum = clamp(0.45 + (b + 0.07) * 4);
        put(i, 6, 2, lum * 0.8, C.belly, 0.5 + lum * 0.5);                                          // lower jaw
      } else if (a > 0.04 && a < 0.235 && b < -0.026 && b > -0.05) {
        // Teeth between the jaws
        const k = (a - 0.04) / 0.022, f = k - Math.floor(k);
        if (Math.abs(f - 0.5) < 0.22 - (b + 0.026) * 6) put(i, 6, 2, 0.95, C.horn1);
      }
    }
    // Horns and cheek frills
    for (const [ax, ay, bx, by, r0, r1] of HORNS) {
      const A = toW(ax, ay), Bp = toW(bx, by);
      limb(A[0], A[1], Bp[0], Bp[1], r0 * HS, r1 * HS, 5, 3, C.horn0, C.horn1, 0.85);
    }
    for (const [ax, ay, bx, by, r] of FRILLS) {
      const A = toW(ax, ay), Bp = toW(bx, by);
      limb(A[0], A[1], Bp[0], Bp[1], r * HS, 0.002, 5, 3, C.flank, C.horn1, 0.75);
    }

    // --- Whiskers streaming back in the wind ---
    const wP = smooth(T.outline[0] + 0.3, T.fill[0] + 0.5, t);
    for (const [a0, b0, ph] of [[0.25, 0.0, 0], [0.2, -0.06, 1.9]]) {
      const [wx, wy] = toW(a0, b0);
      let px = -1, py = -1;
      for (let s = 0; s < wP; s += 0.006) {
        const lag = s * 0.75 * K;
        const sway = Math.sin(s * 8 - t * 6 + ph) * 0.05 * s;
        const u = wx - fx * lag * 0.2 - lag * 0.95 + upx * sway, v = wy + upy * sway + s * s * 0.18 + 0.03 * s;
        const [cx2, cy2] = cell(u, v);
        if (cx2 === px && cy2 === py) continue;
        if (cx2 < 0 || cy2 < 0 || cx2 >= cols || cy2 >= G.rows) break;
        put(cy2 * cols + cx2, 6, 7, 0.75 - s * 0.4, C.whisker, 1 - s * 0.45);
        px = cx2; py = cy2;
      }
    }

    // --- Embers from the nostrils once the eye ignites ---
    if (t > T.eye[0] + 0.1) {
      const [nx, ny] = toW(0.29, 0.02);
      for (let k = 0; k < 46; k++) {
        const age = ((t - T.eye[0] - 0.1) * 0.9 + hash(k, 7)) % 1;
        if (t - T.eye[0] - 0.1 < hash(k, 7) * 0.8) continue;
        const sp = 0.25 + hash(k, 8) * 0.3;
        const u = nx + fx * age * sp + (hash(k, 9) - 0.5) * 0.08 * age - age * 0.12;
        const v = ny + fy * age * sp - age * age * 0.25 + (hash(k, 10) - 0.5) * 0.06 * age;
        const [ex2, ey2] = cell(u, v);
        if (ex2 < 0 || ey2 < 0 || ex2 >= cols || ey2 >= G.rows) continue;
        put(ey2 * cols + ex2, 8, 9, 1 - age, mixc(C.eyeHot, C.ember, age), 1.15 - age * 0.6);
      }
    }
    return { eye: toW(EYE.a, EYE.b), nose: toW(0.29, 0.02), eyeOpen };
  }

  // ----- One frame -----
  const draw = (t) => {
    const { cols, rows, gw, gh, ox, oy } = G;
    const n = cols * rows;
    F.z.fill(0);
    const built = B.ready;
    const glow = built && t >= T.outline[0] - 0.05 ? drawDragon(t) : null;

    const outlineP = smooth(T.outline[0], T.outline[1], t);
    const fillP = smooth(T.fill[0], T.fill[1] + 0.2, t);
    const sat = smooth(T.fill[0] + 0.3, T.full[0], t);
    const fullP = smooth(T.full[0], T.full[1], t);
    const skyP = smooth(0, 1.2, t);
    const forestP = smooth(0.4, 2.6, t);

    // Sky
    const grd = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grd.addColorStop(0, `rgb(${4 + 6 * skyP | 0},${7 + 10 * skyP | 0},${12 + 20 * skyP | 0})`);
    grd.addColorStop(0.65, `rgb(${5 + 8 * skyP | 0},${10 + 16 * skyP | 0},${14 + 18 * skyP | 0})`);
    grd.addColorStop(1, `rgb(${3 + 4 * skyP | 0},${8 + 8 * skyP | 0},${8 + 8 * skyP | 0})`);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Moon halo, under the characters
    if (B.moon) {
      const [mx, my] = [(B.moon.u / G.du + cols / 2) * gw + ox, (B.moon.v / G.dv + rows / 2) * gh + oy];
      const mr = (B.moon.r / G.dv) * gh;
      glowAt(mx, my, mr * 3.4, mr * 3.4, [190, 215, 200, 0.2 * skyP]);
    }

    const stamp = (i, gch, r, g, b, c2 = ctx) => {
      if (!gch) return;
      const x = i % cols, y = (i / cols) | 0;
      c2.drawImage(sheet, gch * gw, tint(r, g, b), gw, gh, ox + x * gw, oy + y * gh, gw, gh);
    };

    // Moon and forest: drawn into their own image once, then shown in one step each frame
    if (built && !bgCanvas) {
      bgCanvas = document.createElement('canvas');
      bgCanvas.width = canvas.width; bgCanvas.height = canvas.height;
      const bc = bgCanvas.getContext('2d');
      for (let i = 0; i < n; i++) if (B.ch[i] && !B.tw[i]) stamp(i, B.ch[i], B.r[i], B.g[i], B.b[i], bc);
    }
    if (bgCanvas) {
      ctx.globalAlpha = forestP;
      ctx.drawImage(bgCanvas, 0, 0);
      ctx.globalAlpha = 1;
      // Soft mist drifting through the trees
      const mistA = smooth(0, 1.4, t) * 0.5;
      for (let k = 0; k < 7; k++) {
        const mx = ((hash(k, 31) + t * 0.025 * (1 + k % 3)) % 1.2 - 0.1) * canvas.width;
        const my = canvas.height * (0.6 + hash(k, 32) * 0.35);
        const mr = canvas.width * (0.18 + hash(k, 33) * 0.14);
        glowAt(mx, my, mr, mr * 0.28, [140, 170, 185, 0.2 * mistA]);
      }
    }

    // Dragon cells hide what's behind them, so even unlit parts read as a dark shape
    ctx.fillStyle = 'rgb(6,10,14)';
    for (let y = 0; y < rows; y++) {
      let runStart = -1;
      for (let x = 0; x <= cols; x++) {
        const i = y * cols + x;
        const on = x < cols && F.z[i] && F.part[i] !== 7 && F.part[i] !== 9 && F.reveal[i] < outlineP * 1.4;
        if (on && runStart < 0) runStart = x;
        else if (!on && runStart >= 0) { ctx.fillRect(ox + runStart * gw, oy + y * gh, (x - runStart) * gw, gh); runStart = -1; }
      }
    }

    const solid = (j) => F.z[j] > 0 && F.part[j] !== 7 && F.part[j] !== 9;
    for (let i = 0; i < n; i++) {
      if (!F.z[i]) continue;
      const R = F.reveal[i];
      const part = F.part[i];
      const x = i % cols, y = (i / cols) | 0;
      if (part === 9 || part === 6) { stamp(i, GI[F.lum[i] > 0.7 ? '@' : F.lum[i] > 0.45 ? '*' : F.lum[i] > 0.2 ? '+' : '.'], F.r[i], F.g[i], F.b[i]); continue; }
      if (part === 7) {
        if (R < outlineP * 1.3) {
          const l = x > 0 && F.part[i - 1] === 7, rr = x < cols - 1 && F.part[i + 1] === 7;
          const c = mixc(C.edge, [F.r[i], F.g[i], F.b[i]], sat);
          stamp(i, GI[l && rr ? '~' : '-'], c[0], c[1], c[2]);
        }
        continue;
      }
      const edge = x > 0 && y > 0 && x < cols - 1 && y < rows - 1 &&
        (!solid(i - 1) || !solid(i + 1) || !solid(i - cols) || !solid(i + cols) || F.z[i - 1] < F.z[i] - 1 || F.z[i - cols] < F.z[i] - 1);
      if (R < fillP * 1.15) {
        // Shading fills in, getting denser and more colorful
        const dens = clamp(F.lum[i] * (0.75 + 0.25 * fullP) * smooth(R, R + 0.3, fillP * 1.15));
        let ch = RAMP[Math.min(RAMP.length - 1, (dens * RAMP.length) | 0)];
        if (edge && dens < 0.35) ch = edgeChar(i);
        const k = 0.8 + 0.25 * fullP;
        const c = mixc(mixc(C.edge, [0.8, 0.85, 0.85], dens), [F.r[i] * k, F.g[i] * k, F.b[i] * k], sat);
        if (ch !== ' ') stamp(i, GI[ch], c[0], c[1], c[2]);
      } else if (edge && R < outlineP * 1.15) {
        stamp(i, GI[edgeChar(i)], C.edge[0], C.edge[1], C.edge[2]);
      }
    }

    // Stars twinkle wherever the dragon isn't
    if (built) {
      for (const i of B.stars) {
        if (F.z[i] || F.reveal[i] > skyP * 1.3) continue;
        const tw = (0.55 + 0.45 * Math.sin(t * B.tw[i] + i)) * skyP;
        stamp(i, B.ch[i], B.r[i] * tw, B.g[i] * tw, B.b[i] * tw);
      }
    }
    // Fireflies over the trees
    for (let k = 0; k < 40; k++) {
      const fx2 = ((hash(k, 21) + Math.sin(t * 0.6 + k) * 0.02 + t * 0.01) % 1) * cols | 0;
      const fy2 = (rows * (0.5 + hash(k, 22) * 0.45) + Math.sin(t * 1.3 + k * 2) * 2) | 0;
      const i = fy2 * cols + fx2;
      if (i < 0 || i >= n || F.z[i]) continue;
      const blink = 0.5 + 0.5 * Math.sin(t * (2 + hash(k, 23) * 3) + k);
      if (blink > 0.35 && t > hash(k, 24) * 1.2) stamp(i, GI[blink > 0.85 ? '*' : '.'], C.firefly[0] * blink, C.firefly[1] * blink, C.firefly[2] * blink);
    }

    // Glow: eye and embers light up the air around them
    if (glow && glow.eyeOpen > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      const ex = (glow.eye[0] / G.du + cols / 2) * gw + ox, ey = (glow.eye[1] / G.dv + rows / 2) * gh + oy;
      glowAt(ex, ey, gh * 5, gh * 5, [255, 175, 50, 0.6 * glow.eyeOpen]);
      const nx = (glow.nose[0] / G.du + cols / 2) * gw + ox, ny = (glow.nose[1] / G.dv + rows / 2) * gh + oy;
      glowAt(nx, ny, gh * 7, gh * 7, [255, 100, 25, 0.3 * glow.eyeOpen]);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Name, decoding letter by letter
    const tp = clamp((t - T.title[0]) / (T.title[1] - T.title[0]));
    let title = '';
    for (let c = 0; c < INTRO_TITLE.length; c++) {
      const ch = INTRO_TITLE[c], at = c / INTRO_TITLE.length;
      if (at < tp * 1.2 - 0.2 || ch === ' ') title += ch;
      else if (at < tp * 1.2) title += SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
      else title += ' ';
    }
    titleEl.textContent = title;
  };

  // Outline character from which neighbors are part of the dragon
  const edgeChar = (i) => {
    const { cols } = G;
    const s = (j) => (F.z[j] > 0 && F.part[j] !== 7 && F.part[j] !== 9 ? 1 : 0);
    const gx = s(i + 1) - s(i - 1), gy = s(i + cols) - s(i - cols);
    if (!gx && !gy) return '.';
    if (Math.abs(gx) > Math.abs(gy)) return '|';
    if (Math.abs(gy) > Math.abs(gx)) return gy > 0 ? '_' : '-';
    return gx * gy > 0 ? '\\' : '/';
  };

  // ----- Running it -----
  let start = 0, frame = 0, last = -1, finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', finish, true);
    window.removeEventListener('resize', onResize);
    box.classList.add('leaving');
    setTimeout(() => { box.remove(); tints.clear(); blobTints.clear(); sheet = bgCanvas = atlasBase = null; F = B = G = null; }, 260);   // nothing of it stays in memory
  };
  window.skipIntro = finish;

  const tick = (now) => {
    if (!start) start = now;
    let t = (now - start) / 1000;
    if (t >= T.leave) { finish(); return; }
    buildSome();
    // On a very slow computer, hold in the dark until the scenery is ready.
    if (!B.ready && t > T.outline[0] - 0.05) { start = now - (T.outline[0] - 0.05) * 1000; t = T.outline[0] - 0.05; }
    if (now - last >= 33) { draw(t); last = now; }      // about 30 frames a second
    frame = requestAnimationFrame(tick);
  };
  let resizeTimer = 0;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => layout(true), 120); };

  box.addEventListener('click', finish);
  window.addEventListener('keydown', finish, true);
  window.addEventListener('resize', onResize);
  box.classList.add('playing');
  layout(false);
  frame = requestAnimationFrame(tick);
}

runIntro();
