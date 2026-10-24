import { SurvivalClient } from './survivalClient.js';

// 오리배 멀티 연결: REST /api/v1/duckboat (방 목록·빠른 참가·만들기·참가·나가기) + WebSocket /ws/duckboat/{roomId}
//  보내는 건 페달(tap · 번호가 늘어남)·방향(steer)·출발(start)뿐 — 배 위치·순위는 서버가 계산해서 내려줌
export function duckboatSocketUrl(room, env = import.meta.env, loc = location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/duckboat/${encodeURIComponent(room)}`;
}
export class DuckboatClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/duckboat', url: options.url || duckboatSocketUrl }); this.tapSeq = 0; }
  // 같이 하기: 기다리는 방에 들어가고, 없으면 새 방 (이미 방에 있으면 그 방)
  async quick(payload) { return this.enter(`${this.basePath}/quick`, payload); }
  tap() { this.send({ t: 'tap', seq: ++this.tapSeq }); }
  steer(dir) { this.send({ t: 'steer', dir }); }
  start() { this.send({ t: 'start' }); }
}
