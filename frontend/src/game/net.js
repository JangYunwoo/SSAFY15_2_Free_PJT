// ============================================================
//  멀티플레이: 동글서울 하나에 모두 같이 (Spring Boot /ws/island WebSocket)
//  - 들어가면 hello → welcome(먼저 와 있던 주민들 · 최근 채팅 · 서버 시각)
//  - 0.1초마다 내 위치(바뀌었을 때만, 아니면 2초마다 한 번) 보내기
//  - 서버가 0.1초마다 움직인 주민 위치를 모아서 보내 줌 (state)
//  - 끊기면 조금씩 기다렸다가 다시 접속 (같은 주민이 다른 창에서 들어와서 끊긴 경우는 빼고)
//  - 내 차: 위치는 move 의 car 로, 어떤 AI 차인지는 vehicle 로 (서버가 내 차인지 확인한 뒤 모두에게 알림)
//  - 그린 탈것: 소환 선택 API 가 커밋되면 서버가 drawn { id, dv: { id, r } | null } 을 모두에게 보냄 (보낼 것 없음)
//  - 차 색: 저장 API 가 커밋되면 서버가 vehicle-appearance { residentId, vehicleAssetId, app } 를 모두에게 보냄
//  - 협동 건설 퀘스트: coop.* 를 보내고 받음 (coop.js)
//  - 친구 차 같이 타기: ride · ride.req · ride.req.gone · ride.denied 를 받음 (rideAlong.js 가 ride.* 를 보냄)
//  - 접속 안정 (서버 다듬기 S1, docs/designs/server-scale-and-admin.md A장)
//    · 공개 번호는 다시 붙어도 같음 (회원: 서버가 정함 · 손님: welcome 의 rt 를 sessionStorage 에 두었다가 hello 에 실음)
//    · 이 탭에서 한 번 들어온 뒤의 hello 엔 resume:true → 서버가 그 자리에 조용히 이어 붙임 (입장 · 퇴장 알림 없음)
//    · 탭이 숨으면 마지막 자세 후 보내기 멈춤, 3분 넘게 숨어 있으면 {t:away,on:true} (다른 사람에겐 💤)
//      보이면 (자리 비움을 보냈으면) {t:away,on:false} + 자세
//    · 서버 {t:reconnect,in} (배포 전환) → in ms 뒤 조용히 다시 붙음 · 내 "연결이 끊겼어요" 는 3초 넘게 못 붙을 때만
//    · 끊길 때 마지막 자세를 hello 에 실음 (새 프로세스엔 이전 위치가 없음)
//  - 바이너리 v2 (서버 다듬기 S6, 설계 B-2 · B-3 · netWire.js): hello 에 v:2 → 서버 welcome 에 v:2 가 오면
//    state 는 바이너리 프레임(짧은 번호 · 양자화 · 바뀐 칸만)으로 받고, move 도 바이너리(9B)로 보냄. 장소가 바뀐 한 번은 JSON move.
//    welcome 에 v 가 없으면(옛 서버 · 서버 플래그 끔) 예전 JSON 그대로. 이 브라우저만 끄기: localStorage 'seoulisland.proto' = '1'
//  - 보낸 시각 v3 (실시간 동기화 S1, docs/designs/realtime-sync.md A1): hello 에 v:3 → welcome 에 v:3 이면 바이너리 move 끝에 ts 2B.
//    JSON move 에는 늘 ts. ts 는 자세를 읽은 그 순간의 performance.now() (u16). 받는 쪽은 도착 시각 대신 이 시각으로 점을 찍음
//    보내기: 렌더 루프가 매 프레임 pump() → 지난 보내기 뒤 0.1초가 지났으면 보냄 (렌더가 멈추면 setInterval 이 대신)
//  - 순번 v4 (14번 T4): hello 에 v:4 → welcome 에 v:4 이면 바이너리 move 끝에 q 2B. JSON move 에는 늘 q (옛 서버는 무시).
//    q 는 접속마다 1부터 (65535 → 1). 서버가 재전송 · 순서 역전을 버림. 택시 · 지하철 · 다시 태어남 · 실내처럼 정상 순간이동은
//    warp(why) 로 먼저 알림 (서버 이동 판정이 한 번 재지 않음). 서버가 enforce 로 move 를 버리면 pose.fix → on.poseFix
//  - 같은 차 빠른 길 (S2, A2): 내가 탄 차 운전자의 차 자세 rc 를 서버가 tick 없이 바로 보냄 (v3 바이너리 10B · 아니면 JSON) → on.rc
//    운전 중 탭이 숨으면 같은 자세를 한 번 더 보내 동승자 화면이 마지막 속도로 미끄러지지 않게 (속도 0)
// ============================================================
import { chatKey, mergeChat } from './chatLines.js';
import { ui, toast } from './ui.js';
import { gaEvent } from '../lib/ga.js';
import { titlesChanged } from './titleSync.js';
import { randomId } from '../lib/secureCrypto.js';
import { ClockSync, CLOCK_SAMPLES, CLOCK_GAP_MS, CLOCK_EVERY_MS } from './clockSync.js';
import { RideLagStat, STAT_EVERY_MS } from './rideLagStat.js';
import { PROTO_V2, PROTO_V3, PROTO_V4, KIND_RIDE_CAR, StateTable, decodeRideCar, encodeMove, nextSeq, wrapTs } from './netWire.js';
import { FILMING_ENABLED } from './filmingEnabled.js';
import { isFilmingHiddenResident } from './filmingHiddenResident.js';

// 바이너리 v2 를 청할지: 빌드 플래그 VITE_ISLAND_PROTO=1 이면 끔 · 이 브라우저에서만 끄기 localStorage seoulisland.proto=1
function wantV2() {
  if (import.meta.env?.VITE_ISLAND_PROTO === '1') return false;
  try { return localStorage.getItem('seoulisland.proto') !== '1'; } catch { return true; }
}

function socketUrl() {
  const base = import.meta.env.VITE_WS_BASE || import.meta.env.VITE_API_BASE;
  if (base) return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/island`;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/island`;
}

// 손님 통계용 키: 이 브라우저가 처음 만든 무작위 id (IP · 기기 정보와 무관). 저장소가 막혀 있으면 보내지 않음
function guestKey() {
  try {
    let k = localStorage.getItem('seoulisland.guestKey');
    if (!k) { k = crypto.randomUUID(); localStorage.setItem('seoulisland.guestKey', k); }
    return k;
  } catch { return undefined; }
}

// 손님 다시 붙기 표 (서버 서명, 1시간). 탭마다 따로 — sessionStorage
const RT_KEY = 'seoulisland.islandRt';
function resumeToken() { try { return sessionStorage.getItem(RT_KEY) || undefined; } catch { return undefined; } }
function keepResumeToken(rt) { try { if (rt) sessionStorage.setItem(RT_KEY, rt); } catch { /* 저장소 막힘: 다시 붙으면 새 번호 */ } }

const SEND_EVERY = 100, KEEPALIVE = 2000;
// 프레임 경계에 맞춰 보내므로 조금 일찍(1프레임 안)도 허용 → 60fps 에서 6프레임마다 = 평균 0.1초
const SEND_SLACK = 8;
// 열린 채팅창 기록: 서버 welcome 의 최근 공개 채팅(Island.CHAT_KEEP)과 같은 30줄. 31번째가 오면 가장 오래된 줄을 뺀다
export const CHAT_KEEP = 100;
// 내 연결이 끊겼다는 알림 · 주민 목록 비우기는 이만큼 넘게 못 붙을 때만 (설계 A-4)
const LOST_NOTICE_MS = 3000;
// 탭이 이만큼 넘게 숨어 있어야 자리 비움(💤): 자동이동을 기다리며 잠깐 다른 창을 봐도 바로 졸지 않게
export const AWAY_AFTER_MS = 3 * 60 * 1000;

export class IslandNet {
  // hello(): 들어갈 때 보낼 { playerId, name, look, x, z, pl, vehicle, car }
  // pose(): 지금 내 { x, y, z, yaw, a, pl, car } · car = { x, z, h, d } 또는 null
  // on: { welcome, join, leave, state, chat, emote, look, vehicle, denied }
  constructor({ hello, pose, on }) {
    this.hello = hello; this.pose = pose; this.on = on;
    this.ws = null; this.want = false; this.me = null;
    this.tabId = randomId(); // 페이지마다 새 값: 복제한 탭의 sessionStorage 와도 공유하지 않음
    this.duplicate = false;
    this.retry = 0; this.retryT = 0; this.sendT = 0;
    this.last = ''; this.lastAt = 0;
    this.clock = new ClockSync(); // 서버 시각 - 내 시각 (섬 시계를 모두 똑같이, S4 NTP 식) → this.offset
    this.clkT = 0; this.clkWaitT = 0; this.clkSendT = [];
    this.rideLag = new RideLagStat(); this.statT = 0; this.handoff = false; // 동승 화면 지연 보고 · 넘겨 보내짐 표시 (14번 T8)
    this.chat = [];
    this.hiddenFilmingResidents = new Set();
    this.wasIn = false;   // 이 탭에서 섬에 한 번 들어왔음 → 다시 붙을 때 resume
    this.hidden = false;  // 탭이 뒤에 있음
    this.away = false; this.awayT = 0; // 서버에 자리 비움을 알림 (숨은 지 AWAY_AFTER_MS 뒤)
    this.background = false; // 숨은 탭에서 자동이동 중 (engine hiddenStep): 자세를 계속 보내고 자리 비움은 미룸
    this.sleeping = false; // 자리 비움이 길어 서버가 정리함 → 탭이 다시 보이면 다시 들어감
    this.lostT = 0; this.moveT = 0;
    this.sentAt = -Infinity;    // 마지막으로 tick() 을 돌린 때 (performance.now)
    this.v2 = false;            // 서버가 welcome 에 v:2 (이상) → state 바이너리 · move 바이너리
    this.v3 = false;            // 서버가 welcome 에 v:3 → 바이너리 move · state 에 보낸 시각 ts
    this.v4 = false;            // 서버가 welcome 에 v:4 → 바이너리 move 에 순번 q
    this.seq = 0;               // 이 접속에서 마지막으로 보낸 move 순번 (14번 T4)
    this.table = new StateTable(); // 짧은 번호 → 주민 마지막 값 (v2)
    this.sentPl = null;         // 마지막으로 JSON move 로 보낸 장소 (바뀌면 JSON 으로 한 번)
    this.onVisibility = () => this.visibility();
    this.status('off');
  }

  // 서버 시각 - 내 시각 (ms). 연결 전엔 null. 다시 맞추면 1초에 10ms 까지만 따라감 (clockSync.js)
  get offset() { return this.clock.read(Date.now()); }

  get online() { return this.ws?.readyState === WebSocket.OPEN && !!this.me; }
  status(s, extra = {}) { ui.merge('net', { status: s, ...extra }); }
  resetDuplicate() { this.duplicate = false; this.kicked = false; this.wasIn = false; }

  open() {
    if (this.want || this.duplicate) return;
    this.want = true; this.retry = 0; this.sleeping = false;
    this.hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (this.hidden) this.awayLater();
    globalThis.document?.addEventListener('visibilitychange', this.onVisibility);
    this.connect();
    // 렌더 루프가 pump() 를 부름. 렌더가 멈춰도(가려진 창 · 무거운 로딩) 0.2초 넘게 안 보냈으면 여기서 대신
    this.sendT = setInterval(() => { const now = performance.now(); if (now - this.sentAt >= SEND_EVERY * 2) this.pump(now); }, SEND_EVERY);
    this.clkT = setInterval(() => { if (this.online) this.syncClock(); }, CLOCK_EVERY_MS); // 30초마다 다시 재서 천천히 따라감
    this.statT = setInterval(() => this.reportRideLag(), STAT_EVERY_MS); // 동승 중이면 1분마다 화면 지연 p95 (14번 T8)
  }

  /** 렌더 루프에서 매 프레임: 지난 보내기 뒤 0.1초가 지났으면 내 자세를 보냄 */
  pump(now = performance.now()) {
    if (now - this.sentAt < SEND_EVERY - SEND_SLACK) return;
    this.sentAt = now;
    this.tick();
  }

  close() {
    this.finishAdminTeleport({ ok: false, reason: 'offline' });
    this.want = false; this.wasIn = false; this.sleeping = false;
    clearTimeout(this.awayT); this.awayT = 0; this.away = false; this.background = false;
    globalThis.document?.removeEventListener('visibilitychange', this.onVisibility);
    clearInterval(this.sendT); clearInterval(this.clkT); clearInterval(this.statT); this.stopClock(); clearTimeout(this.retryT); clearTimeout(this.lostT); clearTimeout(this.moveT);
    this.send({ t: 'bye' }); // 직접 나감: 서버가 유예 없이 바로 퇴장시킴
    const ws = this.ws; this.ws = null; this.me = null;
    if (ws) { ws.onclose = null; ws.close(); }
    this.chat = [];
    ui.set({ chat: [], residents: [] });
    this.status('off', { count: 0 });
  }

  connect() {
    clearTimeout(this.retryT);
    this.status('connecting');
    let ws;
    try { ws = new WebSocket(socketUrl()); } catch { this.later(); return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.last = ''; this.v2 = false; this.v3 = false; this.v4 = false; this.sentPl = null; this.seq = 0;
      // resume: 이 탭에서 들어와 있다가 다시 붙음 → 서버가 같은 번호로 조용히 이어 붙임 (옛 서버는 모르는 필드라 무시)
      // swap: 운전 바꾸기(ride.car · ride.own)를 아는 화면 (14번 T2, 옛 서버는 무시)
      // boot: 마지막에 본 섬 번호 → 서버가 "다른 프로세스에서 넘어옴(welcome.restarted)" 과 "유예가 지남" 을 구분 (14번 T6, 지표 · 안내만)
      // handoff: 옛 서버가 reconnect 로 넘겨 보냄 (정상 배포) → 새 서버가 섬 유실(강제 종료)과 구분 (14번 T8, 지표만)
      this.send({ t: 'hello', gk: guestKey(), rt: resumeToken(), tab: this.tabId, resume: this.wasIn || undefined, boot: this.boot || undefined, v: wantV2() ? PROTO_V4 : undefined, swap: true, handoff: this.handoff || undefined, ...this.hello() });
      if (this.away) this.send({ t: 'away', on: true });
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { // 바이너리 v2 state
        if (!this.v2) return;
        if (new Uint8Array(e.data, 0, Math.min(1, e.data.byteLength))[0] === KIND_RIDE_CAR) { // 같은 차 빠른 길
          const rc = decodeRideCar(e.data, this.table);
          if (rc) { this.rideLag.add(rc, performance.now(), this.clock.rtt); this.on.rc?.(rc); }
          return;
        }
        let ps; try { ps = this.table.decode(e.data); } catch { return; }
        if (ps.length) this.on.state?.(ps);
        return;
      }
      let m; try { m = JSON.parse(e.data); } catch { return; } this.receive(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.finishAdminTeleport({ ok: false, reason: 'offline' });
      const was = !!this.me;
      this.ws = null; this.me = null;
      // reset(why): 'kicked' · 'away' = 서버가 나를 내보냄 (동승도 끝) · 'lost' = 잠깐 끊김이 길어짐 (서버는 20초 자리 유지 → 다시 붙은 welcome 로 확인)
      if (this.kicked) { this.on.reset?.('kicked'); this.want = false; clearInterval(this.sendT); this.status('kicked'); return; }
      if (this.sleeping) { this.on.reset?.('away'); this.status('away'); return; } // 탭이 다시 보이면 visibility() 가 다시 붙음
      // 잠깐 끊김은 조용히: 3초 안에 다시 붙으면 알림도 · 주민 목록 비우기도 없음 (서버가 그 자리에 이어 붙임)
      if (was && !this.lostT) {
        this.lostT = setTimeout(() => {
          this.lostT = 0;
          if (this.online) return;
          this.on.reset?.('lost');
          toast('서버와 연결이 끊겼어요. 다시 연결하는 중…');
        }, LOST_NOTICE_MS);
      }
      this.later(was);
    };
  }

  // 방금 끊김: 0.3초 뒤 바로 한 번 (서버 유예 20초 안) → 그다음 1초 → 2초 → 4초 … 최대 15초
  later(fresh = false) {
    if (!this.want) return;
    this.status('offline');
    const wait = fresh && this.retry === 0 ? 300 + Math.random() * 400 : Math.min(15000, 1000 * 2 ** this.retry++);
    this.retryT = setTimeout(() => this.connect(), wait);
  }

  // 배포 전환 (서버 {t:reconnect,in}): in ms 뒤 지금 소켓을 놓고 조용히 새로 붙음
  moveLater(ms) {
    clearTimeout(this.moveT);
    const from = this.ws;
    this.moveT = setTimeout(() => {
      if (!this.want || this.ws !== from) return; // 그 사이 옛 서버가 먼저 닫아 이미 다시 붙었음
      const ws = this.ws; this.ws = null; this.me = null;
      if (ws) { ws.onclose = null; try { ws.close(); } catch { /* 이미 닫힘 */ } }
      this.retry = 0;
      this.connect();
    }, Math.max(0, Math.min(5000, Number(ms) || 0)));
  }

  // 탭 숨김 · 보임 (설계 A-3) · 자리 비움은 AWAY_AFTER_MS 넘게 숨어 있을 때만
  visibility() {
    const hidden = document.visibilityState === 'hidden';
    if (hidden === this.hidden) return;
    if (hidden) {
      this.forcePose();
      if (this.pose()?.car?.d) this.forcePose(); // 운전 중: 같은 자리를 한 번 더 → 동승자 화면의 마지막 속도 0 (외삽으로 안 미끄러짐)
      this.hidden = true;
      this.awayLater();
      return;
    }
    this.hidden = false;
    clearTimeout(this.awayT); this.awayT = 0;
    const wasAway = this.away; this.away = false;
    if (this.sleeping) { this.sleeping = false; this.retry = 0; this.connect(); return; }
    if (wasAway) this.send({ t: 'away', on: false });
    this.forcePose();
    if (!this.ws && this.want) { clearTimeout(this.retryT); this.retry = 0; this.connect(); } // 숨어 있는 동안 늦춰진 다시 붙기
  }

  // 숨은 지 AWAY_AFTER_MS 가 지나면 자리 비움 (끊겨 있으면 다시 붙을 때 hello 뒤에 보냄)
  awayLater() {
    clearTimeout(this.awayT);
    if (this.background) { this.awayT = 0; return; } // 자동이동이 끝나면 setBackground(false) 가 다시 잼
    this.awayT = setTimeout(() => { this.awayT = 0; this.away = true; this.send({ t: 'away', on: true }); }, AWAY_AFTER_MS);
  }

  // 숨은 탭 자동이동 시작 · 끝 (engine): 도는 동안은 자리 비움 아님 · 끝났는데 아직 숨어 있으면 그때부터 AWAY_AFTER_MS
  setBackground(on) {
    if (this.background === !!on) return;
    this.background = !!on;
    if (this.background) {
      clearTimeout(this.awayT); this.awayT = 0;
      if (this.away) { this.away = false; this.send({ t: 'away', on: false }); }
    } else if (this.hidden) this.awayLater();
  }

  // 정상 순간이동 (택시 · 지하철 · 다시 태어남 · 실내, 14번 T4): 서버에 먼저 알리고 새 자리를 바로 보냄
  warp(why) {
    if (!this.online) return;
    this.send({ t: 'warp', why });
    this.forcePose();
  }

  forget() { this.last = ''; this.lastAt = 0; }

  forcePose() { this.last = ''; this.lastAt = 0; const h = this.hidden; this.hidden = false; this.tick(); this.hidden = h; }

  /** 1분 동안 받은 rc 지연 p95 를 보냄 (rc 는 동승 중에만 옴 → 안 탔으면 표본이 없어 안 보냄) */
  reportRideLag() {
    const p = this.rideLag.take();
    if (p !== null && this.online) this.send({ t: 'stat', rideLagP95: p });
  }

  send(m) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  // 관리자 위치 변경은 서버의 승인 응답이 올 때까지 일반 자세 전송을 멈춘다.
  adminTeleport(spot) {
    if (!this.online) return Promise.resolve({ ok: false, reason: 'offline' });
    if (this.adminTeleportRequest) return Promise.resolve({ ok: false, reason: 'busy' });
    if (![spot?.x, spot?.y, spot?.z].every(Number.isFinite)) return Promise.resolve({ ok: false, reason: 'invalid' });
    return new Promise(resolve => {
      const requestId = randomId();
      const timer = setTimeout(() => this.finishAdminTeleport({ ok: false, reason: 'timeout' }), 7000);
      this.adminTeleportRequest = { requestId, resolve, timer };
      this.send({ t: 'admin.teleport', requestId, x: spot.x, y: spot.y, z: spot.z, sea: !!spot.sea });
    });
  }

  finishAdminTeleport(result) {
    const request = this.adminTeleportRequest;
    if (!request || (result.requestId && result.requestId !== request.requestId)) return;
    clearTimeout(request.timer); this.adminTeleportRequest = null;
    request.resolve(result);
  }

  tick() {
    if (!this.online || this.adminTeleportRequest || (this.hidden && !this.background)) return; // 순간이동 승인 대기 중에는 이전 위치를 보내지 않음
    const p = this.pose();
    if (!p) return;
    const r = (v) => Math.round(v * 100) / 100;
    const c = p.car;
    const msg = { t: 'move', x: r(p.x), y: r(p.y), z: r(p.z), yaw: r(p.yaw), a: p.a, pl: p.pl,
      car: c ? { x: r(c.x), z: r(c.z), h: r(c.h), d: !!c.d } : null };
    const key = JSON.stringify(msg), now = performance.now();
    if (key === this.last && now - this.lastAt < KEEPALIVE) return;
    this.last = key; this.lastAt = now;
    msg.ts = wrapTs(now); // 보낸 시각 = 자세를 읽은 순간 (같은 자세인지 비교하는 key 에는 안 넣음)
    msg.q = this.seq = nextSeq(this.seq); // 순번 (14번 T4, key 에는 안 넣음)
    // v2: 장소가 그대로면 바이너리 9B (차 14B, v3 는 +ts 2B). 장소가 바뀐 한 번은 JSON (바이너리에는 장소 칸이 없음)
    if (this.v2 && msg.pl === this.sentPl && this.ws?.readyState === WebSocket.OPEN) { this.ws.send(encodeMove(msg, this.v3, this.v4)); return; }
    this.sentPl = msg.pl;
    this.send(msg);
  }

  receive(m) {
    switch (m.t) {
      case 'welcome':
        this.hiddenFilmingResidents = new Set((m.players || [])
          .filter((player) => isFilmingHiddenResident(player.name, FILMING_ENABLED))
          .map((player) => player.id));
        this.me = m.you; this.retry = 0; this.kicked = false; this.wasIn = true; this.handoff = false; this.rideLag.clear();
        clearTimeout(this.lostT); this.lostT = 0;
        keepResumeToken(m.rt);
        this.clock.rough(m.now - Date.now(), Date.now()); // 대강 (RTT 보정 없음) → 바로 아래 syncClock 이 제대로
        this.syncClock();
        this.v2 = m.v === PROTO_V2 || m.v === PROTO_V3 || m.v === PROTO_V4; this.v3 = m.v === PROTO_V3 || m.v === PROTO_V4;
        this.v4 = m.v === PROTO_V4; this.sentPl = null;
        this.table.reset();
        for (const p of m.players || []) this.table.learn(p);
        this.chat = mergeChat([], (m.chat || [])
          .filter((line) => !this.hiddenFilmingResidents.has(line.id) && !isFilmingHiddenResident(line.name, FILMING_ENABLED))
          .map((c) => this.chatLine(c, true)), CHAT_KEEP); // 서버 기록으로 바꿈 (중복 · 순서 정리)
        ui.set({ chat: this.chat });
        titlesChanged(); // 끊긴 동안 바뀐 칭호도 다시 받기 (재접속 · 배포 전환)
        this.status('online', { max: m.max });
        if (this.activityState !== undefined) this.send({ t: 'status', s: this.activityState || '' });
        { // boot: 서버(섬 프로세스)마다 다른 번호 → 바뀌었으면 배포 · 재시작으로 새 서버에 붙은 것 (동승 중단 안내 문구, 14번 T3)
          const moved = !!(m.restarted || (this.boot && m.boot && m.boot !== this.boot));
          if (m.boot) this.boot = m.boot;
          this.on.welcome?.({ ...m, players: (m.players || []).filter((player) => !this.hiddenFilmingResidents.has(player.id)) }, moved);
        }
        gaEvent('game_start', {}, 'game_start'); // 이 탭에서 섬에 처음 들어왔을 때 한 번
        break;
      case 'join':
        this.table.learn(m.p);
        if (isFilmingHiddenResident(m.p.name, FILMING_ENABLED)) { this.hiddenFilmingResidents.add(m.p.id); break; }
        this.on.join?.(m.p, !!m.q); break;   // q: 배포 전환 뒤 다시 붙음 → 알림 없이
      case 'leave':
        this.table.forget(m.id);
        if (this.hiddenFilmingResidents.delete(m.id)) break;
        this.on.leave?.(m.id, !!m.q); break; // q: 자리 비움 정리 → 알림 없이
      case 'pl': this.table.places(m.ps); break;         // v2: 장소 · 동승 바뀜 (같은 tick 의 바이너리 state 보다 먼저 옴)
      case 'away': this.on.away?.(m.id, !!m.on); break;  // 💤 자리 비움
      case 'rider.visibility': this.on.riderVisibility?.(m.id, !!m.hidden); break;
      case 'reconnect': this.handoff = true; this.moveLater(m.in); break; // 배포 전환: 조용히 새 서버로
      case 'state': this.on.state?.(m.ps); break;
      case 'tram': this.on.tram?.(m.tr); break;               // 2호선 트램 자리 (0.2초마다, 서버가 움직임)
      case 'tram.board': this.on.tramBoard?.(m.train); break; // 기다리던 내가 그 열차에 탐
      case 'tram.alight': this.on.tramAlight?.(m.train); break; // 목적지에 섬
      case 'clk': // 시계 맞추기 대답 (S4): 다 모이면 바로 맞춤
        if (this.clock.add(m.c, m.now, Date.now()) && this.clock.samples.length >= CLOCK_SAMPLES) { this.stopClock(); this.clock.settle(Date.now()); }
        break;
      case 'rc': this.rideLag.add(m, performance.now(), this.clock.rtt); this.on.rc?.(m); break;
      case 'pose.fix': this.forget(); this.on.poseFix?.(m); break; // 서버가 내 move 를 버림 (이동 판정 enforce) → 서버 자리로 // 같은 차 빠른 길 (v3 가 아닌 접속은 JSON)
      case 'admin.teleport': if (m.requestId === this.adminTeleportRequest?.requestId) this.finishAdminTeleport(m); break;
      case 'roster': this.on.roster?.(m.ps); break; // 먼 주민의 대강 자리 (5초마다, 서버 다듬기 S5) → 사람은 숨기고 미니맵 · 목록만
      case 'look': this.on.look?.(m.id, m.look); break;
      case 'name': { // 닉네임 변경 (서버가 커밋 뒤 알림 · 본인 포함): 이름표와 이미 받은 채팅 줄 이름도 바로 바꿈
        if (typeof m.name !== 'string' || !m.name) break;
        if (isFilmingHiddenResident(m.name, FILMING_ENABLED)) {
          this.hiddenFilmingResidents.add(m.id);
          this.chat = this.chat.filter((line) => line.id !== m.id);
          ui.set({ chat: this.chat });
          this.on.leave?.(m.id, true);
          break;
        }
        this.chat = this.chat.map((c) => (c.id === m.id ? { ...c, name: m.name } : c));
        ui.set({ chat: this.chat });
        this.on.name?.(m.id, m.name, m.m ?? null);
        break;
      }
      case 'titles': titlesChanged(m.list); break; // 누군가의 칭호가 바뀜 (서버가 커밋 뒤 모두에게) → 이름표 칭호 목록 다시
      case 'vehicle': this.on.vehicle?.(m.id, m.v); break;
      case 'rental': this.on.rental?.(m.id, !!m.on); break; // 🚕 면허시험 노란 연습차
      case 'drawn': this.on.drawn?.(m.id, m.dv); break;
      case 'status': this.on.status?.(m.id, m.s ?? null); break; // 머리 위 상태 (운전면허 교육 · 시험 · 불합격 · 재도전 · 합격) // 그린 탈것 소환 · 내림 · 꾸밈 (서버가 소환 선택으로 확인)
      case 'vehicle-appearance': this.on.vehicleAppearance?.(m); break;
      case 'denied': this.on.denied?.(m); break;
      case 'emote': this.on.emote?.(m.id, m.e); break;
      case 'fish-showcase': this.on.fishShowcase?.(m); break;
      case 'fish-bite': this.on.fishBite?.(m); break; // 내 찌의 실시간 입질 신호 (서버 FishingLiveBite)
      case 'fishing': this.on.fishing?.(m.id, m.phase, m.fish); break;
      case 'lotto': this.on.lotto?.(m); break;
      case 'notice': this.on.notice?.(m); break; // 📢 게임 공지 (로또 추첨 · 상점 새 물건)
      case 'home': this.on.home?.(m); break;   // 배치형 단독주택 짓기 · 옮기기(op put) · 팔림(op del) — 섬 모두에게
      case 'npc': this.on.npc?.(m); break;     // LLM NPC 행동 (손 흔들기 · 걷기 · 따라가기)
      case 'casino-jackpot': this.on.casinoJackpot?.(m); break;
      case 'friend': this.on.friend?.(m); break; // 친구 신청 · 수락 · 끊기 (나에게만)
      case 'dm': this.on.dm?.(m); break;         // 1:1 메시지 (나에게만)
      case 'mail': this.on.mail?.(m); break;     // 📱 메일 (나에게만)
      case 'ride': case 'ride.req': case 'ride.req.gone': case 'ride.denied': case 'ride.hold': case 'ride.car': case 'ride.own': this.on.ride?.(m); break; // 🚗 같이 타기 · 운전 바꾸기
      case 'agent-chat':
      case 'chat': {
        if (this.hiddenFilmingResidents.has(m.id) || isFilmingHiddenResident(m.name, FILMING_ENABLED)) break;
        this.chat = mergeChat(this.chat, [this.chatLine(m, false)], CHAT_KEEP); // 같은 messageId 는 한 번만 · 서버 시각 순
        ui.set({ chat: this.chat });
        this.on.chat?.(m.id, m.text);
        break;
      }
      case 'bye':
        if (m.reason === 'away') { this.sleeping = true; break; } // 자리 비움이 길어 정리됨: 알림 없이, 탭이 보이면 다시
        this.kicked = ['duplicate', 'full', 'maintenance', 'banned', 'admin_kick'].includes(m.reason); // admin_kick: 운영자가 내보냄 (다시 들어오기는 버튼으로)
        if (m.reason === 'duplicate') {
          this.duplicate = true;
          this.on.duplicate?.(); // 서버 로그인 쿠키는 두 탭이 공유하므로 여기서 /auth/logout 은 부르지 않는다.
          break;
        }
        if (m.reason === 'maintenance') globalThis.dispatchEvent?.(new Event('seoulisland:maintenance'));
        else toast(m.message);
        break;
      // 📢 운영 공지 · 배너 · 점검 (관리자 콘솔)
      case 'muted': toast(m.message); break; // 채팅 금지 · 손님 채팅
      case 'announce': toast(`📢 ${m.title}${m.body ? ` · ${m.body}` : ''}`, 5000); break;
      case 'banner': ui.set({ banner: m.banner?.cancelled ? null : m.banner }); break;
      case 'maintenance': ui.set({ maintenance: m.maintenance?.active ? m.maintenance : null }); break;
      default:
        // 🏗️ 협동 건설 퀘스트: 판 상황판 coop · 거부 coop.denied · 보상 coop.reward · 완공도 coop.site · 모집 coop.recruit
        if (typeof m.t === 'string' && m.t.startsWith('coop')) this.on.coop?.(m);
    }
  }

  // 시계 맞추기 (S4): { t:clk, c } 를 0.15초 간격으로 5번 → 대답이 다 오거나 늦어도 1.5초 뒤 RTT 가 가장 짧은 표본으로 맞춤
  //  (옛 서버는 clk 를 모름 → 표본 없음 → welcome 의 대강 값 그대로)
  syncClock() {
    this.stopClock();
    this.clock.samples = [];
    for (let i = 0; i < CLOCK_SAMPLES; i++) this.clkSendT.push(setTimeout(() => this.send({ t: 'clk', c: Date.now() }), i * CLOCK_GAP_MS));
    this.clkWaitT = setTimeout(() => { this.clkWaitT = 0; this.clock.settle(Date.now()); }, CLOCK_SAMPLES * CLOCK_GAP_MS + 1500);
  }

  stopClock() {
    for (const t of this.clkSendT) clearTimeout(t);
    this.clkSendT = []; clearTimeout(this.clkWaitT); this.clkWaitT = 0;
  }

  chatLine(c, old) { return { key: chatKey(c), messageId: c.messageId, id: c.id, name: c.name, text: c.text, at: c.at, got: Date.now(), mine: c.id === this.me, old }; }

  say(text) { const t = text.trim(); if (t) this.send({ t: 'chat', text: t.slice(0, 80) }); }
  emote(e) { this.send({ t: 'emote', e }); }
  renamed() { this.send({ t: 'name' }); } // 닉네임을 바꿈 → 섬 서버가 DB 이름으로 모두에게 { t:name } (배포 전환 중에도)
  lookChanged(look) { this.send({ t: 'look', look }); }
  // 내가 탈 AI 차 (서버에 저장·선택한 차 id, 기본 차·그린 차면 null). 끊겨 있으면 다시 들어갈 때 hello 로 보냄
  vehicleChanged(id) { this.send({ t: 'vehicle', id: id ?? null }); }
  /** 면허시험 노란 연습차를 타는 중 (다른 주민 화면도 노란 차로) */
  rentalChanged(on) { this.rental = !!on; this.send({ t: 'rental', on: !!on }); }

  // 모두 같은 섬 시계: 실제 7초 = 게임 10분, 서버 시각 기준 (서버와 연결 전엔 null)
  islandMinutes() {
    const offset = this.offset;
    if (offset === null) return null;
    const sec = (Date.now() + offset) / 1000;
    return (7 * 60 + sec * (10 / 7)) % (24 * 60);
  }
}
