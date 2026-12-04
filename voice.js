// Voice isolation: removes background noise (fans, keyboards, traffic, TV)
// from your microphone before anyone hears it. Runs on your own computer.
//   off      no cleanup at all
//   basic    the cleanup built into Windows audio
//   strong   RNNoise, a small AI model trained on voices. Light on your computer.
//   max      GTCRN, a newer AI model that removes more noise. Uses more of your computer.
// The filter files are only loaded the first time a call or mic test needs them.

const VOICE_MODES = ['off', 'basic', 'strong', 'max'];

function voiceMode() {
  const m = savedSetting('fc-voice-iso', '');
  if (VOICE_MODES.includes(m)) return m;
  return savedSetting('fc-noise', 'on') === 'off' ? 'off' : 'strong';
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
  await loadVoiceFilter();
  const VF = window.VoiceFilter;
  if (mode === 'max') {
    await ctx.audioWorklet.addModule('gtcrn-worklet.js');
    return new VF.GtcrnWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasmCopy(VF.gtcrnWasm) });
  }
  await ctx.audioWorklet.addModule('rnnoise-worklet.js');
  return new VF.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasmCopy(VF.rnnoiseWasm) });
}

// A LiveKit track processor: takes your raw mic and hands back the cleaned one.
function makeVoiceProcessor(mode) {
  let ctx = null, src = null, node = null, dest = null;
  const teardown = () => {
    try { src && src.disconnect(); } catch {}
    try { node && node.disconnect(); } catch {}
    try { node && node.destroy && node.destroy(); } catch {}
    if (ctx) ctx.close().catch(() => {});
    ctx = src = node = dest = null;
  };
  const build = async (opts) => {
    teardown();
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    node = await makeFilterNode(ctx, mode);
    src = ctx.createMediaStreamSource(new MediaStream([opts.track]));
    dest = ctx.createMediaStreamDestination();
    src.connect(node).connect(dest);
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
  try {
    if (mode === 'strong' || mode === 'max') {
      // LiveKit needs an audio context on the track before a filter can attach.
      if (!track.audioContext && track.setAudioContext) track.setAudioContext(voiceTrackContext());
      await track.setProcessor(makeVoiceProcessor(mode));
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
