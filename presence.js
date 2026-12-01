// Online status: Online, Away, Do not disturb, or Invisible (shows as Offline).
// Uses Supabase live presence, so nothing is saved: when the app closes you
// show as offline right away, and every launch starts you as Online.

const STATUSES = [
  ['online', 'Online'],
  ['away', 'Away'],
  ['dnd', 'Do not disturb'],
  ['offline', 'Invisible'],
];
const STATUS_TEXT = { online: 'Online', away: 'Away', dnd: 'Do not disturb', offline: 'Offline' };

let myStatus = 'online';
let statusOf = {};      // friend id -> their status, for people who are connected
let presenceCh = null;

function statusFor(id) {
  if (me && id === me.id) return myStatus;
  return statusOf[id] || 'offline';
}

// A little colored dot in the corner of a picture.
function statusDot(id) {
  const d = document.createElement('span');
  d.className = 'status-dot';
  d.dataset.statusUid = id;
  paintStatus(d, id);
  return d;
}
function paintStatus(el, id) {
  const s = statusFor(id);
  el.dataset.status = s;
  el.title = me && id === me.id && s === 'offline' ? 'Invisible' : STATUS_TEXT[s];
  if (el.classList.contains('pcard-status')) el.textContent = el.title;
}
function paintStatuses() {
  document.querySelectorAll('[data-status-uid]').forEach((el) => paintStatus(el, el.dataset.statusUid));
}

function startPresence() {
  myStatus = 'online'; // always back to Online when you open the app
  statusOf = {};
  presenceCh = db.channel('presence-online', { config: { presence: { key: me.id } } });
  presenceCh.on('presence', { event: 'sync' }, () => {
    const state = presenceCh.presenceState();
    statusOf = {};
    for (const [id, metas] of Object.entries(state)) statusOf[id] = (metas[0] && metas[0].status) || 'online';
    paintStatuses();
  });
  presenceCh.subscribe((s) => { if (s === 'SUBSCRIBED') sendStatus(); });
  const meAv = $('me-avatar');
  if (!meAv.querySelector('.status-dot')) meAv.appendChild(statusDot(me.id));
  paintStatuses();
}

async function sendStatus() {
  paintStatuses();
  if (!presenceCh) return;
  try {
    if (myStatus === 'offline') await presenceCh.untrack();
    else await presenceCh.track({ status: myStatus });
  } catch (e) { console.warn('Could not update status', e); }
}

function setMyStatus(s) {
  myStatus = s;
  sendStatus();
}

function stopPresence() {
  if (presenceCh) { db.removeChannel(presenceCh); presenceCh = null; }
  statusOf = {};
}

// Click your name at the bottom left to pick a status.
function openStatusMenu(anchor) {
  const menu = $('user-menu');
  if (!menu.classList.contains('hidden') && menu.dataset.uid === 'status') { hideUserMenu(); return; }
  hideUserMenu();
  menu.innerHTML = '';
  menu.dataset.uid = 'status';
  STATUSES.forEach(([val, label]) => {
    const b = menuButton(null, label, () => { setMyStatus(val); hideUserMenu(); });
    const dot = document.createElement('span');
    dot.className = 'status-dot inline';
    dot.dataset.status = val;
    b.prepend(dot);
    if (val === myStatus) b.classList.add('current');
    menu.appendChild(b);
  });
  const note = document.createElement('p');
  note.className = 'muted small menu-note';
  note.textContent = 'You go back to Online each time you open FriendChat.';
  menu.appendChild(note);
  menuAnchor = anchor;
  menu.classList.remove('hidden');
  placeMenu(menu, anchor);
}
$('me-name').addEventListener('click', (e) => openStatusMenu(e.currentTarget));
