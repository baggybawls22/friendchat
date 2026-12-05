// Voice gate for FriendChat's voice isolation. After the AI filter has done its
// work, a little hiss can be left between words. This turns the mic down to a
// whisper when nobody is talking and opens instantly when you speak. It runs in
// the audio engine, so it keeps working when the app is minimized.
class VoiceGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.env = 0;        // how loud the mic is right now
    this.gain = 1;
    this.hold = 0;       // samples left before closing after you stop talking
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!input || !input[0]) return true;
    const sr = sampleRate;
    const threshold = 0.006;                     // about -44 dB, below any real voice after the filter
    const floor = 0.1;                           // closed = 20 dB quieter, not silent, so it never sounds cut off
    const holdLen = 0.28 * sr;                   // keeps open through short pauses between words
    const envFall = Math.exp(-1 / (0.03 * sr));
    const openK = 1 - Math.exp(-1 / (0.003 * sr));   // opens in a few milliseconds
    const closeK = 1 - Math.exp(-1 / (0.12 * sr));   // fades down gently
    const ch0 = input[0];
    for (let i = 0; i < ch0.length; i++) {
      const a = Math.abs(ch0[i]);
      this.env = a > this.env ? a : this.env * envFall;
      if (this.env > threshold) this.hold = holdLen;
      else if (this.hold > 0) this.hold--;
      const target = this.hold > 0 ? 1 : floor;
      this.gain += (target - this.gain) * (target > this.gain ? openK : closeK);
      for (let c = 0; c < output.length; c++) {
        const src = input[c] || ch0;
        output[c][i] = src[i] * this.gain;
      }
    }
    return true;
  }
}
registerProcessor('fc-voice-gate', VoiceGate);
