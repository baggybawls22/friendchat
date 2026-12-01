// Group chats: a named chat with up to 10 people. Everyone can text, and
// anyone can start a call that rings the whole group.
// Uses db, me, profiles and the chat panel from app.js.

let groups = [];              // [{ id, name, owner, members: [user ids] }]
let activeGroupId = null;     // the group chat that's open right now
const groupUnread = new Map(); // group id -> new messages you haven't read
let groupChannel = null;
const MAX_GROUP = 10;
let groupDialogMode = 'new';  // 'new', 'add' or 'rename'

const groupById = (id) => groups.find((g) => g.id === id) || null;

// ---------- Start / stop ----------
function startGroups() {
  loadGroups();
  if (groupChannel) db.removeChannel(groupChannel);
  groupChannel = db
    .channel('groups-' + me.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, (p) => onGroupMessage(p.new))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, () => loadGroups())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, () => loadGroups())
    .subscribe();
}

function stopGroups() {
  if (groupChannel) { db.removeChannel(groupChannel); groupChannel = null; }
  groups = [];
  activeGroupId = null;
  groupUnread.clear();
  $('groups-list').innerHTML = '';
}

async function loadGroups() {
  if (!me) return;
  const [{ data: gs, error }, { data: ms }] = await Promise.all([
    db.from('groups').select('id, name, owner'),
    db.from('group_members').select('group_id, user_id'),
  ]);
  if (error) { console.error(error); return; }
  const byGroup = new Map();
  (ms || []).forEach((m) => {
    if (!byGroup.has(m.group_id)) byGroup.set(m.group_id, []);
    byGroup.get(m.group_id).push(m.user_id);
  });
  groups = (gs || [])
    .filter((g) => (byGroup.get(g.id) || []).includes(me.id))
    .map((g) => ({ ...g, members: byGroup.get(g.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // People in your groups who aren't your friends still need a name and picture.
  const unknown = [...new Set(groups.flatMap((g) => g.members))].filter((id) => !profiles[id] && id !== me.id);
  if (unknown.length) {
    const { data: ps } = await db.from('profiles').select(PROFILE_COLS).in('id', unknown);
    (ps || []).forEach(rememberProfile);
  }
  renderGroups();
  if (activeGroupId) {
    const g = groupById(activeGroupId);
    if (!g) closeChat();
    else paintGroupHeader(g);
  }
}

// ---------- Sidebar ----------
function groupAvatar(g, size) {
  const el = document.createElement('span');
  el.className = 'avatar group-av' + (size ? ' ' + size : '');
  paintGroupAvatar(el, g);
  return el;
}

function paintGroupAvatar(el, g) {
  el.querySelector('.status-dot')?.remove();
  delete el.dataset.ring;
  delete el.dataset.uid;
  el.dataset.i = initialsOf(g.name);
  el.style.backgroundImage = '';
  el.classList.remove('has-img');
  el.classList.add('group-av');
  el.style.setProperty('--h', hueOf(g.name));
}

function renderGroups() {
  const ul = $('groups-list');
  ul.innerHTML = '';
  if (!groups.length) { ul.appendChild(mutedItem('No groups yet. Press + to make one.')); return; }
  groups.forEach((g) => {
    const li = document.createElement('li');
    li.className = 'friend group';
    li.tabIndex = 0;
    if (g.id === activeGroupId) li.classList.add('active');
    const label = document.createElement('span');
    label.className = 'fname';
    label.textContent = g.name;
    const count = document.createElement('span');
    count.className = 'muted small';
    count.textContent = g.members.length;
    count.title = `${g.members.length} people`;
    li.append(groupAvatar(g, 'sm'), label, count);
    const n = groupUnread.get(g.id);
    if (n) {
      li.classList.add('unread');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = n > 99 ? '99+' : String(n);
      li.appendChild(badge);
    }
    li.addEventListener('click', () => openGroup(g.id));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') openGroup(g.id); });
    li.addEventListener('contextmenu', (e) => { e.preventDefault(); openGroupMenu(g.id, { x: e.clientX, y: e.clientY }); });
    ul.appendChild(li);
  });
}

// ---------- The group chat ----------
async function openGroup(gid) {
  const g = groupById(gid);
  if (!g) return;
  if (activeFriendId) closeChat();
  activeGroupId = gid;
  groupUnread.delete(gid);
  renderFriends();
  renderGroups();

  $('chat-empty').classList.add('hidden');
  $('chat-panel').classList.remove('hidden');
  $('chat-panel').classList.add('is-group');
  paintGroupHeader(g);
  updateCallButton();
  if (typeof chatLookChanged === 'function') { closeChatLook(); chatLookChanged(); }
  hideReactBar();
  $('messages').innerHTML = '';
  shownMessageIds = new Set();
  lastShown = { sender: null, time: 0, day: '' };
  reactions.clear();

  const { data, error } = await db
    .from('group_messages')
    .select('*')
    .eq('group_id', gid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (activeGroupId !== gid) return;
  if (error) { console.error(error); return; }
  loadingHistory = true;
  (data || []).reverse().forEach(addMessage);
  loadingHistory = false;
  scrollToBottom();
  $('message-input').focus();
}

function paintGroupHeader(g) {
  $('chat-name').textContent = g.name;
  paintGroupAvatar($('chat-avatar'), g);
  $('group-members-btn').querySelector('span').textContent = `${g.members.length} people`;
}

// Called by closeChat in app.js.
function leaveGroupView() {
  activeGroupId = null;
  $('chat-panel').classList.remove('is-group');
  renderGroups();
}

function onGroupMessage(m) {
  if (!groupById(m.group_id)) return;
  if (m.group_id === activeGroupId) { addMessage(m); return; }
  if (m.sender === me.id) return;
  groupUnread.set(m.group_id, (groupUnread.get(m.group_id) || 0) + 1);
  renderGroups();
}

async function sendGroupMessage(gid, content) {
  const { data, error } = await db.from('group_messages').insert({ group_id: gid, sender: me.id, content }).select().single();
  if (error) throw error;
  if (gid === activeGroupId) addMessage(data);
}

// Fetch anything that came in while live updates were down.
async function loadNewGroupMessages() {
  const gid = activeGroupId;
  if (!gid) return;
  const { data } = await db.from('group_messages').select('*').eq('group_id', gid)
    .order('created_at', { ascending: false }).limit(50);
  if (activeGroupId !== gid) return;
  (data || []).reverse().forEach(addMessage);
}

// ---------- Group menu: members, add, rename, leave ----------
function openGroupMenu(gid, anchor) {
  const g = groupById(gid);
  if (!g) return;
  const menu = $('user-menu');
  if (!menu.classList.contains('hidden') && menu.dataset.uid === 'group-' + gid) { hideUserMenu(); return; }
  menu.innerHTML = '';
  menu.dataset.uid = 'group-' + gid;
  const head = document.createElement('div');
  head.className = 'menu-head';
  const title = document.createElement('span');
  title.textContent = g.name;
  head.append(groupAvatar(g, 'sm'), title);
  menu.appendChild(head);

  const people = [...g.members].sort((a, b) => (a === me.id ? -1 : b === me.id ? 1 : nameFor(a).localeCompare(nameFor(b))));
  people.forEach((id) => {
    const label = nameFor(id) + (id === me.id ? ' (you)' : '') + (id === g.owner ? ', made the group' : '');
    const b = menuButton(null, label, () => { if (id !== me.id) openProfile(id, anchorNow); });
    b.prepend(makeAvatar(id, 'sm'));
    if (typeof statusDot === 'function') b.querySelector('.avatar').appendChild(statusDot(id));
    b.classList.add('member-row');
    if (g.owner === me.id && id !== me.id) {
      const x = document.createElement('span');
      x.className = 'member-remove';
      x.title = `Remove ${nameFor(id)}`;
      x.setAttribute('role', 'button');
      x.appendChild(iconEl('i-x'));
      x.addEventListener('click', (e) => { e.stopPropagation(); removeFromGroup(gid, id); });
      b.appendChild(x);
    }
    menu.appendChild(b);
  });
  const anchorNow = anchor;
  menu.appendChild(menuLine());
  if (g.members.length < MAX_GROUP) menu.appendChild(menuButton('i-user-plus', 'Add people', () => { hideUserMenu(); openGroupDialog('add', gid); }));
  menu.appendChild(menuButton('i-pencil', 'Rename group', () => { hideUserMenu(); openGroupDialog('rename', gid); }));
  menu.appendChild(menuButton('i-logout', 'Leave group', () => { hideUserMenu(); leaveGroup(gid); }, 'danger'));

  menuAnchor = anchor;
  menu.classList.remove('hidden');
  placeMenu(menu, anchor);
  const first = menu.querySelector('button');
  if (first) first.focus();
}

async function removeFromGroup(gid, id) {
  const g = groupById(gid);
  const ok = await askConfirm(`Remove ${nameFor(id)}?`, `${nameFor(id)} will be taken out of ${g.name}. Anyone in the group can add them back.`, 'Remove');
  if (!ok) return;
  const { error } = await db.from('group_members').delete().eq('group_id', gid).eq('user_id', id);
  if (error) { console.error(error); toast("Couldn't remove them. Try again."); return; }
  await loadGroups();
  hideUserMenu();
}

async function leaveGroup(gid) {
  const g = groupById(gid);
  if (!g) return;
  const last = g.members.length <= 1;
  const ok = await askConfirm(
    `Leave ${g.name}?`,
    last ? "You're the last one here, so the group and its messages will be deleted." : "You won't get its messages anymore. Someone in the group can add you back.",
    last ? 'Delete group' : 'Leave',
  );
  if (!ok) return;
  if (currentCall && currentCall.group === gid) endCall('ended', null);
  const { error } = last
    ? await db.from('groups').delete().eq('id', gid)
    : await db.from('group_members').delete().eq('group_id', gid).eq('user_id', me.id);
  if (error) { console.error(error); toast("Couldn't leave the group. Try again."); return; }
  if (activeGroupId === gid) closeChat();
  await loadGroups();
  toast(last ? `Deleted ${g.name}.` : `You left ${g.name}.`);
}

// ---------- New group, add people, rename ----------
function friendIds() {
  return friendships.filter((f) => f.status === 'accepted').map(otherPerson)
    .sort((a, b) => nameFor(a).localeCompare(nameFor(b)));
}

function openGroupDialog(mode, gid) {
  groupDialogMode = mode;
  const g = gid ? groupById(gid) : null;
  const form = $('group-form');
  form.dataset.gid = gid || '';
  $('group-error').textContent = '';
  $('group-dialog-title').textContent = mode === 'new' ? 'New group' : mode === 'add' ? `Add people to ${g.name}` : 'Rename group';
  $('group-save').textContent = mode === 'new' ? 'Create group' : mode === 'add' ? 'Add' : 'Save';
  $('group-name-wrap').classList.toggle('hidden', mode === 'add');
  $('group-pick-wrap').classList.toggle('hidden', mode === 'rename');
  $('group-name').value = mode === 'rename' ? g.name : '';
  $('group-name').required = mode !== 'add';

  const list = $('group-pick');
  list.innerHTML = '';
  const already = g ? g.members : [me.id];
  const room = MAX_GROUP - already.length;
  const choices = friendIds().filter((id) => !already.includes(id));
  if (mode !== 'rename') {
    if (!choices.length) list.appendChild(mutedItem(mode === 'new' ? 'Add some friends first, then make a group with them.' : 'All your friends are already in this group.'));
    choices.forEach((id) => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      label.className = 'pick-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = id;
      box.addEventListener('change', () => updatePickCount(room));
      const name = document.createElement('span');
      name.textContent = nameFor(id);
      label.append(box, makeAvatar(id, 'sm'), name);
      li.appendChild(label);
      list.appendChild(li);
    });
  }
  updatePickCount(room);
  $('group-dialog').classList.remove('hidden');
  (mode === 'add' ? list.querySelector('input') : $('group-name'))?.focus();
}

function updatePickCount(room) {
  const boxes = [...$('group-pick').querySelectorAll('input')];
  const picked = boxes.filter((b) => b.checked).length;
  boxes.forEach((b) => { b.disabled = !b.checked && picked >= room; });
  $('group-pick-count').textContent = `${picked} picked, up to ${room}`;
}

function closeGroupDialog() {
  $('group-dialog').classList.add('hidden');
}

$('group-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const gid = $('group-form').dataset.gid;
  const name = $('group-name').value.trim();
  const picked = [...$('group-pick').querySelectorAll('input:checked')].map((b) => b.value);
  const err = $('group-error');
  err.textContent = '';
  if (groupDialogMode !== 'add' && !name) { err.textContent = 'Give the group a name.'; return; }
  if (groupDialogMode !== 'rename' && !picked.length) { err.textContent = 'Pick at least one friend.'; return; }
  $('group-save').disabled = true;
  try {
    if (groupDialogMode === 'rename') {
      const { error } = await db.from('groups').update({ name }).eq('id', gid);
      if (error) throw error;
      await loadGroups();
    } else {
      let id = gid;
      if (groupDialogMode === 'new') {
        const { data, error } = await db.from('groups').insert({ name, owner: me.id }).select().single();
        if (error) throw error;
        id = data.id;
        const r = await db.from('group_members').insert({ group_id: id, user_id: me.id, added_by: me.id });
        if (r.error) throw r.error;
      }
      // One at a time, so the 10 person limit is checked for each.
      for (const uid of picked) {
        const r = await db.from('group_members').insert({ group_id: id, user_id: uid, added_by: me.id });
        if (r.error) throw r.error;
      }
      await loadGroups();
      if (groupDialogMode === 'new') openGroup(id);
      else toast(`Added ${picked.map(nameFor).join(', ')}.`);
    }
    closeGroupDialog();
  } catch (ex) {
    console.error(ex);
    err.textContent = "Couldn't save that. Check your internet and try again.";
    await loadGroups();
  } finally {
    $('group-save').disabled = false;
  }
});

$('group-cancel').addEventListener('click', closeGroupDialog);
$('group-dialog').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeGroupDialog(); });
$('new-group').addEventListener('click', () => openGroupDialog('new'));
$('group-members-btn').addEventListener('click', (e) => { if (activeGroupId) openGroupMenu(activeGroupId, e.currentTarget); });
