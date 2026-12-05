// Voice isolation: removes background noise (fans, keyboards, traffic, TV)
// from your microphone before anyone hears it.
//   off      no cleanup at all
//   basic    the cleanup built into Windows audio
//   strong   RNNoise, a small AI model trained on voices. Light on your computer.
//   max      GTCRN, a newer AI model that removes more noise. Uses more of your computer.
//   best     Krisp, the noise cancellation Discord has used, included with our
//            LiveKit plan. Only runs in calls; if it can't start, Maximum takes over.
// Strong and Maximum also cut low rumble (under 80 Hz) before the AI listens, and
// turn the mic down to a whisper between words to hide any hiss that's left.
// The filter files are only loaded the first time a call or mic test needs them.

const VOICE_MODES = ['off', 'basic', 'strong', 'max', 'best'];

function voiceMode() {
  const m = savedSetting('fc-voice-iso', '');
  if (VOICE_MODES.includes(m)) return m;
  return savedSetting('fc-noise', 'on') === 'off' ? 'off' : 'best';
}

// What to ask Windows for. With an AI filter on, Windows' own noise cleanup is
// turned off so the two don't fight, but echo cancellation and level stay on.
function voiceConstraints(mode, micId) {
  const on = mode !== 'off';
  return {
    deviceId: micId || undefined,
    echoCancellation: on,
    autoGainControl: on,
    noiseSuppression: mode === 'basic',
  };
}

let voiceFilterLoad = null;
function loadVoiceFilter() {
  if (window.VoiceFilter) return Promise.resolve();
  if (!voiceFilterLoad) {
    voiceFilterLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'voicefilter.js';
      s.onload = () => resolve();
      s.onerror = () => { voiceFilterLoad = null; reject(new Error('Voice filter did not load')); };
      document.head.appendChild(s);
    });
  }
  return voiceFilterLoad;
}

const wasmCopy = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

// Builds the filter for an audio context running at 48 kHz.
async function makeFilterNode(ctx, mode) {
  if (mode === 'best') mode = 'max';      // Krisp only runs in calls; tests and previews use Maximum
  await loadVoiceFilter();
  const VF = window.VoiceFilter;
  if (mode === 'max') {
    await ctx.audioWorklet.addModule('gtcrn-worklet.js');
    return new VF.GtcrnWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasmCopy(VF.gtcrnWasm) });
  }
  await ctx.audioWorklet.addModule('rnnoise-worklet.js');
  return new VF.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasmCopy(VF.rnnoiseWasm) });
}

// Low rumble out, then the AI filter, then the gate. Returns [first node, last node, the AI node].
async function makeVoiceChain(ctx, mode) {
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.7;
  const node = await makeFilterNode(ctx, mode);
  await ctx.audioWorklet.addModule('gate-worklet.js');
  const gate = new AudioWorkletNode(ctx, 'fc-voice-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  // Maximum takes a little volume off your voice along with the noise; give it back.
  const makeup = ctx.createGain();
  makeup.gain.value = mode === 'max' || mode === 'best' ? 1.6 : 1;
  hp.connect(node).connect(makeup).connect(gate);
  return [hp, gate, node];
}

// A LiveKit track processor: takes your raw mic and hands back the cleaned one.
function makeVoiceProcessor(mode) {
  let ctx = null, src = null, node = null, dest = null, first = null, last = null;
  const teardown = () => {
    try { src && src.disconnect(); } catch {}
    try { first && first.disconnect(); } catch {}
    try { last && last.disconnect(); } catch {}
    try { node && node.disconnect(); } catch {}
    try { node && node.destroy && node.destroy(); } catch {}
    if (ctx) ctx.close().catch(() => {});
    ctx = src = node = dest = first = last = null;
  };
  const build = async (opts) => {
    teardown();
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    [first, last, node] = await makeVoiceChain(ctx, mode);
    src = ctx.createMediaStreamSource(new MediaStream([opts.track]));
    dest = ctx.createMediaStreamDestination();
    src.connect(first);
    last.connect(dest);
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    proc.processedTrack = dest.stream.getAudioTracks()[0];
  };
  const proc = {
    name: 'friendchat-voice-' + mode,
    processedTrack: undefined,
    init: build,
    restart: build,
    destroy: async () => { teardown(); proc.processedTrack = undefined; },
  };
  return proc;
}

let sharedVoiceCtx = null;
function voiceTrackContext() {
  if (!sharedVoiceCtx || sharedVoiceCtx.state === 'closed') sharedVoiceCtx = new AudioContext({ latencyHint: 'interactive' });
  return sharedVoiceCtx;
}

// Puts the right filter on your mic in a call. Falls back to Basic if the
// filter can't run on this computer.
async function applyVoiceFilter(r) {
  if (!r) return;
  const pub = r.localParticipant.getTrackPublication(LivekitClient.Track.Source.Microphone);
  const track = pub && pub.track;
  if (!track) return;
  const mode = voiceMode();
  window.voiceFilterInUse = mode;
  try {
    if (mode === 'best' && await useKrisp(track)) return;
    if (mode === 'strong' || mode === 'max' || mode === 'best') {
      // LiveKit needs an audio context on the track before a filter can attach.
      if (!track.audioContext && track.setAudioContext) track.setAudioContext(voiceTrackContext());
      await track.setProcessor(makeVoiceProcessor(mode === 'best' ? 'max' : mode));
      window.voiceFilterInUse = mode === 'best' ? 'max' : mode;
    } else if (track.getProcessor && track.getProcessor()) {
      await track.stopProcessor();
    }
  } catch (e) {
    console.error(e);
    try { await track.stopProcessor(); } catch {}
    try { await track.restartTrack(voiceConstraints('basic', voicePrefs().mic)); } catch {}
    toast("Voice isolation couldn't start on this computer, so Basic is being used.");
  }
}

// ---------- Krisp ----------
let krispLoad = null;
function loadKrisp() {
  if (window['LiveKit Noise Filter']) return Promise.resolve();
  if (!krispLoad) {
    krispLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'krisp.js';
      s.onload = () => resolve();
      s.onerror = () => { krispLoad = null; reject(new Error('Krisp did not load')); };
      document.head.appendChild(s);
    });
  }
  return krispLoad;
}

// Puts Krisp on the call's mic. Returns false (so Maximum is used instead) if this
// computer can't run it or LiveKit doesn't switch it on within a few seconds.
async function useKrisp(track) {
  try {
    await loadKrisp();
    const K = window['LiveKit Noise Filter'];
    if (!K || !K.isKrispNoiseFilterSupported()) return false;
    if (!track.audioContext && track.setAudioContext) track.setAudioContext(voiceTrackContext());
    const proc = K.KrispNoiseFilter({ quality: 'high' });
    await track.setProcessor(proc);
    for (let i = 0; i < 30 && !proc.isEnabled(); i++) await new Promise((r) => setTimeout(r, 100));
    if (proc.isEnabled()) { window.voiceFilterInUse = 'krisp'; return true; }
    await track.stopProcessor();
  } catch (e) {
    console.error('Krisp could not start:', e);
    try { await track.stopProcessor(); } catch {}
  }
  return false;
}
