import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceChat } from '../src/game/voice.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };

// ---------- LiveKit 가짜 (실제 SDK 의 쓰는 부분만) ----------
const RoomEvent = {
  TrackPublished: 'trackPublished', TrackSubscribed: 'trackSubscribed', TrackUnsubscribed: 'trackUnsubscribed',
  TrackSubscriptionFailed: 'trackSubscriptionFailed', ParticipantDisconnected: 'participantDisconnected',
  ActiveSpeakersChanged: 'activeSpeakersChanged', Reconnecting: 'reconnecting', SignalReconnecting: 'signalReconnecting',
  Reconnected: 'reconnected', Disconnected: 'disconnected', MediaDevicesError: 'mediaDevicesError',
  MediaDevicesChanged: 'mediaDevicesChanged', AudioPlaybackStatusChanged: 'audioPlaybackChanged',
};

class Emitter {
  constructor() { this.handlers = new Map(); }
  on(ev, fn) { if (!this.handlers.has(ev)) this.handlers.set(ev, new Set()); this.handlers.get(ev).add(fn); return this; }
  off(ev, fn) { this.handlers.get(ev)?.delete(fn); return this; }
  emit(ev, ...a) { for (const fn of [...(this.handlers.get(ev) || [])]) fn(...a); }
  count() { let n = 0; for (const s of this.handlers.values()) n += s.size; return n; }
}

function fakeSdk({ micError = null, connectError = null } = {}) {
  const log = { rooms: [], tracks: [], created: 0 };
  class LocalTrack extends Emitter {
    constructor() { super(); this.kind = 'audio'; this.isMuted = false; this.stopped = false; this.mediaStreamTrack = { enabled: true }; this.ops = []; }
    async mute() { this.isMuted = true; this.mediaStreamTrack.enabled = false; this.ops.push('mute'); return this; }
    async unmute() { this.isMuted = false; this.mediaStreamTrack.enabled = true; this.ops.push('unmute'); return this; }
    stop() { this.stopped = true; this.mediaStreamTrack.enabled = false; }
  }
  class RemoteAudio {
    constructor(id) { this.kind = 'audio'; this.id = id; this.els = []; }
    attach() { const el = { tag: 'audio', removed: false, remove() { this.removed = true; } }; this.els.push(el); return el; }
    detach() { const els = this.els; this.els = []; return els; }
  }
  class Publication {
    constructor(p) { this.p = p; this.subscribed = false; this.calls = []; }
    setSubscribed(v) { this.calls.push(v); this.subscribed = v; }
  }
  class Remote {
    constructor(identity) { this.identity = identity; this.pub = new Publication(this); this.volume = 1; this.volumes = []; }
    getTrackPublication(src) { return src === 'microphone' ? this.pub : undefined; }
    setVolume(v) { this.volume = v; this.volumes.push(v); }
  }
  class Room extends Emitter {
    constructor(opts) {
      super(); this.opts = opts; this.remoteParticipants = new Map(); this.canPlaybackAudio = true;
      this.localParticipant = { identity: 'player:me', published: [], publishTrack: async (t, o) => { this.localParticipant.published.push({ t, o }); } };
      this.disconnected = false; this.connectArgs = null; this.switched = [];
      log.rooms.push(this);
    }
    async connect(url, token, opts) { this.connectArgs = { url, token, opts }; if (connectError) throw connectError; }
    disconnect() { this.disconnected = true; }
    async startAudio() { this.canPlaybackAudio = true; }
    async switchActiveDevice(kind, id) { this.switched.push([kind, id]); return true; }
    static async getLocalDevices() { return [{ deviceId: 'default', label: '' }, { deviceId: 'usb-1', label: 'USB Mic' }]; }
    // 테스트 도우미: 주민이 마이크를 올림
    join(identity) { const p = new Remote(identity); this.remoteParticipants.set(identity, p); this.emit(RoomEvent.TrackPublished, p.pub, p); return p; }
    subscribe(p) { const t = new RemoteAudio(p.identity); this.emit(RoomEvent.TrackSubscribed, t, p.pub, p); return t; }
    leave(p) { this.remoteParticipants.delete(p.identity); this.emit(RoomEvent.ParticipantDisconnected, p); }
  }
  const sdk = {
    Room, RoomEvent,
    Track: { Source: { Microphone: 'microphone' } },
    TrackEvent: { Ended: 'ended' },
    DisconnectReason: { DUPLICATE_IDENTITY: 2, CLIENT_INITIATED: 1 },
    MediaDeviceFailure: { getFailure: (e) => (e?.name === 'NotAllowedError' ? 'PermissionDenied' : e?.name === 'NotFoundError' ? 'NotFound' : undefined) },
    async createLocalAudioTrack(opts) { log.created++; log.lastOpts = opts; if (micError) throw micError; const t = new LocalTrack(); log.tracks.push(t); return t; },
  };
  return { sdk, log };
}

function fakeEnv() {
  const listeners = new Emitter();
  const docListeners = new Emitter();
  const timers = new Map(); let seq = 0;
  const body = { children: [], appendChild(el) { this.children.push(el); } };
  const document = {
    visibilityState: 'visible', focus: true, body,
    hasFocus() { return this.focus; },
    createElement() { const el = { children: [], hidden: false, appendChild(c) { this.children.push(c); }, remove() { body.children = body.children.filter((x) => x !== el); } }; return el; },
    addEventListener: (ev, fn) => docListeners.on(ev, fn), removeEventListener: (ev, fn) => docListeners.off(ev, fn),
  };
  return {
    document,
    addEventListener: (ev, fn) => listeners.on(ev, fn), removeEventListener: (ev, fn) => listeners.off(ev, fn),
    setInterval: (fn) => { timers.set(++seq, fn); return seq; }, clearInterval: (id) => { timers.delete(id); },
    fire: (ev) => listeners.emit(ev), fireDoc: (ev) => docListeners.emit(ev),
    runTimers: () => { for (const fn of timers.values()) fn(); },
    counts: () => ({ win: listeners.count(), doc: docListeners.count(), timers: timers.size, body: body.children.length }),
  };
}

function setup(opts = {}) {
  const { sdk, log } = fakeSdk(opts);
  const env = fakeEnv();
  const world = { mode: 'world', place: 'world', local: { x: 0, z: 0 }, remotes: [], chatOpen: false, dialog: null, phone: null };
  const states = [];
  let tokens = 0;
  const voice = new VoiceChat({
    fetchToken: async () => { tokens++; if (opts.tokenError) throw opts.tokenError; return { serverUrl: 'wss://voice.test', participantToken: 'jwt' }; },
    snapshot: () => world,
    publish: (s) => states.push(s),
    onMutedChange: opts.onMutedChange,
    loadSdk: async () => sdk,
    env,
  });
  return { voice, sdk, log, env, world, states, last: () => states[states.length - 1], tokens: () => tokens };
}

test('nothing is loaded, fetched or prompted before the user enables voice', async () => {
  let loaded = 0;
  const env = fakeEnv();
  const voice = new VoiceChat({ fetchToken: async () => { throw new Error('should not fetch'); }, snapshot: () => null, loadSdk: async () => { loaded++; }, env });
  voice.setPushToTalk(true); voice.updateSpatial({}); voice.setPushToTalk(false);
  await flush();
  assert.equal(loaded, 0);
  assert.deepEqual(env.counts(), { win: 0, doc: 0, timers: 0, body: 0 });
  voice.dispose();
});

test('enable → token → connect(autoSubscribe:false) → muted mic publish; B opens only while held', async () => {
  const { voice, log, states, last } = setup();
  await voice.enable();
  const room = log.rooms[0], track = log.tracks[0];
  assert.equal(room.connectArgs.opts.autoSubscribe, false);
  assert.equal(room.connectArgs.url, 'wss://voice.test');
  assert.equal(room.localParticipant.published.length, 1);
  assert.equal(room.localParticipant.published[0].o.source, 'microphone');
  assert.equal(track.isMuted, true, 'published muted');
  assert.equal(last().status, 'listening');
  assert.ok(states.some((s) => s.status === 'connecting'));

  voice.setPushToTalk(true); await flush();
  assert.equal(track.isMuted, false);
  assert.equal(last().status, 'talking');
  voice.setPushToTalk(false);
  assert.equal(track.mediaStreamTrack.enabled, false, 'closed synchronously');
  await flush();
  assert.equal(track.isMuted, true);
  assert.equal(last().status, 'listening');
  voice.dispose();
});

test('a quick press-release never leaves the mic open', async () => {
  const { voice, log } = setup();
  await voice.enable();
  const track = log.tracks[0];
  for (let i = 0; i < 10; i++) { voice.setPushToTalk(true); voice.setPushToTalk(false); }
  await flush();
  assert.equal(track.isMuted, true);
  assert.equal(track.mediaStreamTrack.enabled, false);
  voice.dispose();
});

test('blur, hidden tab, chat, dialog, phone and leaving the island all mute immediately (fail-closed)', async () => {
  const { voice, log, env, world } = setup();
  await voice.enable();
  const track = log.tracks[0];
  const hold = async () => { voice.setPushToTalk(true); await flush(); assert.equal(track.isMuted, false, 'opened'); };

  await hold(); env.fire('blur'); assert.equal(track.mediaStreamTrack.enabled, false); await flush(); assert.equal(track.isMuted, true);
  await hold(); env.document.visibilityState = 'hidden'; env.fireDoc('visibilitychange'); await flush(); assert.equal(track.isMuted, true);
  env.document.visibilityState = 'visible';
  for (const patch of [{ chatOpen: true }, { dialog: { name: 'npc' } }, { phone: { app: null } }, { mode: 'interior', place: 'shop:cafe' }, { place: 'train' }]) {
    await hold();
    Object.assign(world, patch); voice.refreshGate(); await flush();
    assert.equal(track.isMuted, true, JSON.stringify(patch));
    Object.assign(world, { chatOpen: false, dialog: null, phone: null, mode: 'world', place: 'world' });
    voice.refreshGate(); await flush();
    assert.equal(track.isMuted, true, 'stays closed until B is pressed again');
  }
  // 막힌 상태에서 누르면 안 열림
  world.chatOpen = true; voice.setPushToTalk(true); await flush(); assert.equal(track.isMuted, true);
  voice.dispose();
});

test('mic permission denied: listens only, no repeated prompt, B does nothing', async () => {
  const err = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
  const { voice, log, last } = setup({ micError: err });
  await voice.enable();
  assert.equal(log.created, 1);
  assert.equal(last().status, 'listening');
  assert.equal(last().mic, 'denied');
  assert.equal(log.rooms[0].localParticipant.published.length, 0);
  voice.setPushToTalk(true); await flush();
  assert.equal(last().talking, false);
  for (let i = 0; i < 5; i++) { voice.tick(); voice.setPushToTalk(true); voice.setPushToTalk(false); }
  await flush();
  assert.equal(log.created, 1, 'no repeated permission prompt');
  voice.dispose();
});

test('guest / disabled server: token failure ends as failed without opening the mic', async () => {
  const { voice, log, last, tokens } = setup({ tokenError: Object.assign(new Error('x'), { status: 401, code: 'AUTH_REQUIRED' }) });
  await voice.enable();
  assert.equal(log.created, 0);
  assert.equal(log.rooms.length, 0);
  assert.equal(last().status, 'failed');
  assert.match(last().error, /로그인/);
  // 실패한 뒤 다시 켜기를 누르면 다시 시도한다 (실패 상태가 켜기를 막지 않음)
  assert.equal(voice.active, false);
  await voice.enable();
  assert.equal(tokens(), 2);
  voice.disable();
  assert.equal(last().status, 'off');
  assert.equal(last().error, null);
  const off = setup({ tokenError: Object.assign(new Error('x'), { status: 503, code: 'VOICE_DISABLED' }) });
  await off.voice.enable();
  assert.match(off.last().error, /꺼져/);
});

test('connect failure cleans up everything and reports 연결 실패', async () => {
  const { voice, log, env, last } = setup({ connectError: new Error('ICE failed 10.0.0.1') });
  await voice.enable();
  assert.equal(last().status, 'failed');
  assert.ok(!last().error.includes('10.0.0.1'));
  assert.equal(log.tracks[0].stopped, true);
  assert.deepEqual(env.counts(), { win: 0, doc: 0, timers: 0, body: 0 });
  assert.equal(log.rooms[0].count(), 0);
});

test('proximity: 4/10/18/22/24m volume and subscription with one setSubscribed per real change', async () => {
  const { voice, log, world } = setup();
  await voice.enable();
  const room = log.rooms[0];
  const a = room.join('player:a');
  const at = (d) => { world.remotes = [{ vk: 'player:a', x: d, z: 0, place: 'world' }]; voice.updateSpatial(world); };
  at(30); assert.deepEqual(a.pub.calls, [], 'already unsubscribed: no call');
  at(22); assert.deepEqual(a.pub.calls, [true]);
  room.subscribe(a);
  at(4); assert.equal(a.volume, 1);
  at(10); assert.ok(a.volume > 0.5 && a.volume < 0.7);
  at(18); assert.equal(a.volume, 0);
  at(23); assert.deepEqual(a.pub.calls, [true], 'kept by hysteresis');
  at(24); assert.deepEqual(a.pub.calls, [true, false]);
  voice.dispose();
});

test('21.5 <-> 22.5m boundary round trips 20 times: no subscribe churn', async () => {
  const { voice, log, world } = setup();
  await voice.enable();
  const a = log.rooms[0].join('player:a');
  for (let i = 0; i < 20; i++) {
    for (const d of [21.5, 22.5]) { world.remotes = [{ vk: 'player:a', x: d, z: 0, place: 'world' }]; voice.updateSpatial(world); }
  }
  assert.deepEqual(a.pub.calls, [true]);
  voice.dispose();
});

test('world → shop → world: mic closes, remote unsubscribed, then re-subscribed on return', async () => {
  const { voice, log, world } = setup();
  await voice.enable();
  const room = log.rooms[0], track = log.tracks[0];
  const a = room.join('player:a');
  world.remotes = [{ vk: 'player:a', x: 3, z: 0, place: 'world' }];
  voice.updateSpatial(world);
  voice.setPushToTalk(true); await flush(); assert.equal(track.isMuted, false);

  Object.assign(world, { mode: 'interior', place: 'shop:cafe' }); voice.updateSpatial(world); await flush();
  assert.equal(track.isMuted, true);
  assert.equal(a.pub.subscribed, false);
  Object.assign(world, { mode: 'world', place: 'world' }); voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, true);

  // 상대가 가게에 들어감 → 바로 해제, 나오면 다시
  world.remotes = [{ vk: 'player:a', x: 3, z: 0, place: 'shop:bakery' }]; voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, false); assert.equal(a.volume, 0);
  world.remotes = [{ vk: 'player:a', x: 3, z: 0, place: 'world' }]; voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, true); assert.equal(a.volume, 1);
  voice.dispose();
});

test('stable identity: same-name residents stay separate, reconnected resident id keeps the same voice', async () => {
  const { voice, log, world } = setup();
  await voice.enable();
  const room = log.rooms[0];
  const a = room.join('player:a'), b = room.join('player:b');
  world.remotes = [{ id: 'r1', vk: 'player:a', name: '같은이름', x: 2, z: 0, place: 'world' }, { id: 'r2', vk: 'player:b', name: '같은이름', x: 40, z: 0, place: 'world' }];
  voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, true); assert.equal(b.pub.subscribed, false);
  // 섬 WebSocket 이 끊겼다 다시 붙음: 잠깐 목록이 비었다가 새 resident id 로
  world.remotes = []; voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, false);
  world.remotes = [{ id: 'r7', vk: 'player:a', name: '같은이름', x: 2, z: 0, place: 'world' }]; voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, true);
  const t1 = room.subscribe(a), t2 = room.subscribe(a); // 중복 구독 이벤트가 와도 <audio> 는 하나
  assert.equal(voice.counts().audio, 1);
  assert.equal(t1.els.length, 0); assert.equal(t2.els.length, 1);
  voice.dispose();
});

test('LiveKit reconnect re-applies subscriptions without duplicating audio', async () => {
  const { voice, log, world, last } = setup();
  await voice.enable();
  const room = log.rooms[0];
  const a = room.join('player:a');
  world.remotes = [{ vk: 'player:a', x: 2, z: 0, place: 'world' }];
  voice.updateSpatial(world); room.subscribe(a);
  voice.setPushToTalk(true); await flush();
  room.emit('reconnecting');
  assert.equal(last().status, 'reconnecting');
  assert.equal(log.tracks[0].mediaStreamTrack.enabled, false, 'mic closed while reconnecting');
  room.emit('reconnected');
  assert.equal(last().status, 'listening');
  assert.equal(a.pub.calls.filter(Boolean).length, 2, 're-sent after reconnect');
  room.subscribe(a);
  assert.equal(voice.counts().audio, 1);
  voice.dispose();
});

test('individually muted resident: speaking indicator still shows but sound is 0 and not subscribed', async () => {
  const saved = [];
  const { voice, log, world, last } = setup({ onMutedChange: (l) => saved.push(l) });
  await voice.enable();
  const room = log.rooms[0];
  const a = room.join('player:a');
  world.remotes = [{ vk: 'player:a', x: 2, z: 0, place: 'world' }];
  voice.updateSpatial(world); room.subscribe(a);
  voice.setParticipantMuted('player:a', true);
  assert.equal(a.pub.subscribed, false);
  assert.equal(a.volume, 0);
  room.emit('activeSpeakersChanged', [a, room.localParticipant]);
  assert.deepEqual(last().speaking, ['player:a']);
  assert.deepEqual(last().muted, ['player:a']);
  assert.deepEqual(saved, [['player:a']]);
  voice.setParticipantMuted('player:a', false);
  voice.updateSpatial(world);
  assert.equal(a.pub.subscribed, true);
  assert.equal(a.volume, 1);
  voice.dispose();
});

test('remote leave/rejoin 20 times returns audio elements and listeners to baseline', async () => {
  const { voice, log, world } = setup();
  await voice.enable();
  const room = log.rooms[0];
  const base = { ...voice.counts(), roomHandlers: room.count() };
  for (let i = 0; i < 20; i++) {
    const p = room.join('player:x');
    world.remotes = [{ vk: 'player:x', x: 1, z: 0, place: 'world' }];
    voice.updateSpatial(world);
    const t = room.subscribe(p);
    assert.equal(voice.counts().audio, 1);
    room.leave(p);
    assert.equal(t.els.length, 0);
  }
  assert.equal(voice.counts().audio, base.audio);
  assert.equal(room.count(), base.roomHandlers);
  voice.dispose();
});

test('disable: mic stopped, room left, timer/listeners/audio/DOM all cleaned; enable again works', async () => {
  const { voice, log, env, world, last } = setup();
  await voice.enable();
  const room = log.rooms[0], track = log.tracks[0];
  const a = room.join('player:a');
  world.remotes = [{ vk: 'player:a', x: 2, z: 0, place: 'world' }];
  env.runTimers();
  const t = room.subscribe(a);
  assert.equal(env.counts().timers, 1);
  assert.ok(env.counts().win > 0 && env.counts().doc > 0 && env.counts().body === 1);
  voice.disable();
  assert.equal(track.stopped, true);
  assert.equal(room.disconnected, true);
  assert.equal(room.count(), 0);
  assert.equal(track.count(), 0);
  assert.equal(t.els.length, 0);
  assert.deepEqual(env.counts(), { win: 0, doc: 0, timers: 0, body: 0 });
  assert.deepEqual(voice.counts(), { audio: 0, roomListeners: 0, envListeners: 0, trackListeners: 0, timer: 0, subCalls: 0 });
  assert.equal(last().status, 'off');

  await voice.enable();
  assert.equal(log.rooms.length, 2);
  assert.equal(last().status, 'listening');
  voice.dispose();
  assert.deepEqual(env.counts(), { win: 0, doc: 0, timers: 0, body: 0 });
});

test('disable while connecting cancels the in-flight enable without leaking', async () => {
  const { sdk, log } = fakeSdk();
  const env = fakeEnv();
  let release;
  const voice = new VoiceChat({ fetchToken: () => new Promise((r) => { release = r; }), snapshot: () => null, loadSdk: async () => sdk, env });
  const p = voice.enable();
  voice.disable();
  release({ serverUrl: 'wss://x', participantToken: 't' });
  await p; await flush();
  assert.equal(log.rooms.length, 0);
  assert.equal(log.created, 0);
  assert.deepEqual(env.counts(), { win: 0, doc: 0, timers: 0, body: 0 });
});

test('server-side disconnect (duplicate identity) and device loss are reported', async () => {
  const { voice, log, last } = setup();
  await voice.enable();
  log.tracks[0].emit('ended');
  assert.equal(last().mic, 'nodevice');
  log.rooms[0].emit('disconnected', 2);
  assert.equal(last().status, 'failed');
  assert.match(last().error, /다른 창/);
  assert.equal(log.tracks[0].stopped, true);
});

test('autoplay blocked is surfaced and cleared by startAudio; device switch uses the SDK', async () => {
  const { voice, log, last } = setup();
  await voice.enable();
  const room = log.rooms[0];
  room.canPlaybackAudio = false; room.emit('audioPlaybackChanged', false);
  assert.equal(last().blocked, true);
  await voice.startAudio();
  assert.equal(last().blocked, false);
  await flush();
  assert.deepEqual(last().devices.map((d) => d.id), ['default', 'usb-1']);
  await voice.setInputDevice('usb-1');
  assert.deepEqual(room.switched.at(-1), ['audioinput', 'usb-1']);
  assert.equal(last().device, 'usb-1');
  voice.dispose();
});
