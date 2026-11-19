// 지도 주민(LLM NPC) 대화창: 대답을 기다리는 동안 보낸 말을 버리지 않고 순서대로 처리하는 작은 줄 (live demo 안정화)
//  - 한 대화창(d)마다 따로: 창이 닫히거나 다른 주민 창으로 바뀌면 그 줄은 버린다 (늦은 대답이 새 창 · 다른 주민 기록에 들어가지 않게)
//  - 한 번에 MAX_QUEUED 개까지만 기다림 (더 보내면 가장 오래된 것부터 남기고 새 말은 버리지 않고 마지막 자리를 갈아 끼움)
//  - NpcTalk.say 는 앞 말의 대답을 기록에 넣은 뒤 다음 말을 보내므로, 다음 말은 앞 대답까지 문맥으로 가진다

export const MAX_QUEUED = 3;

export function createNpcSayQueue() {
  const lines = new WeakMap();
  return {
    /** 지금 이 창에서 대답을 기다리는 중이거나 이미 줄이 있으면 true (새 말은 줄 끝으로) */
    waiting(d) { return !!d?.thinking || !!d?.sayPending || (lines.get(d)?.length ?? 0) > 0; },
    push(d, words) {
      const q = lines.get(d) ?? [];
      if (q.length >= MAX_QUEUED) q[q.length - 1] = words; else q.push(words);
      lines.set(d, q);
      return q.length;
    },
    next(d) { const q = lines.get(d); return q?.length ? q.shift() : null; },
    drop(d) { lines.delete(d); },
    size(d) { return lines.get(d)?.length ?? 0; },
  };
}

/** 앞 대답을 읽을 틈 (글자 수 비례, 0.8~4초) */
export function npcReadMs(speech) {
  return Math.min(4000, Math.max(800, String(speech || '').length * 60));
}
