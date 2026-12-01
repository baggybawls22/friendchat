// Startup animation: "FRIENDCHAT" builds itself out of # characters like an
// old terminal ASCII art generator, prints each letter's ASCII number, then
// fades into the app. About 2.5 seconds. Click or press any key to skip.
// Turn it off in Settings > Appearance > Animations.

const INTRO_WORD = 'FRIENDCHAT';

// 5 x 5 block letters ("#" is filled).
const BLOCK_FONT = {
  F: ['#####', '#    ', '#### ', '#    ', '#    '],
  R: ['#### ', '#   #', '#### ', '#  # ', '#   #'],
  I: ['#####', '  #  ', '  #  ', '  #  ', '#####'],
  E: ['#####', '#    ', '#### ', '#    ', '#####'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #'],
  D: ['#### ', '#   #', '#   #', '#   #', '#### '],
  C: [' ####', '#    ', '#    ', '#    ', ' ####'],
  H: ['#   #', '#   #', '#####', '#   #', '#   #'],
  A: [' ### ', '#   #', '#####', '#   #', '#   #'],
  T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '],
};
const SCRAMBLE = '!@#$%&*+=?/\\|<>~^:;01';

function blockRows(word) {
  const rows = ['', '', '', '', ''];
  for (const ch of word) {
    const g = BLOCK_FONT[ch] || ['?????', '?????', '?????', '?????', '?????'];
    for (let i = 0; i < 5; i++) rows[i] += g[i] + ' ';
  }
  return rows.map((r) => r.slice(0, -1));
}

function runIntro() {
  const box = document.getElementById('intro');
  if (!box) return;
  let look = {};
  try { look = JSON.parse(localStorage.getItem('fc-look') || '{}'); } catch {}
  const off = localStorage.getItem('fc-intro') === 'off' || look.calm ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (off) { box.remove(); return; }

  const art = document.getElementById('intro-art');
  const line = document.getElementById('intro-line');
  const target = blockRows(INTRO_WORD);
  const width = target[0].length;
  const codes = [...INTRO_WORD].map((c) => c.charCodeAt(0));
  const avg = (codes.reduce((a, b) => a + b, 0) / codes.length).toFixed(2);
  const terminal = `> ascii ${codes.join(' ')}   avg ${avg}`;

  const BUILD = 1100;   // letters sweep in, left to right
  const TYPE = 700;     // the ASCII line types out
  const HOLD = 450;     // a moment to look at it
  let start = 0;
  let frame = 0;
  let finished = false;

  const draw = (t) => {
    // Each column settles a little after the one to its left; until then it flickers.
    const settled = (t / BUILD) * (width + 12) - 12;
    const out = target.map((row) => {
      let s = '';
      for (let x = 0; x < width; x++) {
        const want = row[x];
        if (x < settled) s += want;
        else if (x < settled + 12) s += want === ' ' && Math.random() < 0.6 ? ' ' : SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
        else s += ' ';
      }
      return s;
    });
    art.textContent = out.join('\n');
    const typed = Math.max(0, Math.min(terminal.length, Math.floor(((t - BUILD) / TYPE) * terminal.length)));
    line.textContent = terminal.slice(0, typed) + (t < BUILD + TYPE + HOLD ? '_' : '');
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    art.textContent = target.join('\n');
    line.textContent = terminal;
    box.classList.add('leaving');
    window.removeEventListener('keydown', finish, true);
    setTimeout(() => box.remove(), 450); // nothing of it stays in memory
  };

  const tick = (now) => {
    if (!start) start = now;
    const t = now - start;
    draw(t);
    if (t >= BUILD + TYPE + HOLD) { finish(); return; }
    frame = requestAnimationFrame(tick);
  };

  box.addEventListener('click', finish);
  window.addEventListener('keydown', finish, true);
  box.classList.add('playing');
  frame = requestAnimationFrame(tick);
}

runIntro();
