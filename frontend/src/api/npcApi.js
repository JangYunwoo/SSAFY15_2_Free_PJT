// ============================================================
//  🤖 LLM NPC 대화 API — 로그인 쿠키로 호출 (손님은 부르지 않음)
//  성격은 서버가 정하므로 NPC 코드 · 이번 말 · 최근 대화만 보냄
// ============================================================
import { call } from './v1.js';

export const npcApi = {
  // POST /api/v1/npcs/{code}/chat → 200 { npcCode, speech, emotion }
  //  Ollama 가 꺼져 있으면 503 NPC_UNAVAILABLE · 너무 잦으면 429 RATE_LIMITED
  //  모델을 처음 GPU 에 올릴 때는 오래 걸려서 넉넉히 기다림
  chat: (code, message, history) => call('POST', `/npcs/${encodeURIComponent(code)}/chat`, { message, history }, undefined, 60000),
};
