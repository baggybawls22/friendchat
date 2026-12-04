// Startup animation: an ancient forest dragon emerges from the dark, opens its
// eyes, and FriendChat's name appears beneath it. 6 seconds at most.
// Everything is drawn from code (no image files): the dragon and forest are
// built once as a grid of brightness values sized to the window, then each
// frame picks characters from that grid. Three stacked <pre> layers give the
// forest, the dragon and the glowing eyes their own colors.
// Click or press any key to skip. Turn it off in Settings > Appearance > Animations.
// window.skipIntro() ends it early from anywhere in the app.

const INTRO_TITLE = 'F R I E N D C H A T';
const RAMP = " .`',:;~-=+*#%&@";          // dark to bright
const LEAF = "'`,.*%&";                    // foliage and drifting leaves
const SCRAMBLE = '!@#$%&*+=?/\\|<>~^:;';

// Timeline in seconds. The whole thing is gone by 6.0.
const T = {
  outline: [1.0, 2.0],   // dragon's outline emerges
  fill: [2.0, 3.5],      // scales, horns and face shade in
  eyes: [3.5, 4.3],      // eyes open
  full: [4.5, 5.4],      // last details and full contrast
  title: [5.2, 5.5],     // name appears, then holds
  leave: 5.75,           // fades out over 0.25 s
};

// ---------- Small math helpers ----------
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
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return mix(mix(a, b, u), mix(c, d, u), v);
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;
const ellipse = (x, y, cx, cy, rx, ry) => {
  const dx = (x - cx) / rx, dy = (y - cy) / ry;
  return (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(rx, ry);
};
const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
// Distance to a capsule whose radius tapers from r0 to r1. Also leaves where along
// it the point is (0..1) and which side (-1..1) in TP, so nothing is allocated.
const TP = { t: 0, side: 0 };
function taper(px, py, ax, ay, bx, by, r0, r1) {
  const bax = bx - ax, bay = by - ay, pax = px - ax, pay = py - ay;
  const t = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay));
  const qx = pax - bax * t, qy = pay - bay * t;
  const r = r0 + (r1 - r0) * t;
  const len = Math.sqrt(qx * qx + qy * qy);
  TP.t = t;
  TP.side = clamp((len / (r > 1e-4 ? r : 1e-4)) * ((bax * pay - bay * pax) > 0 ? 1 : -1), -1, 1);
  return len - r;
}

// ---------- The dragon, in its own coordinates ----------
// v runs from -1 (top) to 1 (bottom). u is horizontal, 0 is the middle,
// stretched so shapes keep their proportions in any window.

// Horns: twisted, branching like old trees. Built once as a list of tapered segments.
function hornSegments() {
  const segs = [];
  const branch = (x, y, ang, len, r, depth, seed) => {
    const steps = 5;
    let px = x, py = y, a = ang;
    for (let i = 0; i < steps; i++) {
      const k = i / steps;
      a += (hash(seed, i) - 0.5) * 0.5 + 0.08;           // gnarled bends, curling back
      const nx = px + Math.cos(a) * (len / steps), ny = py + Math.sin(a) * (len / steps);
      const r0 = r * (1 - k * 0.8), r1 = r * (1 - (k + 1 / steps) * 0.8);
      segs.push([px, py, nx, ny, r0, r1]);
      if (depth > 0 && (i === 1 || i === 3)) {
        const side = i === 1 ? -1 : 1;
        branch(nx, ny, a + side * (0.7 + hash(seed, i + 9) * 0.4), len * 0.45, r1 * 0.75, depth - 1, seed * 7 + i);
      }
      px = nx; py = ny;
    }
  };
  branch(0.2, -0.34, -1.25, 0.62, 0.07, 2, 11);   // great horn, sweeping up and out
  branch(0.33, -0.24, -0.45, 0.36, 0.042, 1, 23);  // lower horn, swept back
  return segs;
}

// Wings: membranes spread behind the head like a canopy, bones like branches.
const WING = { sh: [0.52, 0.32], el: [1.0, -0.2], tip: [1.62, -0.88], f: [[1.82, -0.32], [1.7, 0.18], [1.38, 0.5]] };
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function headDist(u, v) {
  const q = Math.abs(u);
  let d = ellipse(q, v, 0, -0.17, 0.37, 0.3);                       // skull
  d = smin(d, ellipse(q, v, 0.2, -0.16, 0.2, 0.13), 0.06);          // brow ridges
  d = smin(d, ellipse(q, v, 0.3, 0.07, 0.19, 0.2), 0.08);           // cheeks
  const w = 0.25 - 0.12 * clamp((v + 0.1) / 0.72);                  // snout narrows toward the nose
  const snout = Math.max(q - w, Math.abs(v - 0.26) - 0.36);
  d = smin(d, snout, 0.1);
  d = smin(d, ellipse(q, v, 0, 0.58, 0.15, 0.08), 0.06);            // nose
  return d;
}
// Spikes along the jaw and frills, sweeping outward like broken branches.
const SPIKES = [[0.42, 0.0, 0.66, 0.12, 0.05], [0.4, 0.15, 0.6, 0.36, 0.045], [0.35, 0.29, 0.49, 0.52, 0.04],
  [0.44, -0.13, 0.7, -0.1, 0.045], [0.38, -0.3, 0.58, -0.46, 0.04]];
const FANGS = [[0.13, 0.56, 0.115, 0.8, 0.028], [0.065, 0.62, 0.062, 0.74, 0.018]];
const EYE = { x: 0.19, y: -0.07, a: 0.1, b: 0.046, tilt: -0.3 };
// The head (with horns, eyes and fangs) is drawn at this size and height on screen.
const HS = 1.25, HOY = -0.08;

// Brightness of the head's surface: a lit dome with brow, ridge and cheek bumps.
function headHeight(u, v) {
  const q = Math.abs(u);
  let h = Math.sqrt(clamp(-headDist(u, v) / 0.3));
  h += 0.35 * Math.exp(-(((q - 0.2) / 0.12) ** 2) - (((v + 0.17) / 0.06) ** 2));   // heavy brow
  if (v > -0.1) h += 0.2 * Math.exp(-((q / 0.06) ** 2));                             // ridge down the snout
  h += 0.18 * Math.exp(-(((q - 0.3) / 0.1) ** 2) - (((v - 0.08) / 0.1) ** 2));      // cheekbones
  return h;
}

function eyeLocal(u, v) {
  u /= HS; v = (v - HOY) / HS;
  const sx = u < 0 ? -1 : 1;
  const dx = (Math.abs(u) - EYE.x), dy = v - EYE.y;
  const c = Math.cos(EYE.tilt), s = Math.sin(EYE.tilt);
  return [dx * c - dy * s, dx * s + dy * c, sx];
}

// Builds the whole scene for a grid, once per window size. It's a generator so
// it can be done a few rows at a time while the screen is still dark, and never
// holds up the app.
function* buildScene(cols, rows, asp) {
  const n = cols * rows;
  const S = {
    cols, rows, asp,
    kind: new Uint8Array(n),       // 0 empty, 1 forest, 2 dragon, 3 outline, 4 eye area
    dens: new Float32Array(n),     // brightness 0..1
    edge: new Uint8Array(n),       // fixed outline character (code), 0 if none
    order: new Float32Array(n),    // when this cell appears, 0..1
    sway: new Uint8Array(n),       // 1 for leaves that move
    ready: false,
  };
  yield S;
  const horns = hornSegments();
  const hornBox = [Math.max(...horns.map((h) => Math.max(h[0], h[2]))) + 0.1, Math.max(...horns.map((h) => Math.max(h[1], h[3]))) + 0.1];
  const L = [-0.45, -0.58, 0.68];
  const du = (asp * 2) / rows, dv = 2 / rows;
  const umax = (cols / 2) * du;
  const edgeW = dv * 1.1;

  // Trees, spread across whatever width the window has.
  const trees = [];
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0, x = 0.92; x < umax + 0.3; i++) {
      trees.push({ x: side * x, w: 0.05 + hash(i, side + 5) * 0.1, lean: (hash(i, side + 9) - 0.5) * 0.12 });
      x += 0.22 + hash(i, side + 2) * 0.3;
    }
  }

  for (let y = 0; y < rows; y++) {
    yield;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const u = (x + 0.5 - cols / 2) * du, v = (y + 0.5 - rows / 2) * dv;
      const q = Math.abs(u);
      // Appears from the head outward, broken up with noise like mist clearing.
      S.order[i] = clamp(Math.hypot(u * 0.8, v + 0.1) / 1.9 * 0.75 + fbm(u * 3, v * 3) * 0.35);

      // --- Head --- (in the head's own coordinates)
      const hu = u / HS, hv = (v - HOY) / HS, hq = Math.abs(hu);
      const dh = headDist(hu, hv);
      let dSpike = 9, dFang = 9;
      for (const [ax, ay, bx, by, r] of SPIKES) dSpike = Math.min(dSpike, taper(hq, hv, ax, ay, bx, by, r, 0.004));
      for (const [ax, ay, bx, by, r] of FANGS) dFang = Math.min(dFang, taper(hq, hv, ax, ay, bx, by, r, 0.003));
      if (dh < 0 || dFang < 0) {
        if (dFang < 0 && dh > -0.01) { S.kind[i] = 2; S.dens[i] = 0.95; continue; }
        // Lit surface
        const e = 0.01;
        const hx = (headHeight(hu + e, hv) - headHeight(hu - e, hv)) / (2 * e);
        const hy = (headHeight(hu, hv + e) - headHeight(hu, hv - e)) / (2 * e);
        let nx = -hx * 0.16, ny = -hy * 0.16, nz = 1;
        const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
        let shade = 0.32 + 0.68 * clamp(nx * L[0] + ny * L[1] + nz * L[2]);
        // Scales: overlapping rows, smaller on the snout, larger on the skull and cheeks
        const s = hv > 0.05 && hq < 0.26 ? 0.07 : 0.095;
        const sv = (hv + headHeight(hu, hv) * 0.04) / (s * 0.8);
        const row = Math.floor(sv);
        const su = hu / s + (row & 1) * 0.5;
        const cu = (Math.floor(su) + 0.5 - (row & 1) * 0.5) * s, cvv = (row + 0.25) * s * 0.8;
        const r = Math.hypot((hu - cu) / s, (hv - cvv) / (s * 0.8)) * 1.6;
        const scale = r < 0.78 ? 1 - r * 0.35 : r < 1.0 ? 0.32 : 0.75;
        let d = Math.pow(shade * scale, 1.35) * 1.15 + 0.03;   // stronger contrast between lit scales and gaps
        // Deep eye sockets, nostrils, a crease under the brow
        const [ex, ey] = eyeLocal(u, v);
        const er = Math.hypot(ex / (EYE.a * 1.35), ey / (EYE.b * 2.2));
        if (er < 1) d *= 0.25 + 0.75 * er * er;
        if (ellipse(hq, hv, 0.075, 0.5, 0.038, 0.024) < 0) d = 0.02;                // nostrils
        if (hv > -0.24 && hv < -0.18 && hq > 0.1 && hq < 0.32) d *= 0.6;
        S.kind[i] = 2; S.dens[i] = clamp(d);
        if (dh > -edgeW / HS) S.kind[i] = 3;                       // rim of the head
        if (Math.hypot(ex / EYE.a, ey / (EYE.b * 1.4)) < 1.25) S.kind[i] = 4;  // eye area, drawn live
        continue;
      }
      if (dSpike < 0) {
        const t = clamp(-dSpike / 0.04);
        S.kind[i] = dSpike > -edgeW ? 3 : 2; S.dens[i] = 0.35 + 0.45 * t * (u < 0 ? 1 : 0.75);
        continue;
      }

      // --- Horns ---
      let best = 9, along = 0, across = 0;
      if (hq < hornBox[0] && hv < hornBox[1]) {
        for (const [ax, ay, bx, by, r0, r1] of horns) {
          const d = taper(hq, hv, ax, ay, bx, by, r0, r1);
          if (d < best) { best = d; along = TP.t + ax * 3; across = TP.side; }
        }
      }
      if (best < 0) {
        const twist = 0.5 + 0.5 * Math.sin(along * 9 + across * 2.6 + hv * 26);
        const lit = clamp(0.55 - across * 0.35 * (u < 0 ? -1 : 1));
        S.kind[i] = best > -edgeW * 0.8 ? 3 : 2;
        S.dens[i] = clamp(0.18 + lit * 0.5 + twist * 0.3);
        continue;
      }

      // --- Neck and chest, sinking into shadow ---
      const dn = smin(ellipse(q, v, 0, 0.98, 0.6, 0.42), ellipse(q, v, 0, 0.62, 0.36, 0.3), 0.12);
      if (dn < 0) {
        const s = 0.13;
        const row = Math.floor(v / (s * 0.55));
        const su = u / s + (row & 1) * 0.5;
        const fx = su - Math.floor(su) - 0.5, fy = v / (s * 0.55) - row - 0.5;
        const plate = 1 - clamp(Math.hypot(fx * 1.2, fy * 1.5) * 1.4);
        S.kind[i] = dn > -edgeW ? 3 : 2;
        const lit = 1.15 - clamp((v - 0.5) / 0.55);              // light falls off down the chest
        S.dens[i] = clamp((0.1 + plate * 0.5) * lit * (0.75 + 0.25 * clamp(0.5 - u)));
        continue;
      }

      // --- Wings: bones like branches, thin membranes between ---
      const W = WING;
      let bone = 9;
      bone = Math.min(bone, taper(q, v, W.sh[0], W.sh[1], W.el[0], W.el[1], 0.03, 0.024));
      bone = Math.min(bone, taper(q, v, W.el[0], W.el[1], W.tip[0], W.tip[1], 0.024, 0.005));
      for (const f of W.f) bone = Math.min(bone, taper(q, v, W.el[0], W.el[1], f[0], f[1], 0.018, 0.004));
      if (bone < 0) { S.kind[i] = 2; S.dens[i] = 0.5 + 0.15 * clamp(-bone / 0.02); continue; }
      const poly = [W.sh, W.el, W.tip, W.f[0], W.f[1], W.f[2], [0.6, 0.55]];
      let mem = inPoly(q, v, poly);
      // Scalloped trailing edge between the finger tips
      for (let k = 0; k < 3 && mem; k++) {
        const a = k === 0 ? W.tip : W.f[k - 1], b = W.f[k];
        const mx = (a[0] + b[0]) / 2 + 0.07, my = (a[1] + b[1]) / 2 + 0.05;
        if (Math.hypot(q - mx, v - my) < Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.42) mem = false;
      }
      if (mem) {
        // Mostly dark, so the wing reads as a shape cut out of the forest, with faint veins and folds.
        const vein = Math.abs(Math.sin(Math.atan2(v - W.el[1], q - W.el[0]) * 13));
        const fold = fbm(u * 7, v * 7);
        S.kind[i] = 2;
        S.dens[i] = vein < 0.07 ? 0.22 : fold > 0.68 ? 0.1 : 0;
        continue;
      }

      // --- Forest ---
      for (const tr of trees) {
        const cx = tr.x + tr.lean * (v + 1);
        const w = tr.w * (1 + 0.6 * clamp((v - 0.6) * 2));           // roots flare at the base
        const dx = Math.abs(u - cx) - w;
        if (dx < 0) {
          const bark = fbm(u * 30, v * 4);
          S.kind[i] = 1;
          S.dens[i] = clamp(0.12 + bark * 0.3 + (u < cx ? 0.08 : 0) - (dx > -du * 1.2 ? 0.05 : 0));
          if (dx > -du * 1.1) S.edge[i] = 124; // '|'
          break;
        }
      }
      if (S.kind[i]) continue;
      // Canopy overhead and ferns underfoot
      const canopy = fbm(u * 5 + 3, v * 7) - smooth(-0.95, -0.45, v) * 0.7;
      const ferns = fbm(u * 9, v * 5 + 7) - smooth(0.98, 0.72, v) * 0.8;
      if (canopy > 0.55 || ferns > 0.6) {
        S.kind[i] = 1; S.dens[i] = 0.12 + Math.max(canopy, ferns) * 0.2; S.sway[i] = 1;
      }
    }
  }

  // Outline characters, chosen by which way each edge runs.
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      if (S.kind[i] !== 3) continue;
      const solid = (j) => (S.kind[j] >= 2 ? 1 : 0);
      const gx = solid(i + 1) - solid(i - 1);
      const gy = solid(i + cols) - solid(i - cols);
      let c;
      if (!gx && !gy) c = 0;
      else if (Math.abs(gx) > Math.abs(gy) * 2) c = 124;             // |
      else if (Math.abs(gy) > Math.abs(gx) * 2) c = gy > 0 ? 95 : 45; // _ or -
      else c = gx * gy > 0 ? 92 : 47;                                  // \ or /
      S.edge[i] = c;
    }
  }
  S.ready = true;
}

// Whiskers: long barbels from the snout, swaying. Drawn live each frame.
const WHISKERS = [[0.16, 0.45, 0, 1.0], [0.13, 0.56, 1.7, 0.85]];

function runIntro() {
  const box = document.getElementById('intro');
  if (!box) return;
  let look = {};
  try { look = JSON.parse(localStorage.getItem('fc-look') || '{}'); } catch {}
  const off = localStorage.getItem('fc-intro') === 'off' || look.calm ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (off) { box.remove(); return; }

  const forestEl = document.getElementById('intro-forest');
  const dragonEl = document.getElementById('intro-art');
  const eyesEl = document.getElementById('intro-eyes');
  const titleEl = document.getElementById('intro-line');
  let S = null, builder = null, cw = 6, chH = 10;

  // Pick a font size that gives roughly 190 columns, so the detail holds on any window.
  const layout = (now) => {
    const W = window.innerWidth, H = window.innerHeight;
    const fs = clamp(W / 190 / 0.6, 5, 11);
    box.style.setProperty('--intro-fs', fs + 'px');
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(50);
    probe.style.cssText = `font: ${fs}px "Cascadia Code", Consolas, "Courier New", monospace; position:absolute; visibility:hidden; white-space:pre`;
    document.body.appendChild(probe);
    cw = probe.getBoundingClientRect().width / 50 || fs * 0.6;
    probe.remove();
    chH = fs;
    const cols = Math.max(60, Math.floor(W / cw) - 2);
    const rows = Math.max(30, Math.floor((H * 0.84) / chH));
    builder = buildScene(cols, rows, cw / chH);
    S = builder.next().value;
    if (now) { while (!builder.next().done); builder = null; }   // resized mid-animation: build it all at once
  };
  // Builds a few rows per frame, about 6 ms at most, so nothing stutters.
  const buildSome = () => {
    if (!builder || S.ready) return;
    const until = performance.now() + 6;
    while (performance.now() < until) { if (builder.next().done) { builder = null; return; } }
  };

  // Drifting dust and leaves
  const motes = [];
  for (let k = 0; k < 90; k++) {
    motes.push({ x: hash(k, 1), y: hash(k, 2), vx: (hash(k, 3) - 0.5) * 0.03, vy: 0.012 + hash(k, 4) * 0.03, c: LEAF[(hash(k, 5) * LEAF.length) | 0], born: hash(k, 6) * 0.9 });
  }

  const draw = (t) => {
    const { cols, rows, kind, dens, edge, order, sway } = S;
    const built = S.ready;
    const n = cols * rows;
    const fo = new Array(n).fill(' '), dr = new Array(n).fill(' '), ey = new Array(n).fill(' ');
    const du = (S.asp * 2) / rows, dv = 2 / rows;
    const outlineP = smooth(T.outline[0], T.outline[1], t);
    const fillP = smooth(T.fill[0], T.fill[1], t);
    const fullP = smooth(T.full[0], T.full[1], t);
    const forestP = smooth(1.3, 3.2, t);
    const alive = smooth(T.eyes[0] - 0.3, T.eyes[1], t);
    const gain = 0.82 + 0.18 * fullP;

    for (let i = 0; i < n && built; i++) {
      const k = kind[i];
      if (!k) continue;
      const o = order[i];
      if (k === 1) {
        if (o > forestP * 1.15) continue;
        let d = dens[i] * forestP;
        if (sway[i]) {
          // Leaves stir once the dragon wakes
          const y = (i / cols) | 0, x = i - y * cols;
          d += (noise(x * 0.3 + t * 1.6 * alive, y * 0.5) - 0.5) * 0.12 * alive;
          fo[i] = d > 0.1 ? LEAF[clamp(((d - 0.1) / 0.3) * LEAF.length, 0, LEAF.length - 1) | 0] : ' ';
        } else {
          fo[i] = edge[i] && d > 0.12 ? String.fromCharCode(edge[i]) : RAMP[clamp(d, 0, 0.999) * RAMP.length | 0];
        }
        continue;
      }
      // Dragon: outline first, then the shading fills in, then full contrast
      if (k === 3 && edge[i] && o < outlineP * 1.1) {
        dr[i] = fillP > 0.6 && o < (fillP - 0.6) * 2.5 ? RAMP[clamp(dens[i] * gain + 0.1, 0, 0.999) * RAMP.length | 0] : String.fromCharCode(edge[i]);
        continue;
      }
      if (o < fillP * 1.12) {
        const ramp = smooth(o, o + 0.25, fillP * 1.12);
        dr[i] = RAMP[clamp(dens[i] * ramp * gain, 0, 0.999) * RAMP.length | 0];
      } else if (k === 3 && o < outlineP * 1.1) {
        dr[i] = '.';
      }
    }

    // Mist rolling along the ground and through the trees
    const mistA = smooth(0.0, 1.2, t);
    for (let y = Math.floor(rows * 0.62); y < rows; y++) {
      const vb = (y - rows * 0.62) / (rows * 0.38);
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (dr[i] !== ' ') continue;
        const m = fbm(x * 0.045 + t * 0.12, y * 0.16 - t * 0.03) * vb * mistA;
        if (m > 0.42) fo[i] = m > 0.56 ? '~' : m > 0.49 ? '-' : '.';
      }
    }

    // Eyes: closed lids, then they open and glow
    const open = smooth(T.eyes[0], T.eyes[1], t);
    for (let i = 0; i < n && built; i++) {
      if (kind[i] !== 4 || order[i] > fillP * 1.12 + 0.05) continue;
      const y = (i / cols) | 0, x = i - y * cols;
      const u = (x + 0.5 - cols / 2) * du, v = (y + 0.5 - rows / 2) * dv;
      const [ex, ey2] = eyeLocal(u, v);
      const b = EYE.b * Math.max(open, 0.04);  // eye size in the head's coordinates
      const r = Math.hypot(ex / EYE.a, ey2 / b);
      if (r < 1) {
        dr[i] = ' ';
        const iris = Math.abs(ex) / EYE.a;
        if (iris < 0.12) ey[i] = open > 0.5 ? ' ' : '-';           // the slit pupil
        else if (iris < 0.3) ey[i] = '@';
        else if (iris < 0.55) ey[i] = r < 0.6 ? '%' : '#';
        else ey[i] = r < 0.7 ? '*' : '+';
        if (ex < -0.03 && ey2 < -b * 0.2 && open > 0.7) ey[i] = "'";  // glint
      } else if (Math.abs(ey2) < (dv / HS) * 0.7 && Math.abs(ex) < EYE.a && open < 0.15 && fillP > 0.5) {
        dr[i] = '=';                                                   // closed lid
      } else if (open > 0.3 && r < 1.5 && hash(x, y) < 0.35 * open) {
        ey[i] = '.';                                                   // faint glow around the eye
      }
    }

    // Whiskers
    const wP = built ? smooth(T.outline[0] + 0.3, T.fill[0] + 0.6, t) : 0;
    for (const [x0, y0, ph, len] of WHISKERS) {
      for (const sx of [-1, 1]) {
        let px = -1, py = -1;
        for (let s = 0; s < wP; s += 0.004) {
          const sw = Math.sin(s * 5 + ph + t * 2.2) * 0.07 * s * (0.3 + alive);
          const u = HS * sx * (x0 + 0.5 * s * len + 0.06 * Math.sin(s * 4 + ph));
          const v = HOY + HS * (y0 + (0.25 * s + 0.45 * s * s) * len + sw);
          const cx = Math.floor(u / du + cols / 2), cy = Math.floor(v / dv + rows / 2);
          if (cx === px && cy === py) continue;
          if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) break;
          // Character follows the curve's real slope (in cells), not the step between cells
          const ds = 0.02;
          const u2 = HS * sx * (x0 + 0.5 * (s + ds) * len + 0.06 * Math.sin((s + ds) * 4 + ph));
          const v2 = HOY + HS * (y0 + (0.25 * (s + ds) + 0.45 * (s + ds) * (s + ds)) * len + Math.sin((s + ds) * 5 + ph + t * 2.2) * 0.07 * (s + ds) * (0.3 + alive));
          const gx = (u2 - u) / du, gy = (v2 - v) / dv;
          const sl = Math.abs(gy) / (Math.abs(gx) + 1e-6);
          const c = sl > 2.4 ? '|' : sl < 0.45 ? '~' : gx * gy > 0 ? '\\' : '/';
          dr[cy * cols + cx] = s > 0.85 ? '.' : c;
          px = cx; py = cy;
        }
      }
    }

    // Drifting dust and leaves
    const dustA = smooth(0.05, 0.9, t);
    for (const m of motes) {
      if (t / 1.2 < m.born * dustA) continue;
      const x = Math.floor(((m.x + m.vx * t + 1) % 1) * cols);
      const y = Math.floor(((m.y + m.vy * t) % 1) * rows);
      const i = y * cols + x;
      if (dr[i] === ' ' && ey[i] === ' ') fo[i] = m.c;
    }

    const join = (arr) => {
      let out = '';
      for (let y = 0; y < rows; y++) out += arr.slice(y * cols, (y + 1) * cols).join('') + '\n';
      return out;
    };
    forestEl.textContent = join(fo);
    dragonEl.textContent = join(dr);
    eyesEl.textContent = join(ey);

    // Name, decoding letter by letter
    const tp = clamp((t - T.title[0]) / (T.title[1] - T.title[0]));
    let title = '';
    for (let c = 0; c < INTRO_TITLE.length; c++) {
      const ch = INTRO_TITLE[c];
      const at = c / INTRO_TITLE.length;
      if (at < tp * 1.2 - 0.2 || ch === ' ') title += ch;          // settled
      else if (at < tp * 1.2) title += SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
      else title += ' ';
    }
    titleEl.textContent = title;
  };

  let start = 0, frame = 0, last = -1, finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', finish, true);
    window.removeEventListener('resize', onResize);
    box.classList.add('leaving');
    setTimeout(() => { box.remove(); S = null; }, 260); // nothing of it stays in memory
  };
  window.skipIntro = finish;

  const tick = (now) => {
    if (!start) start = now;
    const t = (now - start) / 1000;
    if (t >= T.leave) { finish(); return; }
    buildSome();
    // On a very slow computer, hold the clock in the dark until the dragon is built.
    if (!S.ready && t > T.outline[0] - 0.05) start = now - (T.outline[0] - 0.05) * 1000;
    if (now - last >= 33) { draw(t); last = now; }   // about 30 frames a second is plenty for text
    frame = requestAnimationFrame(tick);
  };
  let resizeTimer = 0;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => layout(true), 120); };

  box.addEventListener('click', finish);
  window.addEventListener('keydown', finish, true);
  window.addEventListener('resize', onResize);
  box.classList.add('playing');
  layout();
  frame = requestAnimationFrame(tick);
}

runIntro();
