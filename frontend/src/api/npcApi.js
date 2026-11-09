// ============================================================
//  🤖 LLM NPC 대화 API — 로그인 쿠키로 호출 (손님은 부르지 않음)
//  성격은 서버가 정하므로 NPC 코드 · 이번 말 · 최근 대화만 보냄
// ============================================================
import { call } from './v1.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';

const npc = (code) => `/npcs/${encodeURIComponent(code)}`;

export const npcApi = {
  // POST /api/v1/npcs/{code}/chat { message, history, clock } → 200 { npcCode, speech, emotion, intent, place, buttons[], end, speechId, mode, voice, bond }
  //  bond: 이 말까지 반영한 그 주민과의 친밀도 단계 (new · known · friend · close)
  //  clock: 섬 시계 "HH:mm" (NPC 가 아침인지 밤인지 알게)
  //  mode: talk(대화 모드, LLM) · rest(쉬는 모드: GPU 가 꺼졌거나 줄 → 미리 써 둔 노트로 바로 대답, 같이 하기 버튼 숨김)
  //  voice: 쉬는 모드 대답의 미리 만든 목소리 주소 (없으면 null → 브라우저 목소리)
  //  말로는 주민이 움직이지 않는다: intent(go_with · follow_me · bye · chat …)에 맞는 제안 buttons 만 온다 → 누르면 act
  //  Ollama 가 꺼져 있으면 503 NPC_UNAVAILABLE · 너무 잦으면 429 RATE_LIMITED
  //  모델을 처음 GPU 에 올릴 때는 오래 걸려서 넉넉히 기다림
  // NPC 마다 이 탭에서 첫 대화 한 번만 센다 (말 걸 때마다 보내지 않음)
  chat: (code, message, history, clock) => gaOnSuccess(call('POST', `${npc(code)}/chat`, { message, history, clock }, undefined, 60000),
    () => gaEvent('npc_interaction', { npc_code: code }, `npc_interaction:${code}`)),

  // POST /api/v1/npcs/{code}/act { action, place?, game?, clock } → 200 { ok, action, walk, place, followId, seq, speech, emotion, buttons[], end, speechId }
  //  대화창 버튼 행동 (go_walk · go_ride · follow · play · go_back · end). ok=false 면 주민이 거절한 것 (speech 가 거절 대사)
  //  walk: npcWalker 가 받는 걷기 (go_to · ride · follow · go_home · end) — 같은 알림이 섬 WebSocket 으로 나에게만도 옴 (seq 로 한 번만)
  act: (code, body) => call('POST', `${npc(code)}/act`, body, undefined, 15000),

  // POST /api/v1/npcs/{code}/play { game, event, won? } → 200 { speech, emotion, ended }
  //  같이 놀기 한 판의 순간 (start · ahead 주민이 앞섬 · behind 내가 앞지름 · finish(won 주민이 이김) · quit). 한마디는 노트, 없으면 LLM
  //  finish 면 서버가 주민의 오늘 한 일 · 친밀도 +5 를 남김. 같이 놀고 있지 않으면 빈 speech + ended
  play: (code, body) => call('POST', `${npc(code)}/play`, body, undefined, 20000),

  // GET /api/v1/npcs/plan?day=N → 200 { day, now, holds: { code: until }, linesVersion, days: { N: { rangi: [...] }, N+1: {...} } }
  //  주민 하루 계획표 (설계 5-4, 손님도 받음). 오늘에서 2일 넘게 떨어진 날 400 INVALID_DAY
  plan: (day) => call('GET', `/npcs/plan?day=${encodeURIComponent(day)}`, null, undefined, 10000),

  // GET /api/v1/npcs/lines → 200 { version, npcs: { code: { ei, mutter: { 묶음: [{ text, when }] }, passby: [...] } } } (혼잣말 · 지나가며 인사, 손님도)
  lines: () => call('GET', '/npcs/lines', null, undefined, 10000),

  // GET /api/v1/npcs/bonds → 200 { bonds: { rangi: 'friend', mongsil: 'new' } } (내 친밀도 단계, 회원만 — 친구 이상이면 지나가며 이름을 부름)
  bonds: () => call('GET', '/npcs/bonds', null, undefined, 10000),

  // GET /api/v1/npcs/notebook → 200 { day, minute, now, residents: [{ code, name, doing, state, at, start, end, bond: { stage, next, progress, met }, facts: [{ id, label, known, text? }],
  //  photo(아는 사이부터 수첩 사진), secret(친구부터 비밀 이야기), request: { label, state } | null (열린 부탁) }] }
  //  🗒️ 주민 수첩 (회원만, 설계 14-2 10단계): 있는 곳은 계획표 칸 · 알게 된 것은 대화에서 주민이 말해 준 사실만 text 가 옴
  notebook: () => call('GET', '/npcs/notebook', null, undefined, 10000),
  abandonRequest: (id) => call('DELETE', `/npcs/requests/${encodeURIComponent(id)}`, null, undefined, 10000),
  deleteSharedStory: (id) => call('DELETE', `/npcs/notebook/shared-stories/${encodeURIComponent(id)}`, null, undefined, 10000),
  disableSharedStories: () => call('POST', '/npcs/notebook/shared-stories/off', null, undefined, 10000),

  // POST /api/v1/npcs/{code}/greet → 200 { npcCode, speech, emotion, voice } (6인방이 먼저 말 걸기, 설계 npc-play-friends 1)
  //  speech 가 비면 조용히 (시간 제한: 같은 주민 3분 · 아무 주민 1분, 자는 중, 6인방 아님). voice: 미리 만든 목소리 주소 | null
  greet: (code) => call('POST', `${npc(code)}/greet`, null, undefined, 5000),

  // POST /api/v1/npcs/{code}/hold → 200 { held, until } (대화창을 열면 모든 화면에서 주민이 멈춤, 설계 5-5). 한 사람 몫 3분 · 그 뒤 5분은 held=false
  hold: (code) => call('POST', `${npc(code)}/hold`, null, undefined, 5000),

  // GET /api/v1/npcs/{code}/mode → 200 { mode: talk | rest, now, buttons: { go_walk | go_ride | follow | play: { state: ok | soon | no, until, clock, when, doing, note, speech } }, promise,
  //  request: { state: new | open | ready | done | gift, kind, label, item } }
  //  대화창을 열 때 (자리는 안 잡음). soon: 잠 · 일 칸 → 회색 + 풀리는 시각 · no: GPU 쉼 등 → 회색 + 주민다운 이유 한 줄 (설계 14-2 9단계)
  mode: (code) => call('GET', `${npc(code)}/mode`, null, undefined, 5000),

  // POST /api/v1/npcs/{code}/promise { action: 'go_walk', place } → 200 { action, place, at, clock, when, speech, emotion }
  //  [🤙 약속 잡기 ▸ 장소]: 그 버튼이 soon 일 때만 (아니면 409 NPC_NO_PROMISE). 약속 시각에 섬에 있으면 주민이 먼저 말 걸고 같이 감
  promise: (code, body) => call('POST', `${npc(code)}/promise`, body, undefined, 10000),

  // POST /api/v1/npcs/{code}/request → 200 { state, speech, emotion, label, bells, coinBalance, gift, bond, speechId }
  //  🙋 [부탁 있어?] (설계 14-2 11단계): asked 새 부탁 · wait 아직 · done 끝냄(냥 · 친밀도 +3) · none 오늘은 없음 · gift 단짝 선물.
  //  냥은 서버가 정함 (본문 없음). 하루(섬 날짜) 한 번
  request: (code) => call('POST', `${npc(code)}/request`, null, undefined, 15000),

  // POST /api/v1/npcs/{code}/report { speech, mode, note?, reason? } → 200 { ok } (주민 대사 신고 → 운영팀 목록)
  report: (code, body) => call('POST', `${npc(code)}/report`, body, undefined, 10000),

  // 미리 만든 노트 목소리 (대답의 voice 주소, "/api/v1/npcs/{code}/voice/{파일}") → Blob. 파일이 없으면 404
  prebaked: (url) => call('GET', String(url).replace(/^\/api\/v1/, ''), null, undefined, 10000, { responseType: 'blob' }),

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

  // ---- 내 화면에서만 주민 꾸미기 (설계 14-3, 회원만 · 섬에 안 알림) ----
  // GET /api/v1/npcs/looks → 200 { looks: [{ code, vehicleId, vehicleRevision, nickname }] } (꾸민 주민만)
  looks: () => call('GET', '/npcs/looks', null, undefined, 10000),
  // GET /api/v1/npcs/looks/vehicles → 200 { items: [{ id, name, revision, thumbUrl, colors }] } (주민 몸으로 고를 수 있는 내 앞모습 캐릭터 탈것)
  lookVehicles: () => call('GET', '/npcs/looks/vehicles', null, undefined, 10000),
  // PUT /api/v1/npcs/{code}/look { vehicleId, nickname } → 200 { look, reaction: { speech, emotion } | null } (처음 별명이면 주민 한마디)
  //  400 INVALID_NPC_NICKNAME · 400 NPC_LOOK_NOT_CHARACTER · 404 DRAWN_VEHICLE_NOT_FOUND (남의 것 · 지운 것)
  saveLook: (code, body) => call('PUT', `${npc(code)}/look`, body, undefined, 10000),
  // DELETE /api/v1/npcs/{code}/look → 204 ([원래대로])
  resetLook: (code) => call('DELETE', `${npc(code)}/look`, null, undefined, 10000),
};
