// ============================================================
//  🎙️ 근접 보이스 (LiveKit WebRTC SFU) — 로그인 주민끼리, 섬(world)에서 가까운 사람 목소리만
//  - "보이스 켜기"를 누르기 전에는 SDK 를 받지도, 마이크 권한을 묻지도, 서버에 붙지도 않음
//  - 서버(POST /api/v1/me/voice/token)가 identity(player:<uuid>) · 방 · 권한을 정함. 여기서는 받은 토큰만 씀
//  - 마이크만 올리고 처음엔 음소거. B 를 누르는 동안만 열림 (blur · 숨김 · 채팅 · 대화창 · 폰 · 섬 밖이면 바로 닫힘)
//  - autoSubscribe 끔: 0.25초마다 거리를 보고 22m 안 구독 / 24m 밖 해제, 4~18m 소리 줄임 (voiceRules.js)
//  - SDK 객체 · 마이크 트랙 · <audio> · 타이머 · 이벤트 리스너는 전부 이 클래스가 만들고 이 클래스가 치움
//  - 녹음 · STT · 음성 변조 · 파티 · 전역 음성 없음. 거리 구독은 대역폭 최적화일 뿐 사적 채널이 아님
//  - 토큰 · SDP/ICE · 장치 이름은 로그에 남기지 않음
// ============================================================
import { SPATIAL_TICK_MS, remotePlan, remotesByIdentity, talkAllowed, classifyVoiceError } from './voiceRules.js';

const OFF = Object.freeze({ status: 'off', mic: null, talking: false, devices: [], device: '', speaking: [], blocked: false, error: null });

export class VoiceChat {
  // fetchToken(): { serverUrl, participantToken } · snapshot(): { mode, place, local:{x,z}, remotes:[{vk,x,z,place}], chatOpen, dialog, phone }
  // publish(state): 화면 상태 (직렬화 가능한 값만) · onMutedChange(list): 개별 음소거 목록이 바뀜 (설정 저장)
  // loadSdk · env 는 테스트에서 가짜로 바꿔 끼움
  constructor({ fetchToken, snapshot, publish = () => {}, onMutedChange = () => {}, loadSdk = () => import('livekit-client'), env = globalThis }) {
    this.fetchToken = fetchToken; this.snapshot = snapshot; this.publishFn = publish; this.onMutedChange = onMutedChange;
    this.loadSdk = loadSdk; this.env = env;
    this.gen = 0; this.disposed = false;
    this.muted = new Set();
    this.device = '';
    this.state = { ...OFF, muted: [] };
    this.reset();
    this.emit();
  }

  // 연결 하나에 딸린 것들 (끌 때 전부 비움)
  reset() {
    this.sdk = null; this.room = null; this.track = null; this.connected = false;
    this.ptt = false; this.micOpen = false; this.micOp = Promise.resolve();
    this.roomListeners = []; this.envListeners = []; this.trackListeners = [];
    this.timer = null; this.box = null;
    this.audio = new Map();  // identity → { track, els }
    this.subs = new Map();   // identity → 구독하라고 보낸 값
    this.vols = new Map();   // identity → 마지막으로 준 소리 크기
    this.subCalls = 0;       // setSubscribed 부른 횟수 (경계 churn 테스트)
  }

  // 연결 중이거나 붙어 있음 (꺼짐 · 연결 실패는 다시 켤 수 있음)
  get active() { return this.state.status !== 'off' && this.state.status !== 'failed'; }

  set(patch) { Object.assign(this.state, patch); this.emit(); }
  emit() { this.publishFn({ ...this.state, muted: [...this.muted].sort() }); }

  // ---------- 켜기 · 끄기 ----------
  async enable() {
    if (this.disposed || this.active) return;
    const gen = ++this.gen;
    const stale = () => gen !== this.gen;
    this.set({ ...OFF, status: 'connecting' });
    let sdk, token;
    try {
      [sdk, token] = await Promise.all([this.loadSdk(), this.fetchToken().catch((e) => { throw { tokenError: e }; })]);
    } catch (e) {
      if (stale()) return;
      this.set({ ...OFF, ...(e?.tokenError ? classifyVoiceError(e.tokenError, 'token') : classifyVoiceError(e, 'sdk')) });
      return;
    }
    if (stale()) return;
    this.sdk = sdk;
    this.box = this.makeBox();
    this.listenEnv();

    // 1) 마이크 (권한 묻기는 여기서 처음, 거부돼도 듣기는 계속)
    let micErr = null;
    try {
      const track = await sdk.createLocalAudioTrack({ deviceId: this.device || undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      if (stale()) { track.stop(); return; }
      this.track = track;
      this.watchTrack(track);
      await track.mute(); // 처음엔 음소거로 올림
      if (stale()) return;
    } catch (e) {
      if (stale()) return;
      micErr = classifyVoiceError({ name: e?.name, failure: sdk.MediaDeviceFailure?.getFailure?.(e) }, 'mic');
    }

    // 2) 방 (구독은 거리로 직접)
    const room = new sdk.Room({ adaptiveStream: false, dynacast: false });
    this.room = room;
    this.listenRoom(room);
    try {
      await room.connect(token.serverUrl, token.participantToken, { autoSubscribe: false });
      if (stale()) return;
      this.connected = true;
      if (this.track) await room.localParticipant.publishTrack(this.track, { source: sdk.Track.Source.Microphone });
      if (stale()) return;
    } catch (e) {
      if (stale()) return;
      this.teardown();
      this.set({ ...OFF, ...classifyVoiceError(e, 'connect') });
      return;
    }
    this.set({ status: 'listening', mic: micErr ? micErr.mic : 'ok', error: micErr?.error || null, blocked: !room.canPlaybackAudio });
    this.refreshDevices();
    this.timer = this.env.setInterval(() => this.tick(), SPATIAL_TICK_MS);
    this.tick();
  }

  // 끄기: 마이크 정지 · 방 나가기 · <audio> · 리스너 · 타이머 전부 정리
  disable() {
    this.gen++;
    if (this.room || this.track || this.box || this.timer !== null || this.envListeners.length) this.teardown();
    if (this.state.status !== 'off') this.set({ ...OFF });
  }

  dispose() { this.disable(); this.disposed = true; }

  teardown() {
    const { room, track } = this;
    if (this.timer !== null) this.env.clearInterval(this.timer);
    for (const [target, ev, fn] of this.envListeners) target.removeEventListener(ev, fn);
    if (room) for (const [ev, fn] of this.roomListeners) room.off(ev, fn);
    if (track) for (const [ev, fn] of this.trackListeners) track.off(ev, fn);
    for (const id of [...this.audio.keys()]) this.dropAudio(id);
    this.box?.remove();
    if (track) { if (track.mediaStreamTrack) track.mediaStreamTrack.enabled = false; track.stop(); }
    if (room) { try { room.disconnect(); } catch { /* 이미 끊김 */ } }
    this.reset();
  }

  makeBox() {
    const doc = this.env.document;
    if (!doc?.createElement) return null;
    const box = doc.createElement('div');
    box.id = 'voiceAudio'; box.hidden = true;
    doc.body?.appendChild(box);
    return box;
  }

  on(target, ev, fn) { target.addEventListener(ev, fn); this.envListeners.push([target, ev, fn]); }

  listenEnv() {
    const doc = this.env.document;
    // keyup 을 놓쳐도 창을 떠나면 바로 닫힘
    if (this.env.addEventListener) this.on(this.env, 'blur', () => this.setPushToTalk(false));
    if (doc?.addEventListener) this.on(doc, 'visibilitychange', () => { if (doc.visibilityState === 'hidden') this.setPushToTalk(false); });
  }

  listenRoom(room) {
    const E = this.sdk.RoomEvent;
    const add = (ev, fn) => { room.on(ev, fn); this.roomListeners.push([ev, fn]); };
    add(E.TrackPublished, (pub, p) => { this.subs.delete(p.identity); this.vols.delete(p.identity); this.tick(); });
    add(E.TrackSubscribed, (track, pub, p) => this.attachAudio(track, p));
    add(E.TrackUnsubscribed, (track, pub, p) => { if (this.audio.get(p.identity)?.track === track) this.dropAudio(p.identity); });
    add(E.TrackSubscriptionFailed, (sid, p) => { if (p) this.subs.delete(p.identity); });
    add(E.ParticipantDisconnected, (p) => { this.dropAudio(p.identity); this.subs.delete(p.identity); this.vols.delete(p.identity); this.speaking(this.state.speaking.filter((id) => id !== p.identity)); });
    add(E.ActiveSpeakersChanged, (speakers) => this.speaking(speakers.filter((s) => s !== room.localParticipant).map((s) => s.identity)));
    add(E.Reconnecting, () => { this.closeMic(); this.set({ status: 'reconnecting' }); });
    add(E.SignalReconnecting, () => { this.closeMic(); this.set({ status: 'reconnecting' }); });
    add(E.Reconnected, () => {
      // 다시 붙으면 구독 · 소리를 처음부터 다시 맞춤
      this.subs.clear(); this.vols.clear();
      this.set({ status: 'listening' });
      this.tick();
    });
    add(E.Disconnected, (reason) => {
      if (this.room !== room) return;
      const dup = reason === this.sdk.DisconnectReason?.DUPLICATE_IDENTITY;
      this.gen++;
      this.teardown();
      this.set({ ...OFF, status: 'failed', error: dup ? '다른 창에서 보이스를 켜서 여기는 껐어요' : '보이스 연결이 끊겼어요. 다시 켜 주세요' });
    });
    add(E.MediaDevicesError, (e) => { this.closeMic(); this.set(classifyVoiceError({ name: e?.name, failure: this.sdk.MediaDeviceFailure?.getFailure?.(e) }, 'mic')); });
    add(E.MediaDevicesChanged, () => this.refreshDevices());
    add(E.AudioPlaybackStatusChanged, () => this.set({ blocked: !room.canPlaybackAudio }));
  }

  // 마이크 장치가 빠지면 (USB 뽑음 등) 닫고 듣기만
  watchTrack(track) {
    const ended = this.sdk.TrackEvent?.Ended || 'ended';
    const fn = () => { this.closeMic(); this.set({ mic: 'nodevice', error: '마이크 연결이 끊겼어요. 장치를 다시 고르거나 보이스를 다시 켜 주세요' }); };
    track.on(ended, fn); this.trackListeners.push([ended, fn]);
  }

  speaking(ids) {
    const next = [...new Set(ids)].sort();
    if (next.join() !== this.state.speaking.join()) this.set({ speaking: next });
  }

  // ---------- 원격 소리 ----------
  attachAudio(track, p) {
    if (track.kind !== 'audio' || !this.room) return;
    const id = p.identity, had = this.audio.get(id);
    if (had?.track === track) return;
    if (had) this.dropAudio(id); // identity 하나에 <audio> 하나만
    const el = track.attach();
    this.box?.appendChild(el);
    this.audio.set(id, { track, els: [el] });
    const v = this.vols.get(id);
    if (v !== undefined) p.setVolume(v);
  }

  dropAudio(id) {
    const a = this.audio.get(id);
    if (!a) return;
    const els = a.track.detach?.() || [];
    for (const el of new Set([...els, ...a.els])) el.remove?.();
    this.audio.delete(id);
  }

  // 자동 재생이 막혔을 때 (사용자 클릭 안에서 불러야 함)
  async startAudio() {
    try { await this.room?.startAudio(); } catch { /* 다음 클릭에 다시 */ }
    if (this.room) this.set({ blocked: !this.room.canPlaybackAudio });
  }

  // ---------- 거리 ----------
  tick() { if (this.room) this.updateSpatial(this.snapshot?.() || null); }

  // snap: { mode, place, local:{x,z}, remotes:[{ vk, x, z, place }], chatOpen, dialog, phone }
  updateSpatial(snap) {
    this.last = snap;
    this.applyMic();
    const room = this.room;
    if (!room || !this.connected) return;
    const local = snap?.local ? { x: snap.local.x, z: snap.local.z, place: snap.place } : null;
    const byId = remotesByIdentity(snap?.remotes);
    const MIC = this.sdk.Track.Source.Microphone;
    for (const [id, p] of room.remoteParticipants) {
      const was = this.subs.get(id) ?? false;
      const muted = this.muted.has(id);
      const plan = remotePlan(local, byId.get(id), was, muted);
      const subscribe = plan.subscribe && !muted; // 개별 음소거는 아예 받지 않음 (소리 0 보장)
      const pub = p.getTrackPublication(MIC);
      if (!pub) { this.subs.delete(id); continue; } // 아직 마이크를 안 올린 주민 (TrackPublished 때 다시)
      if ((this.subs.get(id) ?? false) !== subscribe) { // autoSubscribe 를 껐으니 처음은 안 받는 중
        pub.setSubscribed(subscribe);
        this.subCalls++;
        this.subs.set(id, subscribe);
      }
      const vol = subscribe ? plan.volume : 0;
      const before = this.vols.get(id);
      if (before === undefined || Math.abs(before - vol) > 0.01 || (vol === 0) !== (before === 0)) {
        p.setVolume(vol);
        this.vols.set(id, vol);
      }
    }
  }

  // ---------- 말하기 (Push-to-Talk) ----------
  gate() {
    const doc = this.env.document;
    const s = this.last || this.snapshot?.() || null;
    if (!s) return null;
    return { ...s, hidden: doc?.visibilityState === 'hidden', focused: doc?.hasFocus ? doc.hasFocus() : true };
  }

  // B 를 누름(true) · 뗌(false). 막힐 이유가 있으면 무시하고 닫힘
  setPushToTalk(active) {
    this.ptt = !!active;
    if (this.ptt) this.last = this.snapshot?.() || this.last; // 누르는 순간의 상태로 판단
    this.applyMic();
  }

  // 채팅창 · 대화창 · 폰 · 화면 전환 등 화면 상태가 바뀔 때 (엔진이 부름)
  refreshGate() {
    if (!this.track) return;
    this.last = this.snapshot?.() || this.last;
    this.applyMic();
  }

  closeMic() { this.ptt = false; this.applyMic(); }

  applyMic() {
    const track = this.track;
    const allowed = talkAllowed(this.gate());
    if (!allowed) this.ptt = false; // 막히면 다시 눌러야 열림
    const open = !!(this.ptt && allowed && track && this.connected && this.state.mic === 'ok');
    if (open === this.micOpen) return;
    this.micOpen = open;
    // 닫을 때는 기다리지 않고 바로 끊음 (SDK 의 mute 신호는 뒤따라 감)
    if (!open && track?.mediaStreamTrack) track.mediaStreamTrack.enabled = false;
    // 마지막으로 원한 값만 적용 (눌렀다 바로 떼면 unmute 대신 mute)
    this.micOp = this.micOp.then(() => (this.track !== track ? null : this.micOpen ? track.unmute() : track.mute())).catch(() => {});
    if (this.state.status === 'listening' || this.state.status === 'talking') this.set({ status: open ? 'talking' : 'listening', talking: open });
    else this.set({ talking: open });
  }

  // ---------- 장치 · 개별 음소거 ----------
  async refreshDevices() {
    const sdk = this.sdk;
    if (!sdk?.Room?.getLocalDevices) return;
    try {
      const list = await sdk.Room.getLocalDevices('audioinput', false);
      if (this.sdk !== sdk) return;
      const devices = list.filter((d) => d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `마이크 ${i + 1}` }));
      const device = this.device && devices.some((d) => d.id === this.device) ? this.device : '';
      if (this.device && !device && this.room) { this.device = ''; this.room.switchActiveDevice('audioinput', 'default').catch(() => {}); }
      this.set({ devices, device });
    } catch { /* 목록은 다음에 */ }
  }

  async setInputDevice(deviceId) {
    this.device = deviceId || '';
    this.set({ device: this.device });
    if (!this.room || !this.track) return;
    try {
      await this.room.switchActiveDevice('audioinput', this.device || 'default');
      if (this.state.mic !== 'ok') this.set({ mic: 'ok', error: null });
    } catch (e) {
      this.closeMic();
      this.set(classifyVoiceError({ name: e?.name, failure: this.sdk?.MediaDeviceFailure?.getFailure?.(e) }, 'mic'));
    }
  }

  setParticipantMuted(identity, muted) {
    if (!identity) return;
    if (muted === this.muted.has(identity)) return;
    if (muted) this.muted.add(identity); else this.muted.delete(identity);
    this.emit();
    this.onMutedChange([...this.muted].sort());
    this.tick();
  }

  // 로그인 · 로그아웃 때 저장된 목록으로 통째로 바꿈 (저장 알림 없음)
  setMutedList(list) {
    this.muted = new Set(Array.isArray(list) ? list.filter((s) => typeof s === 'string').slice(0, 200) : []);
    this.emit();
    this.tick();
  }

  // 테스트 · 디버그용: 지금 잡고 있는 자원 수
  counts() {
    return { audio: this.audio.size, roomListeners: this.roomListeners.length, envListeners: this.envListeners.length, trackListeners: this.trackListeners.length, timer: this.timer !== null ? 1 : 0, subCalls: this.subCalls };
  }
}
