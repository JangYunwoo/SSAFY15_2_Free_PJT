// ============================================================
//  🤖 LLM NPC 대화 API — 로그인 쿠키로 호출 (손님은 부르지 않음)
//  성격은 서버가 정하므로 NPC 코드 · 이번 말 · 최근 대화만 보냄
// ============================================================
import { call } from './v1.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';

const npc = (code) => `/npcs/${encodeURIComponent(code)}`;

export const npcApi = {
  // POST /api/v1/npcs/{code}/chat { message, history, clock } → 200 { npcCode, speech, emotion, action, place, followId, seq, speechId }
  //  clock: 섬 시계 "HH:mm" (NPC 가 아침인지 밤인지 알게)
  //  Ollama 가 꺼져 있으면 503 NPC_UNAVAILABLE · 너무 잦으면 429 RATE_LIMITED
  //  모델을 처음 GPU 에 올릴 때는 오래 걸려서 넉넉히 기다림
  // NPC 마다 이 탭에서 첫 대화 한 번만 센다 (말 걸 때마다 보내지 않음)
  //  trip: NPC 가 같이 가자고 제안(action offer)한 뒤 고른 방법 { place, mode: 'walk' | 'ride' } → action go_to | ride
  chat: (code, message, history, clock, trip) => gaOnSuccess(call('POST', `${npc(code)}/chat`, trip ? { message, history, clock, trip } : { message, history, clock }, undefined, 60000),
    () => gaEvent('npc_interaction', { npc_code: code }, `npc_interaction:${code}`)),

  // DELETE /api/v1/npcs/{code}/seat → 204. 대화창을 닫으면 대화 자리를 다음 사람에게 (안 불러도 1분 뒤 비워짐)
  leave: (code) => call('DELETE', `${npc(code)}/seat`, null, undefined, 5000),

  // POST /api/v1/npcs/{code}/listen (multipart audio) → 200 { text }. 목소리 서비스가 꺼져 있으면 503 NPC_VOICE_UNAVAILABLE
  listen: (code, blob) => {
    const form = new FormData();
    form.append('audio', blob, 'speech.webm');
    return call('POST', `${npc(code)}/listen`, form, undefined, 30000);
  },

  // GET /api/v1/npcs/{code}/speech/{speechId}?part=n → audio/wav (방금 받은 대사의 n 번째 문장). 없는 문장 404 SPEECH_PART_NOT_FOUND · TTS 가 없으면 503
  speech: (code, speechId, part) => call('GET', `${npc(code)}/speech/${encodeURIComponent(speechId)}?part=${part}`, null, undefined, 30000, { responseType: 'blob' }),
};
