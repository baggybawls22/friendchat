// All the app logic: accounts, friends and messages.
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);

// Asks the page to let go of cached pictures and fonts that aren't on screen anymore.
// Used after closing big screens (Settings, wallpapers) and when the app is minimized.
function trimMemory() {
  if (window.appMemory) setTimeout(() => window.appMemory.trim(), 300);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) trimMemory(); });

let me = null;               // the signed-in user
let myUsername = '';
let profiles = {};           // user id -> username
let avatarUrl = {};          // user id -> profile picture address (if they set one)
let colorOf = {};            // user id -> the color they picked (0-359), if any
let cardOf = {};             // user id -> { bio, banner, nameStyle, cardColors, effect } for profile cards
const PROFILE_COLS = 'id, username, avatar_url, color, bio, banner_url, name_style, card_colors, card_effect, ring_effect';
let reactions = new Map();   // message id -> Map(emoji -> Set of user ids)
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
let friendships = [];        // rows from the friendships table
let activeFriendId = null;   // who you're chatting with right now
let shownMessageIds = new Set();
let unread = new Map();      // friend id -> how many new messages you haven't read
let channel = null;          // live updates connection
let signUpMode = false;

const MAX_MESSAGES_ON_SCREEN = 400; // older ones are dropped so memory stays flat
let lastShown = { sender: null, time: 0, day: '' };
let loadingHistory = false;

// ---------- Avatars: everyone gets their own color ----------
function hueOf(name) {
  let h = 7;
  for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function nameFor(id) {
  return me && id === me.id ? myUsername : (profiles[id] || '');
}

// The color someone picked, or one made from their username.
function hueFor(id) {
  const picked = colorOf[id];
  return picked === null || picked === undefined ? hueOf(nameFor(id)) : picked;
}

function initialsOf(name) {
  const parts = (name || '?').split(/[_\-.\d]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || name || '?').slice(0, 2).toUpperCase();
}

// Initials are drawn by CSS from an attribute, so they don't add text to the page.
// If the person set a profile picture, it's shown instead.
function paintAvatar(el, id) {
  el.dataset.uid = id;
  el.dataset.i = initialsOf(nameFor(id));
  el.style.setProperty('--h', hueFor(id));
  paintRing(el, id);
  const url = avatarUrl[id];
  if (url) {
    el.style.backgroundImage = `url("${url}")`;
    el.classList.add('has-img');
  } else {
    el.style.backgroundImage = '';
    el.classList.remove('has-img');
  }
}

// The animated ring around someone's picture (Settings > My profile > Picture ring).
// It uses their name colors, or their avatar color if they haven't picked any.
function paintRing(el, id, ringOverride, nameOverride) {
  const c = cardOf[id] || {};
  const ring = ringOverride !== undefined ? ringOverride : c.ring;
  if (!ring) { delete el.dataset.ring; return; }
  const style = nameOverride !== undefined ? nameOverride : c.nameStyle;
  const [a, b] = (style || '').split(',');
  const h = hueFor(id);
  el.dataset.ring = ring;
  el.style.setProperty('--r1', a || `hsl(${h} 85% 66%)`);
  el.style.setProperty('--r2', b || a || `hsl(${(h + 55) % 360} 85% 62%)`);
}

function makeAvatar(id, size) {
  const el = document.createElement('span');
  el.className = size ? 'avatar ' + size : 'avatar';
  paintAvatar(el, id);
  return el;
}

function rememberProfile(p) {
  profiles[p.id] = p.username;
  avatarUrl[p.id] = p.avatar_url || null;
  colorOf[p.id] = p.color === undefined ? null : p.color;
  cardOf[p.id] = {
    bio: p.bio || '', banner: p.banner_url || null, nameStyle: p.name_style || null,
    cardColors: p.card_colors || null, effect: p.card_effect || '', ring: p.ring_effect || '',
  };
}

// Repaint everything showing this person after they change their picture or color.
function refreshPerson(id) {
  document.querySelectorAll(`.avatar[data-uid="${id}"]`).forEach((el) => paintAvatar(el, id));
  document.querySelectorAll(`.name-color[data-uid="${id}"]`).forEach((el) => paintName(el, id));
  if (typeof refreshOpenCard === 'function') refreshOpenCard(id);
}

// ---------- Screens ----------
function showScreen(name) {
  $('auth-screen').classList.toggle('hidden', name !== 'auth');
  $('app-screen').classList.toggle('hidden', name !== 'app');
}

// ---------- Sign in / sign up ----------
$('auth-toggle').addEventListener('click', () => {
  signUpMode = !signUpMode;
  $('username-row').classList.toggle('hidden', !signUpMode);
  $('auth-submit').textContent = signUpMode ? 'Create account' : 'Sign in';
  $('auth-toggle').textContent = signUpMode ? 'Have an account? Sign in' : 'Need an account? Sign up';
  $('auth-subtitle').textContent = signUpMode ? 'Pick a username your friends can find' : 'Sign in to chat with your friends';
  $('auth-error').textContent = '';
});

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  $('auth-error').textContent = '';
  $('auth-submit').disabled = true;

  try {
    if (signUpMode) {
      const username = $('auth-username').value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        $('auth-error').textContent = 'Usernames are 3 to 20 letters, numbers or underscores.';
        return;
      }
      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: { data: { username } },
      });
      if (error) throw error;
      if (!data.session) {
        $('auth-error').textContent = 'Check your email to confirm your account, then sign in.';
      }
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    $('auth-error').textContent = friendlyError(err);
  } finally {
    $('auth-submit').disabled = false;
  }
});

function friendlyError(err) {
  const msg = (err && err.message) || 'Something went wrong.';
  if (msg.includes('Database error saving new user')) return 'That username is taken. Try another one.';
  return msg;
}

$('sign-out').addEventListener('click', () => db.auth.signOut());

// Runs when the app opens and whenever you sign in or out.
db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (session && (!me || me.id !== session.user.id)) start(session.user);
    else if (!session && me) stop();
    else if (!session) showScreen('auth');
  }, 0);
});

async function start(user) {
  me = user;
  showScreen('app');
  const { data } = await db.from('profiles').select(PROFILE_COLS).eq('id', me.id).single();
  myUsername = data ? data.username : '';
  if (data) rememberProfile(data);
  $('me-name').textContent = myUsername;
  paintAvatar($('me-avatar'), me.id);
  await loadFriends();
  listen();
  startCalls();
  startPresence();
  startGroups();
}

function stop() {
  stopCalls();
  stopPresence();
  stopGroups();
  hideUserMenu();
  me = null;
  activeFriendId = null;
  profiles = {};
  avatarUrl = {};
  colorOf = {};
  reactions.clear();
  friendships = [];
  unread.clear();
  if (channel) { db.removeChannel(channel); channel = null; }
  $('friends-list').innerHTML = '';
  $('requests-list').innerHTML = '';
  closeChat();
  showScreen('auth');
}

// ---------- Friends ----------
async function loadFriends() {
  const { data, error } = await db.from('friendships').select('*');
  if (error) { console.error(error); return; }
  friendships = data || [];

  const ids = friendships.map(otherPerson);
  if (ids.length) {
    // Always refetch, so new pictures and colors show up.
    const { data: ps } = await db.from('profiles').select(PROFILE_COLS).in('id', ids);
    (ps || []).forEach((p) => { rememberProfile(p); refreshPerson(p.id); });
  }
  renderFriends();
}

function otherPerson(f) {
  return f.requester === me.id ? f.addressee : f.requester;
}

function renderFriends() {
  const friendsUl = $('friends-list');
  const requestsUl = $('requests-list');
  friendsUl.innerHTML = '';
  requestsUl.innerHTML = '';

  const accepted = friendships
    .filter((f) => f.status === 'accepted')
    .map(otherPerson)
    .sort((a, b) => (profiles[a] || '').localeCompare(profiles[b] || ''));

  if (!accepted.length) friendsUl.appendChild(mutedItem('No friends yet. Add one above.'));
  accepted.forEach((id) => {
    const name = profiles[id] || 'unknown';
    const li = document.createElement('li');
    li.className = 'friend';
    li.tabIndex = 0;
    if (id === activeFriendId) li.classList.add('active');
    const label = document.createElement('span');
    label.className = 'fname';
    label.textContent = name;
    const av = makeAvatar(id, 'sm');
    av.appendChild(statusDot(id));
    li.append(av, label);
    const count = unread.get(id);
    if (count) {
      li.classList.add('unread');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = count > 99 ? '99+' : String(count);
      li.appendChild(badge);
    }
    li.addEventListener('click', () => openChat(id));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') openChat(id);
      // Shift+F10 or the menu key opens the same menu as right-clicking.
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openUserMenu(id, li); }
    });
    li.addEventListener('contextmenu', (e) => { e.preventDefault(); openUserMenu(id, { x: e.clientX, y: e.clientY }); });
    friendsUl.appendChild(li);
  });

  const pending = friendships.filter((f) => f.status === 'pending');
  $('requests-heading').classList.toggle('hidden', !pending.length);
  pending.forEach((f) => {
    const other = profiles[otherPerson(f)] || 'unknown';
    const li = document.createElement('li');
    li.className = 'request';
    const name = document.createElement('span');
    name.className = 'fname';
    name.textContent = other;
    li.append(makeAvatar(otherPerson(f), 'sm'), name);

    if (f.addressee === me.id) {
      li.appendChild(smallButton('Accept', () => acceptRequest(f.id), 'accept'));
      li.appendChild(smallButton('Decline', () => removeFriendship(f.id), 'ghost'));
    } else {
      li.appendChild(smallButton('Cancel', () => removeFriendship(f.id), 'ghost'));
      name.title = 'Request sent';
    }
    requestsUl.appendChild(li);
  });

  // If the person you were chatting with is no longer a friend, close the chat.
  if (activeFriendId && !accepted.includes(activeFriendId)) closeChat();
}

function mutedItem(text) {
  const li = document.createElement('li');
  li.className = 'empty';
  li.textContent = text;
  return li;
}

function smallButton(label, onClick, kind) {
  const b = document.createElement('button');
  b.className = kind || '';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

$('add-friend-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('add-friend-status');
  const username = $('add-friend-input').value.trim().toLowerCase();
  if (!username) return;
  if (username === myUsername) { status.textContent = "That's you."; return; }

  const { data: p } = await db.from('profiles').select(PROFILE_COLS).eq('username', username).maybeSingle();
  if (!p) { status.textContent = 'No one has that username.'; return; }
  rememberProfile(p);

  const existing = friendships.find((f) => otherPerson(f) === p.id);
  if (existing) {
    if (existing.status === 'accepted') status.textContent = "You're already friends.";
    else if (existing.addressee === me.id) { await acceptRequest(existing.id); status.textContent = 'Friend added.'; }
    else status.textContent = 'Request already sent.';
    return;
  }

  const { error } = await db.from('friendships').insert({ requester: me.id, addressee: p.id });
  if (error) { status.textContent = friendlyError(error); return; }
  status.textContent = 'Request sent to ' + p.username + '.';
  $('add-friend-input').value = '';
  loadFriends();
});

async function acceptRequest(id) {
  await db.from('friendships').update({ status: 'accepted' }).eq('id', id);
  loadFriends();
}

async function removeFriendship(id) {
  await db.from('friendships').delete().eq('id', id);
  loadFriends();
}

// ---------- Chat ----------
async function openChat(friendId) {
  if (typeof activeGroupId !== 'undefined' && activeGroupId) leaveGroupView();
  activeFriendId = friendId;
  unread.delete(friendId);
  renderFriends();

  $('chat-empty').classList.add('hidden');
  $('chat-panel').classList.remove('hidden');
  $('chat-name').textContent = profiles[friendId] || '';
  $('chat-avatar').classList.remove('group-av');
  paintAvatar($('chat-avatar'), friendId);
  $('chat-avatar').querySelector('.status-dot')?.remove();
  $('chat-avatar').appendChild(statusDot(friendId));
  updateCallButton();
  if (typeof chatLookChanged === 'function') { closeChatLook(); chatLookChanged(); } // this chat's own background and color
  hideReactBar(); // move the shared reaction bar out before clearing the list
  $('messages').innerHTML = '';
  shownMessageIds = new Set();
  lastShown = { sender: null, time: 0, day: '' };
  reactions.clear();

  const { data, error } = await db
    .from('messages')
    .select('*')
    .or(`and(sender.eq.${me.id},receiver.eq.${friendId}),and(sender.eq.${friendId},receiver.eq.${me.id})`)
    .order('created_at', { ascending: false })
    .limit(100);

  if (activeFriendId !== friendId) return; // you clicked someone else while it loaded
  if (error) { console.error(error); return; }
  loadingHistory = true; // old messages don't play the entrance animation
  (data || []).reverse().forEach(addMessage);
  loadingHistory = false;
  scrollToBottom();
  $('message-input').focus();
  loadReactions((data || []).map((m) => m.id));
}

function closeChat() {
  hideReactBar();
  activeFriendId = null;
  if (typeof activeGroupId !== 'undefined' && activeGroupId) leaveGroupView();
  if (typeof chatLookChanged === 'function') { closeChatLook(); chatLookChanged(); }
  $('chat-panel').classList.add('hidden');
  $('chat-empty').classList.remove('hidden');
}

function addMessage(m) {
  if (shownMessageIds.has(m.id)) return;
  shownMessageIds.add(m.id);

  const list = $('messages');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;

  const when = new Date(m.created_at);
  const day = when.toDateString();
  if (day !== lastShown.day) {
    const sep = document.createElement('li');
    sep.className = 'day';
    sep.textContent = dayLabel(when);
    list.appendChild(sep);
    lastShown = { sender: null, time: 0, day };
  }

  // Messages from the same person within 5 minutes are grouped under one name.
  const startsGroup = m.sender !== lastShown.sender || when - lastShown.time > 5 * 60 * 1000;
  lastShown.sender = m.sender;
  lastShown.time = when.getTime();

  const senderName = nameFor(m.sender);
  const li = document.createElement('li');
  li.dataset.mid = m.id;
  const mine = m.sender === me.id;
  // Only messages that just arrived get the entrance animation.
  const fresh = !loadingHistory && Date.now() - when.getTime() < 15000;
  const text = document.createElement('div');
  text.className = 'text';
  text.textContent = m.content; // textContent keeps messages safe from code injection

  if (startsGroup) {
    li.className = 'msg head' + (mine ? ' mine' : '') + (fresh ? ' new' : '');
    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('strong');
    name.className = 'name-color';
    name.dataset.uid = m.sender;
    name.textContent = senderName;
    paintName(name, m.sender);
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = timeOnly(when);
    meta.append(name, time);
    li.append(makeAvatar(m.sender), meta, text);
  } else {
    li.className = 'msg cont' + (mine ? ' mine' : '') + (fresh ? ' new' : '');
    const side = document.createElement('span');
    side.className = 'side-time';
    side.textContent = timeOnly(when);
    li.append(side, text);
  }
  list.appendChild(li);

  if (reactions.has(m.id)) renderReactions(m.id);

  // Keep the page small in very long chats.
  while (list.children.length > MAX_MESSAGES_ON_SCREEN) {
    if (list.firstElementChild.contains($('react-bar'))) hideReactBar();
    list.firstElementChild.remove();
  }

  if (nearBottom || m.sender === me.id) scrollToBottom();
}

function scrollToBottom() {
  const list = $('messages');
  list.scrollTop = list.scrollHeight;
}

function timeOnly(d) {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function dayLabel(d) {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
}

$('message-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('message-input');
  const content = input.value.trim();
  const to = activeFriendId;
  const group = typeof activeGroupId !== 'undefined' ? activeGroupId : null;
  if (!content || (!to && !group)) return;
  input.value = '';

  if (group) {
    try { await sendGroupMessage(group, content); } catch (err) { input.value = content; console.error(err); }
    return;
  }

  const { data, error } = await db
    .from('messages')
    .insert({ sender: me.id, receiver: to, content })
    .select()
    .single();

  if (error) {
    input.value = content;
    console.error(error);
    return;
  }
  if (to === activeFriendId) addMessage(data);
});

// ---------- Live updates ----------
function listen() {
  if (channel) db.removeChannel(channel);
  channel = db
    .channel('live-' + me.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
      const m = payload.new;
      const other = m.sender === me.id ? m.receiver : m.sender;
      if (other === activeFriendId) addMessage(m);
      else if (m.sender !== me.id) { unread.set(other, (unread.get(other) || 0) + 1); renderFriends(); }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => loadFriends())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, (p) => {
      const r = p.new;
      if (shownMessageIds.has(r.message_id)) { reactionSet(r.message_id, r.emoji).add(r.user_id); renderReactions(r.message_id); }
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, (p) => {
      const r = p.old;
      if (r && shownMessageIds.has(r.message_id)) { reactionSet(r.message_id, r.emoji).delete(r.user_id); renderReactions(r.message_id); }
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (p) => {
      const u = p.new;
      if (!u || !(u.id in profiles)) return;
      rememberProfile(u);
      refreshPerson(u.id);
    })
    .subscribe((status) => {
      // Live updates take a few seconds to start. Catch up on anything
      // that arrived in the meantime.
      if (status === 'SUBSCRIBED') {
        catchUp();
        setTimeout(catchUp, 4000);
      }
    });
}

async function catchUp() {
  if (!me) return;
  await loadFriends();
  if (activeFriendId) await loadNewMessages(activeFriendId);
  if (typeof activeGroupId !== 'undefined' && activeGroupId) await loadNewGroupMessages();
}

// Fetch any messages in the open chat that aren't on screen yet.
async function loadNewMessages(friendId) {
  const { data } = await db
    .from('messages')
    .select('*')
    .or(`and(sender.eq.${me.id},receiver.eq.${friendId}),and(sender.eq.${friendId},receiver.eq.${me.id})`)
    .order('created_at', { ascending: false })
    .limit(50);
  if (activeFriendId !== friendId) return;
  (data || []).reverse().forEach(addMessage);
}

// Catch up whenever you click back into the window.
window.addEventListener('focus', () => catchUp());

// ---------- Reactions ----------
function reactionSet(mid, emoji) {
  if (!reactions.has(mid)) reactions.set(mid, new Map());
  const byEmoji = reactions.get(mid);
  if (!byEmoji.has(emoji)) byEmoji.set(emoji, new Set());
  return byEmoji.get(emoji);
}

async function loadReactions(ids) {
  if (!ids.length) return;
  const { data } = await db.from('message_reactions').select('message_id, user_id, emoji').in('message_id', ids);
  (data || []).forEach((r) => reactionSet(r.message_id, r.emoji).add(r.user_id));
  new Set((data || []).map((r) => r.message_id)).forEach(renderReactions);
}

// Draws the reaction chips under a message, e.g. "🔥 2".
function renderReactions(mid) {
  const li = $('messages').querySelector(`li[data-mid="${mid}"]`);
  if (!li) return;
  let box = li.querySelector('.reacts');
  const byEmoji = reactions.get(mid);
  const used = byEmoji ? REACTIONS.filter((e) => byEmoji.get(e) && byEmoji.get(e).size) : [];
  if (!used.length) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.className = 'reacts'; li.appendChild(box); }
  box.innerHTML = '';
  used.forEach((emoji) => {
    const who = byEmoji.get(emoji);
    const b = document.createElement('button');
    b.className = 'react-chip' + (who.has(me.id) ? ' mine' : '');
    b.title = [...who].map(nameFor).join(', ');
    const e = document.createElement('span');
    e.className = 'emoji';
    e.textContent = emoji;
    const n = document.createElement('span');
    n.textContent = String(who.size);
    b.append(e, n);
    b.addEventListener('click', () => toggleReaction(mid, emoji));
    box.appendChild(b);
  });
}

async function toggleReaction(mid, emoji) {
  mid = Number(mid);
  const who = reactionSet(mid, emoji);
  const had = who.has(me.id);
  // Show it right away, then save. If saving fails, undo it.
  if (had) who.delete(me.id); else who.add(me.id);
  renderReactions(mid);
  const { error } = had
    ? await db.from('message_reactions').delete().match({ message_id: mid, user_id: me.id, emoji })
    : await db.from('message_reactions').insert({ message_id: mid, user_id: me.id, emoji });
  if (error && !/duplicate/i.test(error.message)) {
    console.error(error);
    if (had) who.add(me.id); else who.delete(me.id);
    renderReactions(mid);
  }
}

// One small bar of emoji buttons that follows the mouse from message to message.
(function setUpReactBar() {
  const bar = $('react-bar');
  REACTIONS.forEach((emoji) => {
    const b = document.createElement('button');
    b.className = 'emoji';
    b.textContent = emoji;
    b.title = 'React with ' + emoji;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (bar.dataset.mid) toggleReaction(bar.dataset.mid, emoji);
    });
    bar.appendChild(b);
  });
  const list = $('messages');
  list.addEventListener('mouseover', (e) => {
    const li = e.target.closest('li.msg');
    if (!li || li === bar.parentElement) return;
    if (typeof activeGroupId !== 'undefined' && activeGroupId) return; // reactions are for one-on-one chats
    bar.dataset.mid = li.dataset.mid;
    li.appendChild(bar);
    bar.classList.remove('hidden');
  });
  list.addEventListener('mouseleave', hideReactBar);
})();

function hideReactBar() {
  const bar = $('react-bar');
  bar.classList.add('hidden');
  if (bar.parentElement !== document.body) document.body.appendChild(bar);
}
