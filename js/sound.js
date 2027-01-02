// The noise of the drill and of the saw. Made by the browser from simple waves, no recording. Only to hear: nothing else depends on it.
// Drill: a motor and its gear. In the bone it runs slower and rougher, and in the hard cortex more than in the soft bone inside. Saw: a small blade that swings 230 times in a second, with a hiss of metal; in the bone it is deeper and rasps.
// How it sounds in the bone is our own choice, not taken from a recording.
const KEY = 'hto.sound';

/** the waves of one machine. ctx: an AudioContext, or an OfflineAudioContext for the test. Returns { out, load(v, t) }: v = how hard it works, 0 in the air to 1 in hard bone */
export function machineSound(ctx, kind) {
  const out = ctx.createGain(), len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0), gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }; let seed = 7; for (let i = 0; i < len; i++) d[i] = (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }, tone = (type, f, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; }, hiss = to => { const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; n.connect(to); n.start(); return n; };
  const all = kind === 'drill' ? [[tone('sawtooth', 165, filter('lowpass', 1400, 0.8, gain(0.30, out))), 165], [tone('square', 660, filter('bandpass', 1100, 1.2, gain(0.20, out))), 660], [tone('triangle', 1485, gain(0.10, out)), 1485]] : [[tone('sawtooth', 230, filter('bandpass', 900, 0.7, gain(0.42, out))), 230], [tone('square', 460, filter('bandpass', 2300, 1.5, gain(0.16, out))), 460]];
  const beat = gain(0.5, kind === 'drill' ? gain(0.16, out) : gain(0.34, out)); all.push([tone('sine', kind === 'drill' ? 55 : 460, gain(0.5, beat.gain)), kind === 'drill' ? 55 : 460]); hiss(filter('bandpass', kind === 'drill' ? 2600 : 3800, 0.9, beat));          // the hiss swings with the machine
  const rough = gain(0, out), low = filter('bandpass', kind === 'drill' ? 750 : 1300, 0.8, rough), shake = gain(0.6, low); all.push([tone('sawtooth', kind === 'drill' ? 41 : 115, gain(0.4, shake.gain)), kind === 'drill' ? 41 : 115]); hiss(shake);          // the bone
  const slow = kind === 'drill' ? 0.30 : 0.16; return { out, load(v, t = ctx.currentTime) { for (const [o, f] of all) o.frequency.setTargetAtTime(f * (1 - slow * v), t, 0.05); rough.gain.setTargetAtTime(1.1 * v, t, 0.04); } };
}

export class ToolSound {
  constructor() { this.ctx = null; this.kind = null; this.hard = 0; this.next = 0; this.made = {}; try { this.on = localStorage.getItem(KEY) !== 'off'; } catch (e) { this.on = true; } const wake = () => this.wake(); for (const n of ['pointerdown', 'pointerup', 'keydown', 'click']) addEventListener(n, wake, { capture: true, passive: true }); }
  /** a browser plays sound only after a finger or a key has been used on the page */
  wake() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!this.ctx) { const c = this.ctx = new AC(), mix = this.mix = c.createDynamicsCompressor(), vol = c.createGain(); vol.gain.value = 0.55; mix.connect(vol); vol.connect(c.destination); }
    if (this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
  }
  toggle() { this.on = !this.on; try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch (e) { /* ignore */ } if (this.on) this.wake(); else { this.on = true; this.run(null); this.on = false; } }
  /** called for every picture. kind: 'drill', 'saw' or null; hard: 0 in the air, 1 in hard bone */
  run(kind, hard = 0) {
    if (!this.on) kind = null; const c = this.ctx, now = performance.now(); if (!c) { this.kind = kind; return; } if (kind === this.kind && (!kind || now < this.next)) return; this.next = now + 50; const t = c.currentTime;
    if (kind && c.state !== 'running') c.resume?.().catch(() => {});
    if (kind && !this.made[kind]) { const m = this.made[kind] = machineSound(c, kind); m.gain = c.createGain(); m.gain.gain.value = 0; m.out.connect(m.gain); m.gain.connect(this.mix); }
    for (const k in this.made) { const g = this.made[k].gain.gain; if (k !== kind) { if (k === this.kind) { g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.07); } continue; } this.made[k].load(hard, t); g.cancelScheduledValues(t); g.setTargetAtTime(0.8, t, 0.03); g.setTargetAtTime(0, t + 0.5, 0.06); }          // if the page stands still, the noise stops by itself after half a second
    this.kind = kind; this.hard = hard;
  }
}
