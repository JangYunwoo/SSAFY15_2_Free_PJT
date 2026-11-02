// ============================================================
//  🤝 섬 주민과 같이 배틀 연습 경기 (설계 docs/designs/npc-play-friends.md 3)
//  - 연습방 첫 봇이 그 주민 이름 (서버 BattleMatch.addPracticeBots(now, companion)). 두뇌는 다른 봇과 같다
//  - 방 상태를 보고 순간을 한 번씩 알림: start (경기 시작) · finish (경기 끝 또는 내가 탈락 — 순위 · 킬 · 주민이 나를 잡았나)
//  - 알림은 섬의 NpcPlay 로 가서 서버가 주민 한마디 · 섬 소감을 만든다 (보상 · 전적 없음, 연습 경기 규칙 그대로)
// ============================================================

export class BattleCompanion {
  // name: 주민 이름 (봇 이름과 같음) · onEvent(e): { kind: 'start' } | { kind: 'finish', npcWon, rank, npcRank, kills, npcKills, byNpc }
  constructor({ name, onEvent }) {
    this.name = name;
    this.onEvent = onEvent;
    this.started = false;
    this.done = false;
    this.byNpc = false;
  }

  consume(room, me) {
    if (!room?.practice || !me || this.done) return;
    for (const e of room.events || []) {
      if (e?.type === 'elimination' && e.victim === me.name && e.killer === this.name) this.byNpc = true;
    }
    if (!this.started && (room.phase === 'playing' || room.phase === 'finished')) {
      this.started = true;
      this.onEvent?.({ kind: 'start' });
    }
    if (!this.started || (room.phase !== 'finished' && me.alive)) return;
    this.done = true;
    const npc = (room.players || []).find((p) => p.bot && p.name === this.name) || null;
    const rank = placement(me), npcRank = npc ? placement(npc) : null;
    // 주민이 아직 살아 있으면(내가 먼저 탈락) 주민이 더 오래 버틴 것
    const npcWon = npc ? (npcRank === null ? true : rank === null ? false : npcRank < rank) : false;
    this.onEvent?.({ kind: 'finish', npcWon, rank, npcRank, kills: count(me.kills), npcKills: npc ? count(npc.kills) : null, byNpc: this.byNpc });
  }
}

// 등수 (1~8). 아직 살아 있어 등수가 없으면 null
function placement(p) {
  return Number.isInteger(p?.placement) && p.placement >= 1 && p.placement <= 8 ? p.placement : null;
}

function count(n) {
  return Number.isInteger(n) && n >= 0 && n <= 7 ? n : null;
}
