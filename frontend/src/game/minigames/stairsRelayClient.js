import { SurvivalClient } from './survivalClient.js';
import { roomSocketUrl } from '../../net/RoomSocket.js';

// 무한의 계단 이어달리기 연결: REST /api/v1/stairs (방 목록 · 빠른 참가 · 만들기(2:2 · 3:3) · 팀 골라 참가 · 나가기) + WebSocket /ws/stairs/{roomId}
//  보내는 건 한 칸(step · 번호가 늘어남) · 출발(start) · 팀 바꾸기(team) 뿐 — 층 · 바통 · 승패는 서버(StairsRelayMatch)가 계산해서 내려줌
export function stairsSocketUrl(room, env = import.meta.env, loc = location) {
  return roomSocketUrl('stairs', room, env, loc);
}
export class StairsRelayClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/stairs', url: options.url || stairsSocketUrl }); this.stepSeq = 0; }
  // 빠른 참가: 기다리는 방에 들어가고, 없으면 새 3:3 방 (이미 방에 있으면 그 방)
  async quick(payload) { return this.enter(`${this.basePath}/quick`, payload); }
  step() { this.send({ t: 'step', seq: ++this.stepSeq }); }
  start() { this.send({ t: 'start' }); }
  switchTeam() { this.send({ t: 'team' }); }
}
