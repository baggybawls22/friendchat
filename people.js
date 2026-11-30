// The menu you get by clicking someone's call tile or right-clicking a friend:
// volume, mute for me, stream quality, remove friend, block and report.
// Also the "Blocked users" list in Settings.
// Uses db, me, $, friendships and the call helpers from app.js and calls.js.

// ---------- Small helpers ----------
let toastTimer = null;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
}

// Resolves true if they press the red button, false if they cancel.
let confirmDone = null;
function askConfirm(title, text, yesLabel) {
  if (confirmDone) confirmDone(false);
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yesLabel;
  $('confirm').classList.remove('hidden');
  $('confirm-no').focus();
  return new Promise((resolve) => { confirmDone = resolve; });
}
function closeConfirm(answer) {
  $('confirm').classList.add('hidden');
  const done = confirmDone;
  confirmDone = null;
  if (done) done(answer);
}
$('confirm-yes').addEventListener('click', () => closeConfirm(true));
$('confirm-no').addEventListener('click', () => closeConfirm(false));

function friendshipWith(id) {
  return friendships.find((f) => otherPerson(f) === id) || null;
}

function inCallWith(id) {
  return !!(currentCall && room && currentCall.status === 'accepted' && currentCall.otherId === id);
}

// ---------- The menu ----------
let menuAnchor = null;

function openUserMenu(id, anchor) {
  const menu = $('user-menu');
  if (!menu.classList.contains('hidden') && menu.dataset.uid === id && anchor === menuAnchor) {
    hideUserMenu();
    return;
  }
  menuAnchor = anchor;
  fillUserMenu(id);
  menu.classList.remove('hidden');
  placeMenu(menu, anchor);
  const first = menu.querySelector('input, button');
  if (first) first.focus();
}

function hideUserMenu() {
  $('user-menu').classList.add('hidden');
  menuAnchor = null;
}

// Under the tile if there's room, otherwise above it. At the mouse for right-clicks.
function placeMenu(menu, anchor) {
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  let x, y;
  if (anchor instanceof Element) {
    const r = anchor.getBoundingClientRect();
    x = r.left + r.width / 2 - w / 2;
    y = r.bottom + 8;
    if (y + h > window.innerHeight - 8) y = r.top - h - 8;
  } else {
    x = anchor.x;
    y = anchor.y;
    if (y + h > window.innerHeight - 8) y = anchor.y - h;
  }
  x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
  y = Math.max(8, y);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
}

function menuButton(icon, label, onClick, kind) {
  const b = document.createElement('button');
  b.className = 'menu-item' + (kind ? ' ' + kind : '');
  b.setAttribute('role', 'menuitem');
  if (icon) b.appendChild(iconEl(icon));
  const t = document.createElement('span');
  t.textContent = label;
  b.appendChild(t);
  b.addEventListener('click', onClick);
  return b;
}

function menuToggle(icon, label, on, onClick) {
  const b = menuButton(icon, label, onClick);
  b.setAttribute('role', 'menuitemcheckbox');
  b.setAttribute('aria-checked', on ? 'true' : 'false');
  const box = document.createElement('span');
  box.className = 'menu-check' + (on ? ' on' : '');
  b.appendChild(box);
  return b;
}

function menuLine() {
  const hr = document.createElement('div');
  hr.className = 'menu-line';
  return hr;
}

function fillUserMenu(id) {
  const menu = $('user-menu');
  menu.innerHTML = '';
  menu.dataset.uid = id;
  const refresh = () => { fillUserMenu(id); placeMenu(menu, menuAnchor); };

  const head = document.createElement('div');
  head.className = 'menu-head';
  const name = document.createElement('span');
  name.textContent = nameFor(id) || 'Unknown';
  head.append(makeAvatar(id, 'sm'), name);
  menu.appendChild(head);
  const anchorNow = menuAnchor;
  menu.appendChild(menuButton('i-user', 'View profile', () => { openProfile(id, anchorNow); }));

  // Your own tile: mic and sound.
  if (me && id === me.id) {
    if (room && currentCall) {
      menu.appendChild(menuToggle('i-mic-off', 'Mute', micMuted, async () => { await setMuted(!micMuted); refresh(); }));
      menu.appendChild(menuToggle('i-headphones-off', 'Deafen', deafened, async () => { await toggleDeafen(); refresh(); }));
      menu.appendChild(menuLine());
    }
    menu.appendChild(menuButton('i-gear', 'Voice settings', () => { hideUserMenu(); openSettings('voice'); }));
    return;
  }

  // A friend you're in a call with: volume, mute for you, stream quality.
  if (inCallWith(id)) {
    const box = document.createElement('div');
    box.className = 'menu-volume';
    const top = document.createElement('div');
    top.className = 'fv-head';
    const label = document.createElement('label');
    label.textContent = 'Volume';
    label.htmlFor = 'menu-volume-range';
    const value = document.createElement('span');
    value.className = 'vol-value';
    const range = document.createElement('input');
    range.type = 'range';
    range.id = 'menu-volume-range';
    range.min = '0';
    range.max = '200';
    range.step = '5';
    const show = (v) => {
      range.value = String(v);
      value.textContent = v + '%';
      value.classList.toggle('boosted', v > 100);
    };
    show(friendVolume(id));
    range.addEventListener('input', () => {
      const v = Number(range.value);
      saveSetting('fc-vol-' + id, String(v));
      show(v);
      applyCallVolume();
      renderStage();
    });
    const reset = document.createElement('button');
    reset.className = 'link';
    reset.textContent = 'Reset';
    reset.addEventListener('click', () => {
      saveSetting('fc-vol-' + id, '100');
      show(100);
      applyCallVolume();
      renderStage();
    });
    top.append(label, value);
    const foot = document.createElement('div');
    foot.className = 'fv-foot';
    const note = document.createElement('span');
    note.className = 'muted small';
    note.textContent = 'Only changes how loud they are for you.';
    foot.append(note, reset);
    box.append(top, range, foot);
    menu.appendChild(box);

    menu.appendChild(menuToggle('i-volume-x', 'Mute for me', mutedForMe(id), () => {
      saveSetting('fc-mute-' + id, mutedForMe(id) ? '' : 'on');
      applyCallVolume();
      renderStage();
      refresh();
    }));

    // Stream quality: ask your friend's app to send you a smaller picture.
    const friend = remoteFriend();
    if (friend && friend.isScreenShareEnabled) {
      const q = document.createElement('div');
      q.className = 'menu-quality';
      const ql = document.createElement('span');
      ql.className = 'menu-label';
      ql.textContent = 'Their stream';
      const seg = document.createElement('div');
      seg.className = 'seg';
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Their stream quality');
      const current = viewQuality(id);
      VIEW_LEVELS.forEach(([val, text]) => {
        const b = document.createElement('button');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', val === current ? 'true' : 'false');
        b.className = val === current ? 'on' : '';
        b.textContent = val === 'full' ? 'Full' : val + 'p';
        b.title = text;
        b.addEventListener('click', () => {
          saveSetting('fc-view-' + id, val);
          sendMyState();
          refresh();
        });
        seg.appendChild(b);
      });
      const qn = document.createElement('span');
      qn.className = 'muted small';
      qn.textContent = 'Lower uses less of your internet. Only changes what you see.';
      q.append(ql, seg, qn);
      menu.appendChild(q);
    }
    menu.appendChild(menuLine());
  }

  const f = friendshipWith(id);
  if (f && f.status === 'accepted') {
    menu.appendChild(menuButton('i-user-minus', 'Remove friend', () => { hideUserMenu(); removeFriend(id); }, 'bad'));
  }
  menu.appendChild(menuButton('i-block', 'Block', () => { hideUserMenu(); blockPerson(id, true); }, 'bad'));
  menu.appendChild(menuButton('i-flag', 'Report', () => { hideUserMenu(); openReport(id); }, 'bad'));
}

document.addEventListener('mousedown', (e) => {
  const menu = $('user-menu');
  if (menu.classList.contains('hidden')) return;
  if (menu.contains(e.target)) return;
  if (menuAnchor instanceof Element && menuAnchor.contains(e.target)) return;
  hideUserMenu();
});
window.addEventListener('resize', hideUserMenu);

// ---------- Remove, block, report ----------
async function removeFriend(id) {
  const name = nameFor(id);
  const ok = await askConfirm(`Remove ${name}?`, `${name} will be taken off your friends list. You can add each other again later.`, 'Remove friend');
  if (!ok) return;
  if (inCallWith(id) || (currentCall && currentCall.otherId === id)) endCall('ended', null);
  const f = friendshipWith(id);
  if (f) {
    const { error } = await db.from('friendships').delete().eq('id', f.id);
    if (error) { console.error(error); toast(`Couldn't remove ${name}. Check your internet and try again.`); return; }
  }
  await loadFriends();
  toast(`Removed ${name} from your friends.`);
}

async function blockPerson(id, ask) {
  const name = nameFor(id);
  if (ask) {
    const ok = await askConfirm(
      `Block ${name}?`,
      `${name} will be removed from your friends and won't be able to message you, call you or send you a friend request. They aren't told. You can unblock them in Settings.`,
      'Block',
    );
    if (!ok) return false;
  }
  if (currentCall && currentCall.otherId === id) endCall('ended', null);
  const { error } = await db.from('blocks').insert({ blocker: me.id, blocked: id });
  if (error && error.code !== '23505') { // 23505 means already blocked
    console.error(error);
    toast(`Couldn't block ${name}. Check your internet and try again.`);
    return false;
  }
  const f = friendshipWith(id);
  if (f) await db.from('friendships').delete().eq('id', f.id);
  await loadFriends();
  toast(`Blocked ${name}.`);
  return true;
}

let reportingId = null;
function openReport(id) {
  reportingId = id;
  $('report-title').textContent = `Report ${nameFor(id)}`;
  $('report-reason').value = 'harassment';
  $('report-details').value = '';
  $('report-block').checked = true;
  $('report-error').textContent = '';
  $('report-send').disabled = false;
  $('report').classList.remove('hidden');
  $('report-reason').focus();
}
function closeReport() {
  $('report').classList.add('hidden');
  reportingId = null;
}
$('report-cancel').addEventListener('click', closeReport);
$('report-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = reportingId;
  if (!id) return;
  $('report-send').disabled = true;
  const { error } = await db.from('reports').insert({
    reported: id,
    reason: $('report-reason').value,
    details: $('report-details').value.trim() || null,
  });
  if (error) {
    console.error(error);
    $('report-error').textContent = "Couldn't send the report. Check your internet and try again.";
    $('report-send').disabled = false;
    return;
  }
  const alsoBlock = $('report-block').checked;
  closeReport();
  if (alsoBlock) await blockPerson(id, false);
  toast(alsoBlock ? `Report sent and ${nameFor(id)} is blocked.` : 'Report sent. Thanks for letting us know.');
});

// ---------- Blocked users in Settings ----------
async function renderBlocked() {
  const ul = $('blocked-list');
  ul.innerHTML = '';
  const { data, error } = await db.from('blocks').select('blocked, created_at').order('created_at', { ascending: false });
  if (error) { console.error(error); ul.appendChild(mutedItem("Couldn't load your blocked list.")); return; }
  const ids = (data || []).map((b) => b.blocked);
  if (!ids.length) { ul.appendChild(mutedItem("You haven't blocked anyone.")); return; }
  const { data: ps } = await db.from('profiles').select(PROFILE_COLS).in('id', ids);
  (ps || []).forEach(rememberProfile);
  ids.forEach((id) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'fname';
    name.textContent = nameFor(id) || 'Unknown';
    li.append(makeAvatar(id, 'sm'), name, smallButton('Unblock', () => unblock(id), 'ghost'));
    ul.appendChild(li);
  });
}

async function unblock(id) {
  const { error } = await db.from('blocks').delete().eq('blocker', me.id).eq('blocked', id);
  if (error) { console.error(error); toast("Couldn't unblock. Try again."); return; }
  toast(`Unblocked ${nameFor(id)}. Add them again by username if you want to be friends.`);
  renderBlocked();
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('confirm').classList.contains('hidden')) closeConfirm(false);
  else if (!$('report').classList.contains('hidden')) closeReport();
  else hideUserMenu();
});
