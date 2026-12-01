// Voice calls: ringing, answering, and the LiveKit audio connection.
// Uses db, me, profiles and $ from app.js.

let room = null;          // the LiveKit connection while in a call
let currentCall = null;   // { id, otherId, role: 'caller' | 'callee', status, room, group }
const invites = new Map(); // call rows you sent to add people to this call: id -> { friendId, timer }
const MAX_IN_CALL = 10;
let callChannel = null;
let ringTimer = null;
let ringInterval = null;
let ringAudio = null;
let callClock = null;

const RING_SECONDS = 30;

// Screen share quality choices. Bitrate is how much data per second it sends.
const QUALITY = {
  '1080p30': { label: '1080p, 30 fps (best for text and code)', w: 1920, h: 1080, fps: 30, bitrate: 4000000, hint: 'detail' },
  '1080p60': { label: '1080p, 60 fps (games and video)', w: 1920, h: 1080, fps: 60, bitrate: 7000000, hint: 'motion' },
  '1440p30': { label: '1440p, 30 fps', w: 2560, h: 1440, fps: 30, bitrate: 7000000, hint: 'detail' },
  '1440p60': { label: '1440p, 60 fps', w: 2560, h: 1440, fps: 60, bitrate: 12000000, hint: 'motion' },
  '4k30': { label: '4K, 30 fps', w: 3840, h: 2160, fps: 30, bitrate: 12000000, hint: 'detail' },
  '4k60': { label: '4K, 60 fps (needs fast internet)', w: 3840, h: 2160, fps: 60, bitrate: 20000000, hint: 'motion' },
};
let sharing = false;          // you are sharing your screen
let remoteScreen = null;      // { track, el, who } when someone in the call is sharing
let screenHidden = false;
let screenStatsTimer = null;
let renderCallBar = null;     // redraws the in-call bar
let pickerSources = [];
let pickedSourceId = null;
let shareStats = '';          // what you're actually sending, shown in the call bar
let shareStatsTimer = null;
let shareQ = null;            // the quality you picked when you started sharing
let micMuted = false;         // your mic is off
let deafened = false;         // you hear nothing and your mic is off
let mutedBeforeDeafen = false;
const nameOf = (id) => profiles[id] || 'Your friend';

// The calling library is big, so it only loads the first time a call starts or rings.
// Until then it uses no memory at all.
let livekitLoading = null;
function loadLiveKit() {
  if (window.LivekitClient) return Promise.resolve();
  if (!livekitLoading) {
    livekitLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'node_modules/livekit-client/dist/livekit-client.umd.js';
      s.onload = resolve;
      s.onerror = () => { livekitLoading = null; s.remove(); reject(new Error('Could not load calling')); };
      document.head.appendChild(s);
    });
  }
  return livekitLoading;
}

// ---------- Start / stop listening for calls ----------
function startCalls() {
  if (callChannel) db.removeChannel(callChannel);
  callChannel = db
    .channel('calls-' + me.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls' }, (p) => onCallInsert(p.new))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls' }, (p) => onCallUpdate(p.new))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        checkForRingingCalls();
        setTimeout(checkForRingingCalls, 4000);
      }
    });
}

// Pick up a call that started ringing before live updates were ready.
async function checkForRingingCalls() {
  if (!me || currentCall) return;
  const since = new Date(Date.now() - RING_SECONDS * 1000).toISOString();
  const { data } = await db
    .from('calls')
    .select('*')
    .eq('callee', me.id)
    .eq('status', 'ringing')
    .gt('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1);
  if (data && data[0]) onCallInsert(data[0]);
}

function stopCalls() {
  if (currentCall) endCall('ended', null);
  if (callChannel) { db.removeChannel(callChannel); callChannel = null; }
}

// ---------- Making a call ----------
async function startCall(friendId) {
  if (currentCall) return;
  currentCall = { id: null, otherId: friendId, role: 'caller', status: 'ringing', room: null };
  loadLiveKit().catch(() => {}); // get it ready while it rings
  updateCallButton();
  showCallBar(`Calling ${nameOf(friendId)}...`, [['Cancel', () => endCall('ended', null), 'danger']]);

  const { data, error } = await db.from('calls').insert({ caller: me.id, callee: friendId }).select().single();
  if (error) {
    console.error(error);
    resetCall('Could not start the call.');
    return;
  }
  if (!currentCall) {
    // You hit Cancel before the call was created.
    db.from('calls').update({ status: 'ended' }).eq('id', data.id).then(() => {});
    return;
  }
  currentCall.id = data.id;
  currentCall.room = data.id;
  startRinging(false);
  ringTimer = setTimeout(() => {
    if (currentCall && currentCall.id === data.id && currentCall.status === 'ringing') {
      endCall('missed', `${nameOf(friendId)} didn't answer.`);
    }
  }, RING_SECONDS * 1000);
}

// ---------- Getting a call ----------
function onCallInsert(c) {
  if (c.callee !== me.id || c.status !== 'ringing') return;
  if (Date.now() - new Date(c.created_at).getTime() > RING_SECONDS * 1000) return;

  if (currentCall) {
    // Already busy on another call.
    db.from('calls').update({ status: 'declined' }).eq('id', c.id).then(() => {});
    return;
  }

  currentCall = { id: c.id, otherId: c.caller, role: 'callee', status: 'ringing', room: c.room || c.id, group: c.group_id || null };
  ensureProfile(c.caller);
  loadLiveKit().catch(() => {}); // get it ready while it rings
  updateCallButton();
  showIncoming(c.caller, !!c.room, c.group_id);
  startRinging(true);
  ringTimer = setTimeout(() => {
    if (currentCall && currentCall.id === c.id && currentCall.status === 'ringing') {
      resetCall(`Missed call from ${nameOf(c.caller)}.`);
    }
  }, RING_SECONDS * 1000);
}

function onCallUpdate(c) {
  if (invites.has(c.id)) { onInviteUpdate(c); return; }
  if (!currentCall || c.id !== currentCall.id) return;

  if (c.status === 'accepted' && currentCall.role === 'caller' && currentCall.status === 'ringing') {
    currentCall.status = 'accepted';
    stopRinging();
    joinRoom();
    return;
  }

  if (['declined', 'ended', 'missed'].includes(c.status)) {
    // Once you're in, you stay until you hang up or everyone else leaves.
    if (room && currentCall.status === 'accepted') return;
    const other = nameOf(currentCall.otherId);
    let msg = 'Call ended.';
    if (c.status === 'declined' && currentCall.role === 'caller') msg = `${other} can't talk right now.`;
    if (currentCall.status === 'ringing' && currentCall.role === 'callee') msg = `Missed call from ${other}.`;
    resetCall(msg);
  }
}

async function acceptCall() {
  if (!currentCall) return;
  const call = currentCall;
  hideIncoming();
  stopRinging();
  const { error } = await db.from('calls').update({ status: 'accepted' }).eq('id', call.id);
  if (currentCall !== call) return;
  if (error) { console.error(error); resetCall('Could not answer the call.'); return; }
  call.status = 'accepted';
  joinRoom();
}

function declineCall() {
  if (!currentCall) return;
  const id = currentCall.id;
  resetCall(null);
  db.from('calls').update({ status: 'declined' }).eq('id', id).then(() => {});
}

// ---------- The audio connection ----------
async function joinRoom() {
  const call = currentCall;
  showCallBar(`Connecting to ${callTitle(call)}...`, [['Hang up', () => endCall('ended', null), 'danger']]);

  const body = call.id ? { call_id: call.id } : { group_id: call.group };
  const { data, error } = await db.functions.invoke('livekit-token', { body });
  if (currentCall !== call) return;
  if (error || !data || !data.token) {
    console.error(error || data);
    endCall('ended', 'Could not connect the call.');
    return;
  }

  try { await loadLiveKit(); } catch (e) {
    console.error(e);
    if (currentCall === call) endCall('ended', 'Could not connect the call.');
    return;
  }
  if (currentCall !== call) return;
  const RoomEvent = LivekitClient.RoomEvent;
  const v = voicePrefs();
  const r = new LivekitClient.Room({
    // Your microphone, speakers and noise settings from Settings > Voice.
    audioCaptureDefaults: {
      deviceId: v.mic || undefined,
      echoCancellation: v.noise, noiseSuppression: v.noise, autoGainControl: v.noise,
    },
    audioOutput: v.speaker ? { deviceId: v.speaker } : undefined,
    // Plays voices through a volume control that can go above 100%.
    webAudioMix: true,
    // Always send and receive full quality (calls are small).
    adaptiveStream: false,
    dynacast: false,
  });
  room = r;

  r.on(RoomEvent.TrackSubscribed, (track, pub, p) => {
    if (track.kind === 'audio') {
      const el = track.attach();
      el.classList.add('call-audio');
      document.body.appendChild(el);
      applyCallVolume();
    } else if (track.kind === 'video') {
      showRemoteScreen(track, p.identity);
    }
  });
  r.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach().forEach((el) => el.remove());
    if (track.kind === 'video' && remoteScreen && remoteScreen.track === track) {
      hideRemoteScreen();
      showAnyScreen();
    }
  });
  r.on(RoomEvent.LocalTrackUnpublished, (pub) => {
    if (pub.source === LivekitClient.Track.Source.ScreenShare) {
      sharing = false;
      stopShareStats();
      if (typeof bgUpdatePaused === 'function') bgUpdatePaused();
      renderStage();
      if (renderCallBar) renderCallBar();
    }
  });
  // Keep the call tiles up to date: who's talking, muted, deafened or sharing.
  r.on(RoomEvent.ActiveSpeakersChanged, (speakers) => showSpeaking(speakers));
  [RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
    RoomEvent.LocalTrackPublished].forEach((ev) => r.on(ev, renderStage));
  r.on(RoomEvent.ParticipantConnected, (p) => {
    invites.forEach((v, id) => { if (v.friendId === p.identity) { clearTimeout(v.timer); invites.delete(id); } });
    ensureProfile(p.identity);
    renderStage();
    sendMyState();
    applyCallVolume();
    applyViewerLimit();
  });
  r.on(RoomEvent.ParticipantAttributesChanged, (changed, p) => {
    renderStage();
    // Someone asked for a lower quality stream to save data.
    if (p && p !== r.localParticipant && ('view_' + me.id) in changed) applyViewerLimit();
  });
  r.on(RoomEvent.ParticipantDisconnected, () => {
    if (currentCall !== call) return;
    // The call ends when the last other person leaves.
    if (r.remoteParticipants.size === 0 && !invites.size) endCall('ended', null);
    else { renderStage(); applyViewerLimit(); }
  });
  r.on(RoomEvent.Disconnected, () => {
    if (currentCall === call) resetCall('Call ended.');
  });

  try {
    await r.connect(data.url, data.token);
    if (currentCall !== call) { r.disconnect(); return; }
    micMuted = false;
    deafened = false;
    await r.localParticipant.setMicrophoneEnabled(true);
    r.remoteParticipants.forEach((p) => ensureProfile(p.identity));
    sendMyState();
  } catch (e) {
    console.error(e);
    endCall('ended', micProblem(e));
    return;
  }
  if (currentCall === call) {
    showInCall(call);
    // You started the group's call: ring everyone else in the group.
    if (call.ringOthers) ringGroup(call);
  }
}

function callTitle(call) {
  if (call.group) {
    const g = typeof groupById === 'function' ? groupById(call.group) : null;
    return g ? g.name : 'the group';
  }
  return nameOf(call.otherId);
}

// ---------- Group chat calls ----------
// Every group has its own voice room. Pressing Call joins it. If nobody is
// there yet, everyone else in the group gets rung.
async function startGroupCall(gid) {
  if (currentCall || !gid) return;
  const call = { id: null, otherId: null, role: 'caller', status: 'accepted', room: null, group: gid, ringOthers: false };
  currentCall = call;
  updateCallButton();
  loadLiveKit().catch(() => {});
  showCallBar(`Connecting to ${callTitle(call)}...`, [['Hang up', () => endCall('ended', null), 'danger']]);
  const { data } = await db.functions.invoke('livekit-token', { body: { group_id: gid, peek: true } });
  if (currentCall !== call) return;
  call.ringOthers = !(data && data.count > 0);
  joinRoom();
}

function ringGroup(call) {
  const g = typeof groupById === 'function' ? groupById(call.group) : null;
  if (!g) return;
  g.members.filter((id) => id !== me.id && !callPeer(id)).forEach((id) => inviteToCall(id, true));
}

function micProblem(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError') return 'Microphone is blocked. In Windows Settings, go to Privacy & security, then Microphone, and allow desktop apps.';
  if (n === 'NotFoundError') return 'No microphone found. Plug one in and try again.';
  return 'Could not connect the call.';
}

function showInCall(call) {
  const started = Date.now();
  const render = () => {
    if (currentCall !== call) return;
    const s = Math.floor((Date.now() - started) / 1000);
    const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const buttons = [[micMuted ? 'Unmute' : 'Mute', () => setMuted(!micMuted), micMuted ? 'warn' : '']];
    buttons.push([deafened ? 'Undeafen' : 'Deafen', toggleDeafen, deafened ? 'warn' : '']);
    buttons.push(sharing ? ['Stop sharing', stopShare, 'warn'] : ['Share screen', openSharePicker, '']);
    buttons.push(['Add', (e) => openAddMenu(e.currentTarget), '']);
    if (remoteScreen && screenHidden) buttons.push(['Show screen', showScreenAgain, '']);
    buttons.push(['Hang up', () => endCall('ended', null), 'danger']);
    const what = sharing ? `Sharing your screen${shareStats ? ': ' + shareStats : ''}` : 'Voice connected';
    showCallBar(`${what}  ${time}`, buttons, true);
  };
  renderCallBar = render;
  $('call-stage').classList.remove('hidden');
  renderStage();
  render();
  callClock = setInterval(render, 1000);
}

// ---------- Mute and deafen ----------
async function setMuted(m) {
  if (!room) return;
  // Unmuting while deafened turns sound back on too, like Discord.
  if (!m && deafened) { deafened = false; applyCallVolume(); }
  micMuted = m;
  sendMyState();
  renderStage();
  if (renderCallBar) renderCallBar();
  try { await room.localParticipant.setMicrophoneEnabled(!m); } catch (e) { console.error(e); }
}

async function toggleDeafen() {
  if (!room) return;
  if (!deafened) {
    mutedBeforeDeafen = micMuted;
    deafened = true;
    micMuted = true;
  } else {
    deafened = false;
    micMuted = mutedBeforeDeafen;
  }
  applyCallVolume();
  sendMyState();
  renderStage();
  if (renderCallBar) renderCallBar();
  try { await room.localParticipant.setMicrophoneEnabled(!micMuted); } catch (e) { console.error(e); }
}

// Lets your friend's tile show that you're deafened, and what stream quality you want from them.
function sendMyState() {
  if (!room || !currentCall) return;
  // view_<id> is the stream quality you want from that person when they share.
  const attrs = { deafened: deafened ? 'true' : 'false' };
  room.remoteParticipants.forEach((p) => { attrs['view_' + p.identity] = viewQuality(p.identity); });
  room.localParticipant.setAttributes(attrs).catch((e) => console.warn('Could not send call status', e));
}

// ---------- Ending ----------
function endCall(status, msg) {
  if (!currentCall) return;
  const id = currentCall.id;
  // In a group call, leaving doesn't end it for the others.
  const othersStay = !!(room && room.remoteParticipants.size > 0);
  cancelInvites();
  resetCall(msg === undefined ? 'Call ended.' : msg);
  if (id && !othersStay) db.from('calls').update({ status }).eq('id', id).then(() => {});
}

function resetCall(msg) {
  stopRinging();
  clearTimeout(ringTimer);
  clearInterval(callClock);
  hideIncoming();
  currentCall = null;
  renderCallBar = null;
  cancelInvites();
  micMuted = false;
  deafened = false;
  shareQ = null;
  hideUserMenu();
  $('call-stage').classList.add('hidden');
  $('tiles').innerHTML = '';
  $('stage-controls').innerHTML = '';
  sharing = false;
  stopShareStats();
  if (typeof bgUpdatePaused === 'function') bgUpdatePaused();
  closeSharePicker();
  hideRemoteScreen();
  if (room) { const r = room; room = null; r.disconnect(); }
  document.querySelectorAll('.call-audio').forEach((el) => el.remove());
  updateCallButton();
  trimMemory();
  if (msg) {
    showCallBar(msg, []);
    setTimeout(() => { if (!currentCall) hideCallBar(); }, 3500);
  } else {
    hideCallBar();
  }
}

// ---------- Sharing your screen ----------
async function openSharePicker() {
  if (!room || sharing) return;
  if (!window.screenPicker) { showCallBar('Screen sharing needs the desktop app.', []); return; }
  pickerSources = await window.screenPicker.list();
  pickedSourceId = null;

  const grid = $('share-sources');
  grid.innerHTML = '';
  pickerSources.forEach((s) => {
    const tile = document.createElement('button');
    tile.className = 'source-tile';
    const img = document.createElement('img');
    img.src = s.thumb;
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = s.isScreen && s.width ? `${s.name} (${s.width} x ${s.height})` : s.name;
    tile.append(img, label);
    tile.addEventListener('click', () => pickSource(s.id));
    tile.dataset.id = s.id;
    grid.appendChild(tile);
  });

  const first = pickerSources.find((s) => s.isScreen) || pickerSources[0];
  if (first) pickSource(first.id);
  $('share-picker').classList.remove('hidden');
}

function pickSource(id) {
  pickedSourceId = id;
  document.querySelectorAll('.source-tile').forEach((t) => t.classList.toggle('selected', t.dataset.id === id));
  const src = pickerSources.find((s) => s.id === id);

  // Offer only the qualities this screen can actually do.
  const sel = $('share-quality');
  const keep = sel.value;
  sel.innerHTML = '';
  let best = null;
  Object.entries(QUALITY).forEach(([key, q]) => {
    const tooBig = src && src.isScreen && src.width && (src.width < q.w || src.height < q.h);
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = tooBig ? `${q.label} (your screen is smaller)` : q.label;
    opt.disabled = !!tooBig;
    sel.appendChild(opt);
    if (!tooBig && q.fps === 30) best = key;
  });
  sel.value = keep && !sel.querySelector(`option[value="${keep}"]`).disabled ? keep : (best || '1080p30');
  updateShareNote();
  $('share-go').disabled = false;
}

function updateShareNote() {
  const q = QUALITY[$('share-quality').value];
  if (!q) return;
  const gbPerHour = (q.bitrate * 3600) / 8 / 1e9;
  const mbps = q.bitrate / 1e6;
  $('share-note').textContent =
    `Uses about ${gbPerHour.toFixed(1)} GB per hour of the 50 GB free each month, ` +
    `and needs about ${mbps} Mbps of upload speed.`;
}

function closeSharePicker() {
  $('share-picker').classList.add('hidden');
}

async function startShare() {
  const q = QUALITY[$('share-quality').value];
  const src = pickerSources.find((s) => s.id === pickedSourceId);
  closeSharePicker();
  if (!room || !q || !src) return;

  // Never ask for more pixels than the screen has.
  let w = q.w, h = q.h;
  if (src.isScreen && src.width) { w = Math.min(w, src.width); h = Math.min(h, src.height); }

  await window.screenPicker.choose(src.id);
  try {
    await room.localParticipant.setScreenShareEnabled(
      true,
      { audio: false, resolution: { width: w, height: h, frameRate: q.fps }, contentHint: q.hint },
      {
        videoCodec: 'h264', // most PCs have a graphics chip that speeds up H.264, which matters at 4K
        simulcast: false,
        screenShareEncoding: { maxBitrate: q.bitrate, maxFramerate: q.fps },
        degradationPreference: q.hint === 'motion' ? 'maintain-framerate' : 'maintain-resolution',
      },
    );
    sharing = true;
    shareQ = q;
    if (typeof bgUpdatePaused === 'function') bgUpdatePaused(); // frees the graphics card for the stream
    startShareStats();
    applyViewerLimit();
  } catch (e) {
    console.error(e);
    sharing = false;
  }
  renderStage();
  if (renderCallBar) renderCallBar();
}

async function stopShare() {
  if (room) {
    try { await room.localParticipant.setScreenShareEnabled(false); } catch (e) { console.error(e); }
  }
  sharing = false;
  stopShareStats();
  renderStage();
  if (renderCallBar) renderCallBar();
  if (typeof bgUpdatePaused === 'function') bgUpdatePaused();
}

// Reads what the encoder is really sending, e.g. "3840 x 2160, 30 fps, graphics card".
function startShareStats() {
  stopShareStats();
  shareStatsTimer = setInterval(async () => {
    if (!room || !sharing) return;
    const pub = [...room.localParticipant.trackPublications.values()]
      .find((p) => p.source === LivekitClient.Track.Source.ScreenShare);
    const sender = pub && pub.track && pub.track.sender;
    if (!sender) return;
    let out = null;
    (await sender.getStats()).forEach((s) => { if (s.type === 'outbound-rtp') out = s; });
    if (!out || !out.frameWidth) return;
    const impl = out.encoderImplementation || '';
    const hw = /MediaFoundation|NVENC|QuickSync|AMF|VideoToolbox|Hardware|D3D|ExternalEncoder/i.test(impl);
    const sw = /OpenH264|libvpx|libaom|SimulcastEncoderAdapter \(libvpx/i.test(impl);
    const who = hw ? ', graphics card' : sw ? ', processor' : '';
    const why = out.qualityLimitationReason && out.qualityLimitationReason !== 'none'
      ? ` (held back by ${out.qualityLimitationReason === 'cpu' ? 'computer speed' : 'internet speed'})` : '';
    shareStats = `${out.frameWidth} x ${out.frameHeight}, ${Math.round(out.framesPerSecond || 0)} fps${who}${why}`;
    if (renderCallBar) renderCallBar();
  }, 2000);
}

function stopShareStats() {
  clearInterval(shareStatsTimer);
  shareStatsTimer = null;
  shareStats = '';
}

// ---------- Watching your friend's screen ----------
function showRemoteScreen(track, who) {
  hideRemoteScreen();
  const el = track.attach();
  el.muted = true;
  el.autoplay = true;
  el.playsInline = true;
  $('screen-video').appendChild(el);
  remoteScreen = { track, el, who };
  screenHidden = false;
  $('screen-label').textContent = `${nameOf(who)}'s screen`;
  $('screen-view').classList.remove('hidden');

  // Show the real resolution and frame rate you're receiving.
  let lastFrames = 0;
  screenStatsTimer = setInterval(() => {
    const q = el.getVideoPlaybackQuality ? el.getVideoPlaybackQuality() : null;
    const frames = q ? q.totalVideoFrames : 0;
    const fps = lastFrames ? frames - lastFrames : 0;
    lastFrames = frames;
    if (el.videoWidth) $('screen-stats').textContent = `${el.videoWidth} x ${el.videoHeight}${fps ? `, ${fps} fps` : ''}`;
  }, 1000);
  if (renderCallBar) renderCallBar();
}

function hideRemoteScreen() {
  clearInterval(screenStatsTimer);
  screenStatsTimer = null;
  if (remoteScreen) {
    remoteScreen.el.remove();
    remoteScreen = null;
  }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('screen-view').classList.add('hidden');
  $('screen-stats').textContent = '';
  if (renderCallBar) renderCallBar();
}

// When one person stops sharing, switch to anyone else who still is.
function showAnyScreen() {
  if (!room || remoteScreen) return;
  for (const p of room.remoteParticipants.values()) {
    const pub = p.getTrackPublication(LivekitClient.Track.Source.ScreenShare);
    if (pub && pub.track) { showRemoteScreen(pub.track, p.identity); return; }
  }
}

function showScreenAgain() {
  screenHidden = false;
  $('screen-view').classList.remove('hidden');
  if (renderCallBar) renderCallBar();
}

$('screen-hide').addEventListener('click', () => {
  screenHidden = true;
  $('screen-view').classList.add('hidden');
  if (renderCallBar) renderCallBar();
});
$('screen-full').addEventListener('click', () => $('screen-video').requestFullscreen().catch(() => {}));
$('screen-video').addEventListener('dblclick', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('screen-video').requestFullscreen().catch(() => {});
});
$('share-cancel').addEventListener('click', closeSharePicker);
$('share-go').addEventListener('click', startShare);
$('share-quality').addEventListener('change', updateShareNote);

// ---------- Ringing sound (made in code, no sound file needed) ----------
function startRinging(incoming) {
  // Do not disturb: calls still show up, but don't make a sound.
  if (incoming && typeof myStatus !== 'undefined' && myStatus === 'dnd') return;
  stopRinging();
  try {
    ringAudio = new AudioContext();
  } catch (e) { return; }
  // Ring through the speakers chosen in Settings.
  const speaker = voicePrefs().speaker;
  if (speaker && ringAudio.setSinkId) ringAudio.setSinkId(speaker).catch(() => {});
  const beep = (freq, at, len) => {
    const o = ringAudio.createOscillator();
    const g = ringAudio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ringAudio.currentTime + at);
    g.gain.exponentialRampToValueAtTime(incoming ? 0.25 : 0.08, ringAudio.currentTime + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ringAudio.currentTime + at + len);
    o.connect(g).connect(ringAudio.destination);
    o.start(ringAudio.currentTime + at);
    o.stop(ringAudio.currentTime + at + len + 0.05);
  };
  const ring = () => {
    if (!ringAudio) return;
    if (incoming) { beep(880, 0, 0.35); beep(660, 0.45, 0.35); }
    else { beep(440, 0, 0.8); }
  };
  ring();
  ringInterval = setInterval(ring, incoming ? 2000 : 3000);
}

function stopRinging() {
  clearInterval(ringInterval);
  ringInterval = null;
  if (ringAudio) { ringAudio.close().catch(() => {}); ringAudio = null; }
}

// ---------- Screen pieces ----------
const BAR_ICONS = {
  'Mute': 'i-mic', 'Unmute': 'i-mic-off', 'Share screen': 'i-monitor', 'Stop sharing': 'i-monitor',
  'Show screen': 'i-expand', 'Hang up': 'i-phone-off', 'Cancel': 'i-x',
  'Deafen': 'i-headphones', 'Undeafen': 'i-headphones-off', 'Add': 'i-user-plus',
};

function iconEl(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#' + id);
  svg.appendChild(use);
  return svg;
}

function showCallBar(text, buttons, live) {
  // During a call the buttons sit under the call tiles. Otherwise they float.
  const docked = live && !$('call-stage').classList.contains('hidden');
  const bar = docked ? $('stage-controls') : $('call-bar');
  if (docked) hideCallBar();
  else $('stage-controls').innerHTML = '';
  bar.innerHTML = '';
  if (live) {
    const dot = document.createElement('span');
    dot.className = 'live';
    bar.appendChild(dot);
  }
  const span = document.createElement('span');
  span.className = 'bar-text';
  span.textContent = text;
  span.title = text;
  bar.appendChild(span);
  buttons.forEach(([label, fn, kind]) => {
    const b = document.createElement('button');
    if (BAR_ICONS[label]) b.appendChild(iconEl(BAR_ICONS[label]));
    const t = document.createElement('span');
    t.textContent = label;
    b.appendChild(t);
    if (kind) b.classList.add(kind);
    b.addEventListener('click', fn);
    bar.appendChild(b);
  });
  if (!docked) bar.classList.remove('hidden');
}

function hideCallBar() {
  $('call-bar').classList.add('hidden');
}

function showIncoming(callerId, added, groupId) {
  $('incoming-name').textContent = nameOf(callerId);
  const g = groupId && typeof groupById === 'function' ? groupById(groupId) : null;
  $('incoming-what').textContent = groupId ? `is calling ${g ? g.name : 'your group'}` : added ? 'is adding you to a call' : 'is calling you';
  paintAvatar($('incoming-avatar'), callerId);
  $('incoming').classList.remove('hidden');
}

function hideIncoming() {
  $('incoming').classList.add('hidden');
}

function updateCallButton() {
  const b = $('call-button');
  if (b) b.disabled = !!currentCall;
}

$('incoming-accept').addEventListener('click', acceptCall);
$('incoming-decline').addEventListener('click', declineCall);
$('call-button').addEventListener('click', () => {
  if (typeof activeGroupId !== 'undefined' && activeGroupId) startGroupCall(activeGroupId);
  else if (activeFriendId) startCall(activeFriendId);
});

// ---------- Per-friend volume, mute and stream quality ----------
// All saved on this computer and used every time you call that friend.
function friendVolume(id) {
  return Number(savedSetting('fc-vol-' + id, '100'));
}

// "Mute for me": you stop hearing them, they don't know.
function mutedForMe(id) {
  return savedSetting('fc-mute-' + id, '') === 'on';
}

// How much of your friend's screen share you want: 'full', '720' or '480'.
const VIEW_LEVELS = [
  ['full', 'Full quality'],
  ['720', '720p (less data)'],
  ['480', '480p (least data)'],
];
function viewQuality(id) {
  return savedSetting('fc-view-' + id, 'full');
}

// How loud your friend plays: their own slider times the overall volume in Settings.
function applyCallVolume() {
  if (!room || !currentCall) return;
  const all = voicePrefs().volume / 100;
  room.remoteParticipants.forEach((p) => {
    const id = p.identity;
    p.setVolume(deafened || mutedForMe(id) ? 0 : (friendVolume(id) / 100) * all);
  });
}

// When you're sharing and everyone watching asked for less, send a smaller picture.
// If anyone wants full quality, everyone gets full quality.
async function applyViewerLimit() {
  if (!room || !sharing || !shareQ) return;
  let want = 0;
  for (const p of room.remoteParticipants.values()) {
    const v = Number(p.attributes && p.attributes['view_' + me.id]) || 0;
    if (!v) { want = 0; break; }
    want = Math.max(want, v);
  }
  const pub = [...room.localParticipant.trackPublications.values()]
    .find((p) => p.source === LivekitClient.Track.Source.ScreenShare);
  const sender = pub && pub.track && pub.track.sender;
  if (!sender) return;
  const height = (pub.track.mediaStreamTrack.getSettings().height) || shareQ.h;
  const scale = want && height > want ? height / want : 1;
  const params = sender.getParameters();
  if (!params.encodings || !params.encodings.length) return;
  params.encodings[0].scaleResolutionDownBy = scale;
  params.encodings[0].maxBitrate = Math.max(800000, Math.round(shareQ.bitrate / (scale * scale)));
  try { await sender.setParameters(params); } catch (e) { console.error(e); }
}

// ---------- Call tiles ----------
function callPeer(id) {
  return room ? room.remoteParticipants.get(id) || null : null;
}

function renderStage() {
  if (!currentCall || !room) return;
  const tiles = $('tiles');
  const people = [{ id: me.id, mine: true, muted: micMuted, deaf: deafened, live: sharing }];
  const peer = (p) => ({
    id: p.identity, mine: false, here: true,
    muted: !p.isMicrophoneEnabled,
    deaf: !!(p.attributes && p.attributes.deafened === 'true'),
    live: !!p.isScreenShareEnabled,
    mutedByMe: mutedForMe(p.identity),
    vol: friendVolume(p.identity),
  });
  room.remoteParticipants.forEach((p) => people.push(peer(p)));
  // Still connecting to the person you called.
  if (!room.remoteParticipants.size && !invites.size && currentCall.otherId) people.push({ id: currentCall.otherId, mine: false, here: false, vol: 100 });
  invites.forEach((v) => { if (!callPeer(v.friendId)) people.push({ id: v.friendId, mine: false, here: false, calling: !v.accepted, vol: 100 }); });
  const speaking = new Set([...tiles.querySelectorAll('.tile.speaking')].map((t) => t.dataset.uid));
  tiles.innerHTML = '';
  people.forEach((p) => {
    const t = document.createElement('button');
    t.className = 'tile';
    t.dataset.uid = p.id;
    t.style.setProperty('--h', hueFor(p.id));
    if (speaking.has(p.id)) t.classList.add('speaking');
    if (!p.mine && !p.here) t.classList.add('waiting');
    t.setAttribute('aria-haspopup', 'menu');
    t.setAttribute('aria-label', p.mine ? 'You: mute and deafen' : `${nameFor(p.id)}: volume and options`);

    const av = makeAvatar(p.id, 'tile-av');
    const name = document.createElement('span');
    name.className = 'tile-name';
    name.textContent = p.mine ? `${nameFor(p.id)} (you)` : nameFor(p.id);

    const icons = document.createElement('span');
    icons.className = 'tile-icons';
    const add = (icon, title, cls) => {
      const s = document.createElement('span');
      s.className = 'tile-icon' + (cls ? ' ' + cls : '');
      s.title = title;
      s.appendChild(iconEl(icon));
      icons.appendChild(s);
    };
    if (p.deaf) add('i-headphones-off', p.mine ? 'You are deafened' : 'Deafened', 'red');
    else if (p.muted) add('i-mic-off', p.mine ? 'Your mic is off' : 'Mic off', 'red');
    if (p.mutedByMe) add('i-volume-x', 'Muted for you');
    else if (!p.mine && p.vol !== 100) {
      const v = document.createElement('span');
      v.className = 'tile-vol';
      v.textContent = p.vol + '%';
      v.title = 'Their volume for you';
      icons.appendChild(v);
    }

    t.append(av, name, icons);
    if (p.live) {
      const live = document.createElement('span');
      live.className = 'tile-live';
      live.textContent = 'LIVE';
      t.appendChild(live);
    }
    if (!p.mine && !p.here) {
      const w = document.createElement('span');
      w.className = 'tile-wait muted small';
      w.textContent = p.calling ? 'Calling...' : 'Connecting...';
      t.appendChild(w);
    }
    if (p.calling) {
      t.setAttribute('aria-label', `Calling ${nameFor(p.id)}. Click to cancel.`);
      t.addEventListener('click', () => cancelInvite(p.id));
    } else {
      t.addEventListener('click', () => openUserMenu(p.id, t));
      t.addEventListener('contextmenu', (e) => { e.preventDefault(); openUserMenu(p.id, t); });
    }
    tiles.appendChild(t);
  });
}

// Green ring around whoever is talking.
function showSpeaking(speakers) {
  const ids = new Set((speakers || []).map((s) => s.identity));
  // While you're muted your own ring stays off, even if the mic picks something up.
  if (micMuted && me) ids.delete(me.id);
  document.querySelectorAll('#tiles .tile').forEach((t) => t.classList.toggle('speaking', ids.has(t.dataset.uid)));
}

// ---------- Adding people to a call ----------
// Anyone in the call can add one of their friends. Each person added gets
// their own ringing call row that points at the same room.
function friendsToAdd() {
  // In a group's call, you can ring anyone in the group.
  const g = currentCall && currentCall.group && typeof groupById === 'function' ? groupById(currentCall.group) : null;
  const pool = g ? g.members.filter((id) => id !== me.id)
    : friendships.filter((f) => f.status === 'accepted').map(otherPerson);
  return pool
    .filter((id) => !callPeer(id) && ![...invites.values()].some((v) => v.friendId === id))
    .sort((a, b) => nameFor(a).localeCompare(nameFor(b)));
}

function openAddMenu(anchor) {
  if (!room || !currentCall) return;
  const menu = $('user-menu');
  if (!menu.classList.contains('hidden') && menu.dataset.uid === 'add') { hideUserMenu(); return; }
  menu.innerHTML = '';
  menu.dataset.uid = 'add';
  const head = document.createElement('div');
  head.className = 'menu-head';
  head.textContent = 'Add to call';
  menu.appendChild(head);
  const full = 1 + room.remoteParticipants.size + invites.size >= MAX_IN_CALL;
  const list = friendsToAdd();
  if (full || !list.length) {
    const n = document.createElement('div');
    n.className = 'muted small menu-note';
    n.textContent = full ? `Calls can have up to ${MAX_IN_CALL} people.`
      : currentCall.group ? 'Everyone in the group is already here or being called.' : 'Everyone on your friends list is already here.';
    menu.appendChild(n);
  } else {
    list.forEach((id) => {
      const b = menuButton(null, nameFor(id), () => { hideUserMenu(); inviteToCall(id); });
      b.prepend(makeAvatar(id, 'sm'));
      if (typeof statusDot === 'function') b.appendChild(statusDot(id));
      menu.appendChild(b);
    });
  }
  menuAnchor = anchor;
  menu.classList.remove('hidden');
  placeMenu(menu, anchor);
  const first = menu.querySelector('button');
  if (first) first.focus();
}

// quiet: ringing the whole group, so don't pop up a message for each person who doesn't answer.
async function inviteToCall(friendId, quiet) {
  if (!room || !currentCall || (!currentCall.room && !currentCall.group)) return;
  const call = currentCall;
  const row = call.group ? { caller: me.id, callee: friendId, group_id: call.group } : { caller: me.id, callee: friendId, room: call.room };
  const { data, error } = await db.from('calls').insert(row).select().single();
  if (error) { console.error(error); if (!quiet) toast(`Couldn't add ${nameFor(friendId)}. Try again.`); return; }
  if (currentCall !== call) { db.from('calls').update({ status: 'ended' }).eq('id', data.id).then(() => {}); return; }
  const timer = setTimeout(() => {
    if (!invites.has(data.id)) return;
    invites.delete(data.id);
    db.from('calls').update({ status: 'missed' }).eq('id', data.id).then(() => {});
    if (!quiet) toast(`${nameFor(friendId)} didn't answer.`);
    renderStage();
    endIfAlone();
  }, RING_SECONDS * 1000);
  invites.set(data.id, { friendId, timer, quiet: !!quiet });
  renderStage();
}

function onInviteUpdate(c) {
  const inv = invites.get(c.id);
  if (c.status === 'ringing') return;
  clearTimeout(inv.timer);
  if (c.status === 'accepted') {
    // They answered. Keep their tile until they connect (or give up after 20 seconds).
    inv.accepted = true;
    inv.timer = setTimeout(() => { invites.delete(c.id); renderStage(); endIfAlone(); }, 20000);
    renderStage();
    return;
  }
  invites.delete(c.id);
  if (c.status === 'declined' && !inv.quiet) toast(`${nameFor(inv.friendId)} can't talk right now.`);
  renderStage();
  endIfAlone();
}

// Nobody else is here and nobody is being called, so the call is over.
function endIfAlone() {
  if (room && currentCall && currentCall.status === 'accepted' && !room.remoteParticipants.size && !invites.size) {
    setTimeout(() => { if (room && !room.remoteParticipants.size && !invites.size) endCall('ended', null); }, 1500);
  }
}

function cancelInvite(friendId) {
  invites.forEach((v, id) => {
    if (v.friendId !== friendId) return;
    clearTimeout(v.timer);
    invites.delete(id);
    db.from('calls').update({ status: 'ended' }).eq('id', id).then(() => {});
  });
  renderStage();
  endIfAlone();
}

function cancelInvites() {
  invites.forEach((v, id) => {
    clearTimeout(v.timer);
    if (!v.accepted) db.from('calls').update({ status: 'ended' }).eq('id', id).then(() => {});
  });
  invites.clear();
}

// People in a group call may not be on your friends list, so load their name and picture.
async function ensureProfile(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id || '') || profiles[id] || (me && id === me.id)) return;
  const { data } = await db.from('profiles').select(PROFILE_COLS).eq('id', id).maybeSingle();
  if (data) { rememberProfile(data); renderStage(); }
}
