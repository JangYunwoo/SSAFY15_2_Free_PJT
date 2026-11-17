import { SurvivalClient } from './survivalClient.js';
import { roomSocketUrl } from '../../net/RoomSocket.js';

// 무한의 계단 이어달리기 연결: REST /api/v1/stairs (방 목록 · 빠른 참가 · 만들기(2:2 · 3:3) · 팀 골라 참가 · 나가기) + WebSocket /ws/stairs/{roomId}
//  보내는 건 한 칸(step · 번호가 늘어남) · 출발(start) · 팀 바꾸기(team) 뿐 — 층 · 바통 · 승패는 서버(StairsRelayMatch)가 계산해서 내려줌
export function stairsSocketUrl(room, env = import.meta.env, loc = location) {
  return roomSocketUrl('stairs', room, env, loc);
}

// 2:2 방장은 팀 0의 첫 주자다. 초대 순서를 [다른 주민, 동행 주민, 다른 주민]으로 두면
// pickTeam()의 균등 배정 결과 동행 주민이 방장과 같은 팀(팀 0)이 된다.
export function companionRelayInviteOrder(residents, companionId) {
  const available = (residents || []).filter((resident) => (resident.state ?? 'available') === 'available');
  const companion = available.find((resident) => String(resident.playerId) === String(companionId));
  if (!companion) return null;
  const others = available.filter((resident) => resident !== companion);
  if (others.length < 2) return null;
  return [others[0].playerId, companion.playerId, others[1].playerId];
}

export class StairsRelayClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/stairs', url: options.url || stairsSocketUrl }); this.stepSeq = 0; }
  // 빠른 참가: 기다리는 방에 들어가고, 없으면 새 3:3 방 (이미 방에 있으면 그 방)
  async quick(payload) { return this.enter(`${this.basePath}/quick`, payload); }
  async residents() { return (await this.request('GET', `${this.basePath}/rooms/${this.room.id}/agents`)).items; }
  async inviteResidents(agents, requestId) {
    const id = this.room?.id, operation = this.operation;
    const room = await this.request('POST', `${this.basePath}/rooms/${id}/agents`, { agents, requestId });
    if (this.current() && operation === this.operation && this.room?.id === id) this.accept({ t: 'roster', room });
    return room;
  }
  step() { this.send({ t: 'step', seq: ++this.stepSeq }); }
  start() { this.send({ t: 'start' }); }
  switchTeam() { this.send({ t: 'team' }); }
}
