// ============================================================
//  💌 주민 편지 퀘스트 API (회원만) — backend quest/LetterController · 새 퀘스트 1차
// ============================================================
import { call } from './v1.js';

export const letterApi = {
  // GET /me/letters → { letters: [{ code, sender, face, category, task, title, body, action, sentAt, done, reward(끝난 편지는 받은 냥 · 열린 편지는 끝내면 받을 고정 냥) }],
  //                     open, max, remaining, nextInSeconds(다음 편지까지 남은 초 · null = 더 못 받음) }
  //  열린 편지는 서버가 보낸 뒤의 증거(면허 합격 · 새로 그린 차 …)를 보고 done 으로 바꾼다
  list: () => call('GET', '/me/letters'),
  // POST /me/letters/next → 위와 같고 + sent (이번에 보낸 편지 code 목록 · 처음이면 첫 편지들을 한꺼번에)
  next: () => call('POST', '/me/letters/next'),
  // POST /me/letters/night-view → 위와 같고 + seen (+ reason: NOT_OPEN · NOT_EVENING · NOT_AT_NAMSAN) · 남산타워 전망대에서 내려올 때
  nightView: () => call('POST', '/me/letters/night-view'),
  // POST /me/letters/subway-ride { from, to } → 위와 같고 + ridden · 초록 순환열차에서 내릴 때 (순환열차 편지가 열려 있을 때만 부름)
  subwayRide: (from, to) => call('POST', '/me/letters/subway-ride', { from, to }),
};
