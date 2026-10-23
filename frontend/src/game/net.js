// ============================================================
//  멀티플레이: 서울섬 하나에 모두 같이 (Spring Boot /ws/island WebSocket)
//  - 들어가면 hello → welcome(먼저 와 있던 주민들 · 최근 채팅 · 서버 시각)
//  - 0.1초마다 내 위치(바뀌었을 때만, 아니면 2초마다 한 번) 보내기
//  - 서버가 0.1초마다 움직인 주민 위치를 모아서 보내 줌 (state)
//  - 끊기면 조금씩 기다렸다가 다시 접속 (같은 주민이 다른 창에서 들어와서 끊긴 경우는 빼고)
//  - 내 차: 위치는 move 의 car 로, 어떤 AI 차인지는 vehicle 로 (서버가 내 차인지 확인한 뒤 모두에게 알림)
//  - 그린 탈것: 소환 선택 API 가 커밋되면 서버가 drawn { id, dv: { id, r } | null } 을 모두에게 보냄 (보낼 것 없음)
//  - 차 색: 저장 API 가 커밋되면 서버가 vehicle-appearance { residentId, vehicleAssetId, app } 를 모두에게 보냄
//  - 협동 건설 퀘스트: coop.* 를 보내고 받음 (coop.js)
//  - 친구 차 같이 타기: ride · ride.req · ride.req.gone · ride.denied 를 받음 (rideAlong.js 가 ride.* 를 보냄)
// ============================================================
import { ui, toast } from './ui.js';
import { gaEvent } from '../lib/ga.js';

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

const SEND_EVERY = 100, KEEPALIVE = 2000;
const CHAT_KEEP = 40;

export class IslandNet {
  // hello(): 들어갈 때 보낼 { playerId, name, look, x, z, pl, vehicle, car }
  // pose(): 지금 내 { x, y, z, yaw, a, pl, car } · car = { x, z, h, d } 또는 null
  // on: { welcome, join, leave, state, chat, emote, look, vehicle, denied }
  constructor({ hello, pose, on }) {
    this.hello = hello; this.pose = pose; this.on = on;
    this.ws = null; this.want = false; this.me = null;
    this.retry = 0; this.retryT = 0; this.sendT = 0;
    this.last = ''; this.lastAt = 0;
    this.offset = null; // 서버 시각 - 내 시각 (섬 시계를 모두 똑같이)
    this.chat = [];
    this.status('off');
  }

  get online() { return this.ws?.readyState === WebSocket.OPEN && !!this.me; }
  status(s, extra = {}) { ui.merge('net', { status: s, ...extra }); }

  open() {
    if (this.want) return;
    this.want = true; this.retry = 0;
    this.connect();
    this.sendT = setInterval(() => this.tick(), SEND_EVERY);
  }

  close() {
    this.want = false;
    clearInterval(this.sendT); clearTimeout(this.retryT);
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
    ws.onopen = () => { this.last = ''; this.send({ t: 'hello', gk: guestKey(), ...this.hello() }); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.receive(m); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      const was = !!this.me;
      this.ws = null; this.me = null;
      this.on.reset?.();
      if (this.kicked) { this.want = false; clearInterval(this.sendT); this.status('kicked'); return; }
      if (was) toast('서버와 연결이 끊겼어요. 다시 연결하는 중…');
      this.later();
    };
  }

  // 1초 → 2초 → 4초 … 최대 15초
  later() {
    if (!this.want) return;
    this.status('offline');
    const wait = Math.min(15000, 1000 * 2 ** this.retry++);
    this.retryT = setTimeout(() => this.connect(), wait);
  }

  send(m) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  tick() {
    if (!this.online) return;
    const p = this.pose();
    if (!p) return;
    const r = (v) => Math.round(v * 100) / 100;
    const c = p.car;
    const msg = { t: 'move', x: r(p.x), y: r(p.y), z: r(p.z), yaw: r(p.yaw), a: p.a, pl: p.pl,
      car: c ? { x: r(c.x), z: r(c.z), h: r(c.h), d: !!c.d } : null };
    const key = JSON.stringify(msg), now = performance.now();
    if (key === this.last && now - this.lastAt < KEEPALIVE) return;
    this.last = key; this.lastAt = now;
    this.send(msg);
  }

  receive(m) {
    switch (m.t) {
      case 'welcome':
        this.me = m.you; this.retry = 0; this.kicked = false;
        this.offset = m.now - Date.now();
        this.chat = (m.chat || []).map((c) => this.chatLine(c, true));
        ui.set({ chat: this.chat });
        this.status('online', { max: m.max });
        this.on.welcome?.(m);
        gaEvent('game_start', {}, 'game_start'); // 이 탭에서 섬에 처음 들어왔을 때 한 번
        break;
      case 'join': this.on.join?.(m.p); break;
      case 'leave': this.on.leave?.(m.id); break;
      case 'state': this.on.state?.(m.ps); break;
      case 'look': this.on.look?.(m.id, m.look); break;
      case 'vehicle': this.on.vehicle?.(m.id, m.v); break;
      case 'drawn': this.on.drawn?.(m.id, m.dv); break; // 그린 탈것 소환 · 내림 · 꾸밈 (서버가 소환 선택으로 확인)
      case 'vehicle-appearance': this.on.vehicleAppearance?.(m); break;
      case 'denied': this.on.denied?.(m); break;
      case 'emote': this.on.emote?.(m.id, m.e); break;
      case 'lotto': this.on.lotto?.(m); break;
      case 'npc': this.on.npc?.(m); break;     // LLM NPC 행동 (손 흔들기 · 걷기 · 따라가기)
      case 'casino-jackpot': this.on.casinoJackpot?.(m); break;
      case 'friend': this.on.friend?.(m); break; // 친구 신청 · 수락 · 끊기 (나에게만)
      case 'dm': this.on.dm?.(m); break;         // 1:1 메시지 (나에게만)
      case 'mail': this.on.mail?.(m); break;     // 📱 메일 (나에게만)
      case 'ride': case 'ride.req': case 'ride.req.gone': case 'ride.denied': this.on.ride?.(m); break; // 🚗 같이 타기
      case 'chat': {
        this.chat = [...this.chat, this.chatLine(m, false)].slice(-CHAT_KEEP);
        ui.set({ chat: this.chat });
        this.on.chat?.(m.id, m.text);
        break;
      }
      case 'bye':
        this.kicked = ['duplicate', 'full', 'maintenance', 'banned'].includes(m.reason);
        if (m.reason === 'maintenance') globalThis.dispatchEvent?.(new Event('seoulisland:maintenance'));
        else toast(m.message);
        break;
      // 📢 운영 공지 · 배너 · 점검 (관리자 콘솔)
      case 'muted': toast(m.message); break; // 채팅 금지 · 손님 채팅
      case 'announce': toast(`📢 ${m.title}${m.body ? ` · ${m.body}` : ''}`); break;
      case 'banner': ui.set({ banner: m.banner?.cancelled ? null : m.banner }); break;
      case 'maintenance': ui.set({ maintenance: m.maintenance?.active ? m.maintenance : null }); break;
      default:
        // 🏗️ 협동 건설 퀘스트: 판 상황판 coop · 거부 coop.denied · 보상 coop.reward · 완공도 coop.site · 모집 coop.recruit
        if (typeof m.t === 'string' && m.t.startsWith('coop')) this.on.coop?.(m);
    }
  }

  chatLine(c, old) { return { key: `${c.id}-${c.at}`, id: c.id, name: c.name, text: c.text, got: Date.now(), mine: c.id === this.me, old }; }

  say(text) { const t = text.trim(); if (t) this.send({ t: 'chat', text: t.slice(0, 80) }); }
  emote(e) { this.send({ t: 'emote', e }); }
  lookChanged(look) { this.send({ t: 'look', look }); }
  // 내가 탈 AI 차 (서버에 저장·선택한 차 id, 기본 차·그린 차면 null). 끊겨 있으면 다시 들어갈 때 hello 로 보냄
  vehicleChanged(id) { this.send({ t: 'vehicle', id: id ?? null }); }

  // 모두 같은 섬 시계: 실제 7초 = 게임 10분, 서버 시각 기준 (서버와 연결 전엔 null)
  islandMinutes() {
    if (this.offset === null) return null;
    const sec = (Date.now() + this.offset) / 1000;
    return (7 * 60 + sec * (10 / 7)) % (24 * 60);
  }
}
