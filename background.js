// Moving backgrounds behind the whole app, like a live wallpaper.
// The scenes are drawn in code (no video files), at half resolution and up to
// 30 frames a second, and they stop completely when you can't see them.
// You can also use your own picture, GIF or video; it stays on this computer.

const BG_FPS = 30;
const BG_SCALE = 0.5; // draw at half size; the screen smooths it when stretching

var bgScene = null;       // the scene running now
var bgCanvas = null;
var bgCtx = null;
var bgFrame = 0;
var bgLast = 0;
var bgTime = 0;           // scene clock in seconds (only moves while playing)
var bgVideo = null;
var bgPaused = false;

// ---------- Colors from the current theme ----------
function bgColors() {
  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue('--accent').trim() || '#8f7dff';
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return { hue: 250, accent: '#8f7dff' };
  c.fillStyle = accent;
  const hex = c.fillStyle; // always #rrggbb
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  if (max !== min) {
    const d = max - min;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { hue: Math.round(h), accent: hex };
}

const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360}, ${s}%, ${l}%, ${a})`;

// A soft glowing dot, drawn once and reused, so glows are cheap.
function glowSprite(color, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(0.25, color.replace(/[\d.]+\)$/, '0.45)'));
  grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

const rand = (a, b) => a + Math.random() * (b - a);

// ---------- The scenes ----------
// Each one has setup(w, h, colors) and draw(ctx, w, h, t, dt).
const SCENES = {
  aurora: {
    name: 'Aurora',
    setup(w, h, col) {
      this.blobs = [0, 1, 2, 3, 4].map((i) => ({
        hue: col.hue + [-50, 0, 40, 90, -110][i],
        fx: rand(0.05, 0.12), fy: rand(0.04, 0.1), px: rand(0, 6), py: rand(0, 6),
        r: rand(0.35, 0.6),
      }));
      this.base = hsl(col.hue + 200, 45, 6);
    },
    draw(ctx, w, h, t) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = this.base;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const m = Math.max(w, h);
      this.blobs.forEach((b) => {
        const x = w * (0.5 + 0.42 * Math.sin(t * b.fx + b.px));
        const y = h * (0.45 + 0.4 * Math.sin(t * b.fy + b.py));
        const r = m * b.r;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, hsl(b.hue + t * 3, 85, 55, 0.45));
        g.addColorStop(1, hsl(b.hue + t * 3, 85, 45, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      ctx.globalCompositeOperation = 'source-over';
    },
  },

  warp: {
    name: 'Starfield',
    setup(w, h, col) {
      this.stars = Array.from({ length: 650 }, () => this.star(true));
      this.col = col;
      this.nebula = null;
    },
    star(anyDepth) {
      return { x: rand(-1, 1), y: rand(-1, 1), z: anyDepth ? rand(0.05, 1) : 1, tint: Math.random() < 0.15 };
    },
    draw(ctx, w, h, t, dt) {
      if (!this.nebula || this.nebula.width !== w) {
        this.nebula = document.createElement('canvas');
        this.nebula.width = w;
        this.nebula.height = h;
        const n = this.nebula.getContext('2d');
        n.fillStyle = '#04040a';
        n.fillRect(0, 0, w, h);
        const g = n.createRadialGradient(w * 0.7, h * 0.3, 0, w * 0.7, h * 0.3, w * 0.6);
        g.addColorStop(0, hsl(this.col.hue, 70, 30, 0.35));
        g.addColorStop(1, hsl(this.col.hue, 70, 20, 0));
        n.fillStyle = g;
        n.fillRect(0, 0, w, h);
      }
      ctx.drawImage(this.nebula, 0, 0);
      const cx = w / 2, cy = h / 2, f = Math.max(w, h) * 0.5;
      ctx.lineCap = 'round';
      this.stars.forEach((s, i) => {
        const pz = s.z;
        s.z -= dt * 0.09;
        if (s.z <= 0.03) { this.stars[i] = this.star(false); return; }
        const x = cx + (s.x / s.z) * f, y = cy + (s.y / s.z) * f;
        if (x < -10 || x > w + 10 || y < -10 || y > h + 10) { this.stars[i] = this.star(false); return; }
        // A short streak from where it was a moment ago gives the warp feel.
        const tz = Math.min(1, pz + 0.03);
        const px = cx + (s.x / tz) * f, py = cy + (s.y / tz) * f;
        const bright = Math.min(1, 0.25 + (1 - s.z) * 1.2);
        ctx.strokeStyle = s.tint ? hsl(this.col.hue, 90, 78, bright) : `rgba(235, 240, 255, ${bright})`;
        ctx.lineWidth = Math.max(0.8, (1 - s.z) * 3.2);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.stroke();
      });
    },
  },

  sunset: {
    name: 'Retro sunset',
    setup(w, h, col) {
      this.col = col;
      this.sky = null;
    },
    draw(ctx, w, h, t) {
      const hor = h * 0.58;
      if (!this.sky || this.sky.width !== w) {
        // Sky, sun and mountains don't move, so they're drawn once.
        this.sky = document.createElement('canvas');
        this.sky.width = w;
        this.sky.height = h;
        const s = this.sky.getContext('2d');
        const g = s.createLinearGradient(0, 0, 0, hor);
        g.addColorStop(0, '#0b0820');
        g.addColorStop(0.6, hsl(this.col.hue + 40, 60, 18));
        g.addColorStop(1, hsl(this.col.hue + 70, 80, 40));
        s.fillStyle = g;
        s.fillRect(0, 0, w, hor);
        const r = Math.min(w, h) * 0.22, sx = w / 2, sy = hor - r * 0.15;
        const sg = s.createLinearGradient(0, sy - r, 0, sy + r);
        sg.addColorStop(0, '#ffd36e');
        sg.addColorStop(1, hsl(this.col.hue + 20, 90, 60));
        s.fillStyle = sg;
        s.beginPath();
        s.arc(sx, sy, r, 0, Math.PI * 2);
        s.fill();
        s.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 7; i++) {
          const y = sy + r * (0.05 + i * 0.14);
          s.fillRect(sx - r, y, r * 2, 1 + i * 1.2);
        }
        s.globalCompositeOperation = 'source-over';
        s.fillStyle = '#0a0718';
        s.beginPath();
        s.moveTo(0, hor);
        for (let x = 0; x <= w; x += w / 14) s.lineTo(x, hor - (Math.sin(x * 0.013) * 0.5 + Math.sin(x * 0.031) * 0.5 + 1) * h * 0.06);
        s.lineTo(w, hor);
        s.fill();
        s.fillStyle = '#07051a';
        s.fillRect(0, hor, w, h - hor);
      }
      ctx.drawImage(this.sky, 0, 0);
      // The grid floor rolls toward you.
      ctx.strokeStyle = hsl(this.col.hue, 95, 65, 0.85);
      ctx.lineWidth = 1;
      ctx.beginPath();
      const rows = 14, speed = (t * 0.35) % 1;
      for (let i = 0; i < rows; i++) {
        const p = (i + speed) / rows;
        const y = hor + (h - hor) * p * p;
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (let i = -12; i <= 12; i++) {
        ctx.moveTo(w / 2 + i * (w / 70), hor);
        ctx.lineTo(w / 2 + i * (w / 9), h);
      }
      ctx.stroke();
      const glow = ctx.createLinearGradient(0, hor - 6, 0, hor + 18);
      glow.addColorStop(0, hsl(this.col.hue + 40, 100, 70, 0));
      glow.addColorStop(0.4, hsl(this.col.hue + 40, 100, 70, 0.5));
      glow.addColorStop(1, hsl(this.col.hue + 40, 100, 70, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, hor - 6, w, 24);
    },
  },

  fireflies: {
    name: 'Fireflies',
    setup(w, h, col) {
      this.col = col;
      this.sprite = glowSprite('rgba(255, 226, 140, 1)', 48);
      this.sprite2 = glowSprite(hsl(col.hue, 90, 75, 1), 48);
      this.flies = Array.from({ length: 70 }, () => ({
        x: rand(0, 1), y: rand(0.25, 1), a: rand(0, 6.3), sp: rand(0.01, 0.03),
        ph: rand(0, 6.3), blink: rand(0.6, 1.6), s: rand(0.5, 1.2), alt: Math.random() < 0.25,
      }));
      this.bg = null;
    },
    draw(ctx, w, h, t, dt) {
      if (!this.bg || this.bg.width !== w) {
        this.bg = document.createElement('canvas');
        this.bg.width = w;
        this.bg.height = h;
        const b = this.bg.getContext('2d');
        const g = b.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#050a12');
        g.addColorStop(1, hsl(this.col.hue + 150, 40, 9));
        b.fillStyle = g;
        b.fillRect(0, 0, w, h);
        // Tree line along the bottom
        b.fillStyle = '#03060a';
        b.beginPath();
        b.moveTo(0, h);
        for (let x = 0; x <= w; x += 6) b.lineTo(x, h * 0.86 - Math.abs(Math.sin(x * 0.05) * Math.sin(x * 0.011)) * h * 0.12);
        b.lineTo(w, h);
        b.fill();
      }
      ctx.drawImage(this.bg, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      this.flies.forEach((f) => {
        f.a += (Math.sin(t * 0.3 + f.ph) * 0.8) * dt;
        f.x += Math.cos(f.a) * f.sp * dt;
        f.y += Math.sin(f.a) * f.sp * dt * 0.6;
        if (f.x < -0.05) f.x = 1.05; if (f.x > 1.05) f.x = -0.05;
        if (f.y < 0.15) f.a = Math.abs(f.a); if (f.y > 1) f.a = -Math.abs(f.a);
        const glow = Math.max(0, Math.sin(t * f.blink + f.ph)) ** 2;
        if (glow < 0.02) return;
        const s = 26 * f.s;
        ctx.globalAlpha = glow;
        ctx.drawImage(f.alt ? this.sprite2 : this.sprite, f.x * w - s / 2, f.y * h - s / 2, s, s);
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  },

  waves: {
    name: 'Waves',
    setup(w, h, col) { this.col = col; },
    draw(ctx, w, h, t) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hsl(this.col.hue + 190, 50, 7));
      g.addColorStop(1, hsl(this.col.hue + 210, 60, 14));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const base = h * (0.42 + i * 0.1);
        const amp = h * (0.035 + i * 0.008);
        ctx.fillStyle = hsl(this.col.hue + i * 12, 75, 38 + i * 6, 0.25 + i * 0.06);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 8) {
          const y = base
            + Math.sin(x * 0.006 + t * (0.5 + i * 0.12) + i) * amp
            + Math.sin(x * 0.017 - t * (0.3 + i * 0.05)) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.fill();
      }
    },
  },

  rain: {
    name: 'Rainy night',
    setup(w, h, col) {
      this.col = col;
      this.lights = Array.from({ length: 26 }, () => ({
        x: rand(0, 1), y: rand(0.35, 1), r: rand(14, 48), hue: Math.random() < 0.5 ? col.hue : rand(20, 50),
        ph: rand(0, 6.3), sp: rand(0.15, 0.4),
      }));
      this.sprites = {};
      this.drops = Array.from({ length: 260 }, () => ({ x: rand(0, 1), y: rand(0, 1), v: rand(0.7, 1.3), l: rand(0.02, 0.05) }));
    },
    draw(ctx, w, h, t, dt) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#060812');
      g.addColorStop(1, '#0d1220');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Blurry city lights behind the glass
      ctx.globalCompositeOperation = 'lighter';
      this.lights.forEach((l) => {
        const key = Math.round(l.hue);
        const spr = this.sprites[key] || (this.sprites[key] = glowSprite(hsl(l.hue, 85, 60, 1), 64));
        ctx.globalAlpha = 0.25 + 0.2 * Math.sin(t * l.sp + l.ph);
        const s = l.r * 2;
        ctx.drawImage(spr, l.x * w - s / 2, l.y * h - s / 2, s, s);
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // Rain
      ctx.strokeStyle = 'rgba(180, 200, 235, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      this.drops.forEach((d) => {
        d.y += d.v * dt * 1.1;
        d.x += d.v * dt * 0.12;
        if (d.y > 1.05) { d.y = -0.05; d.x = rand(-0.1, 1); }
        const x = d.x * w, y = d.y * h;
        ctx.moveTo(x, y);
        ctx.lineTo(x - d.l * w * 0.12, y - d.l * h);
      });
      ctx.stroke();
    },
  },

  constellation: {
    name: 'Constellation',
    setup(w, h, col) {
      this.col = col;
      this.pts = Array.from({ length: 70 }, () => ({ x: rand(0, 1), y: rand(0, 1), vx: rand(-0.012, 0.012), vy: rand(-0.012, 0.012) }));
    },
    draw(ctx, w, h, t, dt) {
      const g = ctx.createRadialGradient(w * 0.3, h * 0.2, 0, w * 0.5, h * 0.5, Math.max(w, h));
      g.addColorStop(0, hsl(this.col.hue, 40, 13));
      g.addColorStop(1, hsl(this.col.hue + 30, 40, 4));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const P = this.pts;
      P.forEach((p) => {
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.x < 0 || p.x > 1) p.vx *= -1;
        if (p.y < 0 || p.y > 1) p.vy *= -1;
      });
      const max = Math.min(w, h) * 0.22;
      ctx.lineWidth = 1;
      for (let i = 0; i < P.length; i++) {
        const ax = P[i].x * w, ay = P[i].y * h;
        for (let j = i + 1; j < P.length; j++) {
          const dx = ax - P[j].x * w, dy = ay - P[j].y * h;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < max) {
            ctx.strokeStyle = hsl(this.col.hue, 80, 70, (1 - d / max) * 0.45);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(P[j].x * w, P[j].y * h);
            ctx.stroke();
          }
        }
      }
      ctx.fillStyle = hsl(this.col.hue, 90, 85, 0.9);
      P.forEach((p) => ctx.fillRect(p.x * w - 1, p.y * h - 1, 2.2, 2.2));
    },
  },
};

// ---------- Settings ----------
function bgPrefs() {
  let custom = null;
  try { custom = JSON.parse(savedSetting('fc-bg-custom', 'null')); } catch {}
  return {
    pick: savedSetting('fc-bg', 'none'),              // 'none', a scene id, or 'custom'
    dim: Number(savedSetting('fc-bg-dim', '40')),     // how much the app darkens it, 0-90
    speed: Number(savedSetting('fc-bg-speed', '100')), // 25-200%
    pauseAway: savedSetting('fc-bg-pause', 'on') === 'on',
    custom,                                           // { url, kind: 'image' | 'video' }
  };
}

// ---------- Running it ----------
function bgStart() {
  bgStop();
  const p = bgPrefs();
  const root = document.documentElement;
  const layer = $('bg-layer');
  layer.innerHTML = '';
  $('bg-dim').style.opacity = String(p.dim / 100);

  if (p.pick === 'none' || (p.pick === 'custom' && !p.custom) || (p.pick !== 'custom' && !SCENES[p.pick])) {
    delete root.dataset.bg;
    return;
  }
  root.dataset.bg = 'on';

  if (p.pick === 'custom') {
    if (p.custom.kind === 'video') {
      const v = document.createElement('video');
      v.src = p.custom.url;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.playbackRate = Math.max(0.25, p.speed / 100);
      v.addEventListener('error', () => bgBroken());
      layer.appendChild(v);
      bgVideo = v;
    } else {
      const img = document.createElement('img');
      img.src = p.custom.url;
      img.alt = '';
      img.addEventListener('error', () => bgBroken());
      layer.appendChild(img);
    }
    bgUpdatePaused();
    return;
  }

  bgCanvas = document.createElement('canvas');
  layer.appendChild(bgCanvas);
  bgCtx = bgCanvas.getContext('2d', { alpha: false });
  bgScene = Object.create(SCENES[p.pick]);
  bgResize();
  bgScene.setup(bgCanvas.width, bgCanvas.height, bgColors());
  // Settle the scene a little so it doesn't start from nothing.
  for (let i = 0; i < 20; i++) { bgTime += 1 / BG_FPS; bgScene.draw(bgCtx, bgCanvas.width, bgCanvas.height, bgTime, 1 / BG_FPS); }
  bgUpdatePaused();
}

// The picture or video file is gone (for example it was deleted).
function bgBroken() {
  saveSetting('fc-bg', 'none');
  bgStart();
  if (typeof renderBackgrounds === 'function' && !$('settings').classList.contains('hidden')) renderBackgrounds();
}

function bgStop() {
  cancelAnimationFrame(bgFrame);
  bgFrame = 0;
  if (bgVideo) { bgVideo.pause(); bgVideo.removeAttribute('src'); bgVideo.load(); bgVideo = null; }
  bgScene = null;
  bgCanvas = null;
  bgCtx = null;
}

function bgResize() {
  if (!bgCanvas) return;
  const w = Math.max(320, Math.round(window.innerWidth * BG_SCALE));
  const h = Math.max(200, Math.round(window.innerHeight * BG_SCALE));
  if (bgCanvas.width === w && bgCanvas.height === h) return;
  bgCanvas.width = w;
  bgCanvas.height = h;
  if (bgScene) { bgScene.setup(w, h, bgColors()); bgScene.draw(bgCtx, w, h, bgTime, 0); }
}

// Stops drawing when you can't see it: window minimized or hidden, another app
// in front (if that option is on), or while you share your screen at high quality.
function bgShouldPause() {
  const p = bgPrefs();
  if (document.hidden) return true;
  if (p.pauseAway && !document.hasFocus()) return true;
  if (typeof sharing !== 'undefined' && sharing) return true;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
  return false;
}

function bgUpdatePaused() {
  bgPaused = bgShouldPause();
  if (bgVideo) {
    if (bgPaused) bgVideo.pause();
    else bgVideo.play().catch(() => {});
  }
  if (bgScene && !bgPaused && !bgFrame) {
    bgLast = 0;
    bgFrame = requestAnimationFrame(bgTick);
  }
}

function bgTick(now) {
  bgFrame = 0;
  if (!bgScene || bgPaused) return;
  bgFrame = requestAnimationFrame(bgTick);
  if (bgLast && now - bgLast < 1000 / BG_FPS - 2) return;
  const dt = bgLast ? Math.min(0.1, (now - bgLast) / 1000) : 1 / BG_FPS;
  bgLast = now;
  const step = dt * (bgPrefs().speed / 100);
  bgTime += step;
  bgScene.draw(bgCtx, bgCanvas.width, bgCanvas.height, bgTime, step);
}

// Called by Settings when the theme or accent changes, so scenes match it.
function bgThemeChanged() {
  if (bgScene && bgCanvas) { bgScene.setup(bgCanvas.width, bgCanvas.height, bgColors()); bgScene.draw(bgCtx, bgCanvas.width, bgCanvas.height, bgTime, 0); }
}

// A still picture of a scene for the Settings card.
function bgPreview(id, canvas) {
  const scene = Object.create(SCENES[id]);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  scene.setup(canvas.width, canvas.height, bgColors());
  let t = 0;
  for (let i = 0; i < 40; i++) { t += 1 / 15; scene.draw(ctx, canvas.width, canvas.height, t, 1 / 15); }
  return { scene, ctx, t };
}

window.addEventListener('resize', bgResize);
window.addEventListener('focus', bgUpdatePaused);
window.addEventListener('blur', bgUpdatePaused);
document.addEventListener('visibilitychange', bgUpdatePaused);
bgStart();
