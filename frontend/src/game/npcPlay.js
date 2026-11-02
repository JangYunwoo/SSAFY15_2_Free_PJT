// ============================================================
//  🎮 주민과 같이 놀기 (설계 npc-life-companion 12장 · 7단계): 첫 놀이 = 카트 (레이싱 센터, 주민 = AI 차)
//  - 대화창 [같이 놀자 ▸ 카트] 를 주민이 받아들이면 (POST /act → action=play) 섬이 레이싱 센터를 그 주민과 한 판으로 연다
//  - 레이스 순간(초록불 · 선두 바뀜 · 결승 · 그만둠) → POST /npcs/{code}/play → 주민 한마디 (노트, 없으면 LLM) → 레이스 화면에 띄움
//  - 결승이면 서버가 주민의 오늘 한 일("누군가와 카트 타서 졌음") · 친밀도 +5 를 남긴다 (다음에 말 걸면 그 얘기를 꺼냄)
//  - 결승엔 시간 차(gap)도 보내 소감이 "0.6초 차로 아까웠다" 처럼 구체적 · 섬에 돌아오면 recap 한마디 (설계 npc-play-friends 2)
// ============================================================

// 봇이 있어 같이 할 수 있는 놀이 (서버 NpcChatService.PLAYABLE 과 같음). 다른 놀이는 주민이 말로 미룬다
export const PLAYABLE = ['kart', 'battle'];
// 선두가 이보다 자주 바뀌면 한마디를 건너뜀 (서버도 4초 간격으로 막음)
export const LEAD_GAP_MS = 4000;

// 레이싱 센터 순간 (CompanionEvent) → 서버 순간 { event, won? } (주민 쪽에서 본 말: ahead 주민이 앞섬 · behind 내가 앞지름)
export function playEvent(e) {
  if (e?.kind === 'start') return { event: 'start' };
  if (e?.kind === 'lead') return { event: e.npcAhead ? 'ahead' : 'behind' };
  if (e?.kind === 'finish') {
    const gap = Number.isFinite(e.gapSec) && e.gapSec >= 0 ? Math.round(e.gapSec * 10) / 10 : null; // 소감 갈래(아슬아슬 · 크게)용, 보상엔 안 씀
    const out = gap === null ? { event: 'finish', won: !!e.npcWon } : { event: 'finish', won: !!e.npcWon, gap };
    // 배틀 (npc-play-friends 3): 순위 · 킬 · 주민이 나를 잡았나 (값이 있을 때만)
    for (const k of ['rank', 'npcRank', 'kills', 'npcKills']) if (Number.isInteger(e[k])) out[k] = e[k];
    if (e.byNpc) out.byNpc = true;
    return out;
  }
  if (e?.kind === 'quit') return { event: 'quit' };
  return null;
}

// 한 판: 순간을 서버에 보내고 대답 한마디를 say 로. send(code, body) → { speech, emotion, ended }
export class NpcPlay {
  constructor({ code, game, send, say, now = () => Date.now() }) {
    this.code = code;
    this.game = game;
    this.send = send;
    this.say = say;
    this.now = now;
    this.lastLead = -Infinity;
    this.done = false; // finish · quit 뒤엔 아무것도 안 보냄 (한 판에 한 번)
  }

  async on(e) {
    const ev = playEvent(e);
    if (!ev || this.done) return null;
    if (ev.event === 'ahead' || ev.event === 'behind') {
      const t = this.now();
      if (t - this.lastLead < LEAD_GAP_MS) return null;
      this.lastLead = t;
    }
    if (ev.event === 'finish' || ev.event === 'quit') this.done = true;
    try {
      const r = await this.send(this.code, { game: this.game, ...ev });
      if (r?.speech) this.say(r.speech, r.emotion);
      if (ev.event === 'finish' && r?.recap) this.recap = r.recap; // 섬으로 돌아오면 주민이 옆에서 한 번 더
      return r;
    } catch (err) {
      console.warn('주민 놀이 한마디 실패', err?.code || err);
      return null;
    }
  }
}
