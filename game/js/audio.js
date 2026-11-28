// Sound: every effect is synthesised here from oscillators and noise, so the game ships no audio files.
window.SF = window.SF || {};
SF.audio = (function () {
  let ctx = null;
  let master = null;
  let noise = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 0.5);
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      // A seeded noise table: the game never calls Math.random, even for sound.
      let s = 12345;
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        data[i] = (s / 4294967296) * 2 - 1;
      }
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function tone(freq, dur, type, gainValue, slideTo) {
    const c = ensure();
    if (!c || c.state === 'suspended') return;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, c.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), c.currentTime + dur);
    gain.gain.setValueAtTime(gainValue || 0.5, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    osc.connect(gain).connect(master);
    osc.start();
    osc.stop(c.currentTime + dur + 0.02);
  }

  function burst(dur, freq, gainValue, type) {
    const c = ensure();
    if (!c || c.state === 'suspended') return;
    const src = c.createBufferSource();
    src.buffer = noise;
    const filter = c.createBiquadFilter();
    filter.type = type || 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.1;
    const gain = c.createGain();
    gain.gain.setValueAtTime(gainValue || 0.4, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(filter).connect(gain).connect(master);
    src.start();
    src.stop(c.currentTime + dur + 0.02);
  }

  function play(name) {
    if (!ensure()) return;
    switch (name) {
      case 'mine': burst(0.11, 620, 0.5); tone(150, 0.09, 'square', 0.12); break;
      case 'break': burst(0.22, 380, 0.6); tone(110, 0.16, 'sawtooth', 0.15, 70); break;
      case 'place': burst(0.1, 900, 0.28); tone(280, 0.1, 'triangle', 0.28, 200); break;
      case 'step': burst(0.07, 240, 0.16); break;
      case 'jump': tone(320, 0.13, 'sine', 0.28, 480); break;
      case 'flip': tone(180, 0.55, 'sine', 0.34, 900); tone(270, 0.5, 'triangle', 0.16, 1200); break;
      case 'shard': tone(660, 0.18, 'sine', 0.4, 990); setTimeout(() => tone(990, 0.22, 'sine', 0.32, 1320), 90); break;
      case 'treasure': tone(420, 0.16, 'triangle', 0.3, 620); break;
      case 'hurt': tone(240, 0.4, 'sawtooth', 0.36, 70); burst(0.35, 200, 0.3, 'lowpass'); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.5, 'sine', 0.3), i * 130)); break;
      case 'start': [392, 523, 659].forEach((f, i) => setTimeout(() => tone(f, 0.28, 'triangle', 0.26), i * 110)); break;
      default: break;
    }
  }

  function resume() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }

  return { play, resume };
})();
