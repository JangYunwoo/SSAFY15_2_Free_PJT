// ============================================================
//  섬 미니게임 판 티켓 (S9): 판을 시작할 때 서버에서 티켓을 받아 두고, 끝나면 그 티켓으로 점수만 보낸다.
//  냥은 서버가 점수로 계산 · 하루 한도 · 최소 시간 · 초당 점수를 확인한다 (화면이 보낸 냥은 없음).
//  api = { start(gameId) → { ticketId }, submit(gameId, ticketId, score) → 결과 }
//  티켓을 못 받았으면(네트워크) ticketId 없이 보낸다 — 서버가 유예 기간에만 점수만 기록하고 냥은 0
// ============================================================
export class MinigameTickets {
  constructor(api) { this.api = api; this.pending = null; }

  // 미니게임 start() 때마다 (다시 하기 포함). 새 판을 열면 이전 티켓은 서버에서도 닫힘
  start(gameId, inputMode = null, taste = false) {
    const ticket = this.api.start(gameId, inputMode, taste).then((t) => t || null, () => null);
    this.pending = { gameId, ticket };
    return ticket.then((t) => t?.ticketId || null);
  }

  clear() { this.pending = null; }

  async submit(gameId, score) {
    const p = this.pending?.gameId === gameId ? this.pending : null;
    this.pending = null;
    const started = p ? await p.ticket : null;
    const ticketId = started?.ticketId || null;
    const result = await this.api.submit(gameId, ticketId, score);
    return started?.taste ? { ...result, taste: true } : result;
  }
}
