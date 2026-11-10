import { FPS_SFX } from './sfx-registry.js';

const BASE = '/fps-assets/audio/v1/';
const MAX_VOICES = 32;
const MAX_PENDING = 48;
const finitePoint = point => point && [point.x, point.y, point.z].every(Number.isFinite);

export function spatialMix(position, listener, local = false) {
  if (local || !finitePoint(position) || !finitePoint(listener)) return { gain: local ? 1 : .35, pan: 0 };
  const dx = position.x - listener.x, dy = position.y - listener.y, dz = position.z - listener.z;
  const distance = Math.hypot(dx, dy, dz);
  return { gain: distance >= 60 ? 0 : 1 / (1 + (distance / 8) ** 2),
    pan: distance < .01 ? 0 : Math.max(-1, Math.min(1, (dx * Math.cos(listener.yaw || 0) - dz * Math.sin(listener.yaw || 0)) / distance)) };
}

export class SfxPlayer {
  constructor(context, { fetcher = (...args) => fetch(...args), now = () => performance.now() } = {}) {
    this.context = context;
    this.fetcher = fetcher;
    this.now = now;
    this.buffers = new Map();
    this.loading = new Map();
    this.variants = new Map();
    this.voices = new Set();
    this.pending = new Set();
    this.loops = new Map();
    this.listener = null;
    this.disposed = false;
    this.master = context.createGain();
    this.master.gain.value = .8;
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = .003;
    this.limiter.release.value = .15;
    this.master.connect(this.limiter).connect(context.destination);
  }

  load(clip) {
    if (this.disposed) return Promise.resolve(null);
    if (this.buffers.has(clip.file)) return Promise.resolve(this.buffers.get(clip.file));
    if (!this.loading.has(clip.file)) {
      const request = this.fetcher(BASE + clip.file).then(response => {
        if (!response.ok) throw new Error('SFX request failed');
        return response.arrayBuffer();
      }).then(bytes => this.context.decodeAudioData(bytes)).then(buffer => {
        if (!this.disposed) this.buffers.set(clip.file, buffer);
        return buffer;
      }).catch(() => null).finally(() => this.loading.delete(clip.file));
      this.loading.set(clip.file, request);
    }
    return this.loading.get(clip.file);
  }

  async preload(weaponId = 'rifle') {
    const preferred = new Set([weaponId, 'shared']);
    const clips = [...preferred, ...Object.keys(FPS_SFX).filter(id => !preferred.has(id))]
      .flatMap(id => Object.values(FPS_SFX[id] || {}).flat());
    let cursor = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (!this.disposed && cursor < clips.length) await this.load(clips[cursor++]);
    }));
  }

  play(weaponId, action, options = {}) {
    const clips = FPS_SFX[weaponId]?.[action];
    if (this.disposed || this.context.state !== 'running' || !clips?.length) return null;
    if (options.loopKey && this.loops.has(options.loopKey)) return this.loops.get(options.loopKey);
    const key = `${weaponId}:${action}`, index = this.variants.get(key) || 0;
    this.variants.set(key, index + 1);
    const clip = clips[index % clips.length];
    const voice = { clip, options: { ...options }, cancelled: false, source: null, requested: this.now() };
    if (options.loopKey) this.loops.set(options.loopKey, voice);
    while (this.pending.size >= MAX_PENDING) this.stopVoice(this.pending.values().next().value);
    this.pending.add(voice);
    const start = buffer => {
      this.pending.delete(voice);
      if (!buffer || voice.cancelled || this.disposed || this.context.state !== 'running' || this.now() - voice.requested > (options.ttl ?? 350)) {
        this.stopVoice(voice); return;
      }
      while (this.voices.size >= MAX_VOICES) {
        const oldest = [...this.voices].find(item => !item.options.loopKey) || this.voices.values().next().value;
        this.stopVoice(oldest, false);
      }
      const source = this.context.createBufferSource(), gain = this.context.createGain(), pan = this.context.createStereoPanner();
      Object.assign(voice, { source, gain, pan });
      source.buffer = buffer;
      source.loop = clip.loop;
      if (source.loop) { source.loopStart = 0; source.loopEnd = clip.duration; }
      source.connect(gain).connect(pan).connect(this.master);
      this.voices.add(voice);
      this.mix(voice, true);
      source.onended = () => this.release(voice);
      source.start();
    };
    if (this.buffers.has(clip.file)) start(this.buffers.get(clip.file));
    else void this.load(clip).then(start);
    return voice;
  }

  mix(voice, starting = false) {
    if (!voice.gain) return;
    const mix = spatialMix(voice.options.position, this.listener, voice.options.local);
    const gain = mix.gain * (voice.options.gain ?? 1), now = this.context.currentTime;
    if (starting && voice.clip.loop) {
      voice.gain.gain.setValueAtTime(0, now);
      voice.gain.gain.linearRampToValueAtTime(gain, now + .025);
    } else voice.gain.gain.setTargetAtTime(gain, now, .015);
    voice.pan.pan.setTargetAtTime(mix.pan, now, .015);
  }

  setListener(listener) {
    this.listener = listener;
    for (const voice of this.voices) this.mix(voice);
  }

  moveLoop(key, position) {
    const voice = this.loops.get(key);
    if (voice) { voice.options.position = position; this.mix(voice); }
  }

  release(voice) {
    this.voices.delete(voice);
    this.pending.delete(voice);
    if (voice.options.loopKey && this.loops.get(voice.options.loopKey) === voice) this.loops.delete(voice.options.loopKey);
    voice.source?.disconnect(); voice.gain?.disconnect(); voice.pan?.disconnect();
  }

  stopVoice(voice, fade = true) {
    if (!voice) return;
    if (voice.cancelled) {
      if (!fade && voice.source) { voice.source.stop(); this.release(voice); }
      return;
    }
    voice.cancelled = true;
    this.pending.delete(voice);
    if (this.loops.get(voice.options.loopKey) === voice) this.loops.delete(voice.options.loopKey);
    if (!voice.source) return;
    if (fade) {
      const now = this.context.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
      voice.gain.gain.linearRampToValueAtTime(0, now + .025);
      voice.source.stop(now + .03);
    } else { voice.source.stop(); this.release(voice); }
  }

  stop(match = () => true, fade = true) {
    for (const voice of new Set([...this.voices, ...this.pending])) if (match(voice.options)) this.stopVoice(voice, fade);
  }

  dispose() {
    this.disposed = true;
    this.stop(() => true, false);
    this.master.disconnect(); this.limiter.disconnect();
    this.buffers.clear(); this.loading.clear();
  }

  inspect() { return { voices: this.voices.size, pending: this.pending.size, loops: this.loops.size, decoded: this.buffers.size }; }
}
