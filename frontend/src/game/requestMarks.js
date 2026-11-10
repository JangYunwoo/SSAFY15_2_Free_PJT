// ============================================================
//  🙋 받은 주민 부탁 → 📖 받은 퀘스트 칸 줄 (ui.npcRequests)
//  - 상태는 서버 수첩(GET /npcs/notebook 의 residents[].request) 그대로
// ============================================================

/** 수첩을 다시 물어보는 간격 (ms) */
export const REQUEST_MARK_REFRESH_MS = 30_000;

/** 받은 퀘스트 칸에 넣는 주민 부탁 코드 (QuestTracker · 부탁 완료 카드 ui.questDone 과 같은 이름) */
export const npcRequestQuestCode = (code) => `npc-request:${code}`;

/**
 * 수첩 residents → 받은 퀘스트 칸의 주민 부탁 줄 (김싸피 포함 · 받은 부탁만: open 아직 · ready 했음, 알리면 끝)
 *  [{ code, npc, title, icon, repeatType: 'DAILY', current, target: 1, status, next }] — 끝낸 부탁 · 아직 안 받은 부탁은 없음
 */
export function npcRequestQuests(residents) {
  return (residents || []).filter((r) => r?.request?.label && (r.request.state === 'open' || r.request.state === 'ready'))
    .map((r) => {
      const ready = r.request.state === 'ready';
      const label = String(r.request.label);
      const title = label.replace(/^\P{L}+/u, '') || label;
      const icon = label.slice(0, label.length - title.length).trim() || '🙋';
      return { code: npcRequestQuestCode(r.code), npc: r.code, requestId: r.request.id, title: `${r.name} · ${title}`, icon, repeatType: 'DAILY',
        current: ready ? 1 : 0, target: 1, status: ready ? 'READY_TO_CLAIM' : 'IN_PROGRESS',
        next: ready ? `${r.name}에게 돌아가 알려 주기` : `다 하면 ${r.name}에게 다시 말 걸기` };
    });
}
