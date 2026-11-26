// AI NPC 대화 동시 요청. 실행: performance/run/k6.sh npc-load <mock|llm> <label>
//
// 실제 경로 (backend npc/NpcController.java · NpcChatService.java):
//   POST /api/v1/npcs/{code}/chat {message, history, clock} → {speech, emotion, intent, mode:"talk"|"rest", ...}
//   LLM 호출은 Tomcat 요청 스레드에서 동기로 돈다 (스트리밍 없음 → 첫 토큰 시간 TTFT 는 잴 수 없다).
//   mode:"talk" = LLM 이 답함 · mode:"rest" = 미리 써 둔 쪽지로 답함 (LLM 꺼짐 · 실패 · 자리 없음일 때의 대체 경로)
//
// 두 가지로 나눠 잰다.
//   mock  서버를 NPC_MODE=relay (연결된 GPU PC 없음)로 띄운다 → 모든 대답이 rest. LLM 을 뺀 백엔드 처리만 잰다.
//   llm   서버를 NPC_MODE=direct 로 띄운다 → 이 PC 의 Ollama 가 답한다 (유료 API 아님 · 비용 0).
// 동시 요청 수를 1 → 2 → 3 → 5 → (조건부 10) 으로 올리며 단계마다 따로 기록한다.
//
// 서버 제한: 한 사람당 NPC 대화 20회/분 (NPC_CHAT_LIMIT), 쓰기 60회/분. 그래서 요청 사이를 3.5초 이상 띄운다.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE_URL, intEnv, numEnv } from '../lib/config.js';
import { loginAll, jsonAuthed } from '../lib/auth.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const MODE = __ENV.TEST_PROFILE || 'mock'; // 서버를 어떻게 띄웠는지 기록용 (mock | llm)
const LEVELS = (__ENV.LEVELS || '1,2,3,5').split(',').map((s) => parseInt(s, 10)).filter(Boolean);
const LEVEL_SECONDS = intEnv('LEVEL_SECONDS', 60);
const GAP = intEnv('LEVEL_GAP', 10);
const PAUSE = numEnv('PAUSE', 3.5);
const TIMEOUT = __ENV.NPC_TIMEOUT || '60s'; // 화면(frontend/src/api/npcApi.js)과 같은 60초

// people/*.json 에 "llm": true 인 주민 (LLM 으로 답하는 주민만)
const NPCS = ['actor', 'catchball', 'chicken', 'claw', 'dohyun', 'fish', 'fruit', 'garden', 'gunner', 'jinuk', 'locks', 'parade', 'seoa', 'seohyun', 'woojoo', 'yujin'];
// 종류를 섞는다 (같은 프롬프트만 반복하지 않게). 80자 제한 안
const PROMPTS = [
  ['greet', '안녕하세요! 오늘 기분 어때요?'],
  ['activity', '지금 뭐 하고 계세요?'],
  ['memory', '아까 제가 한 말 기억나요?'],
  ['directions', '여기서 한강 쪽으로 가려면 어떻게 가요?'],
  ['situation', '이 동네에서 요즘 재미있는 일 있어요?'],
  ['smalltalk', '점심은 뭐 드셨어요? 저는 아직 못 먹었어요.'],
];

const chatMs = new Trend('npc_chat_ms');
const talkRate = new Rate('npc_talk_rate'); // LLM 이 실제로 답한 비율 (rest 로 떨어지면 내려간다)
const okRate = new Rate('npc_ok');
const speechChars = new Trend('npc_speech_chars');
const limited = new Counter('npc_rate_limited');
const errors = new Counter('npc_errors');

const scenarios = {};
const thresholds = { npc_ok: ['rate>0.99'] };
let start = 0;
for (const n of LEVELS) {
  scenarios[`c${n}`] = { executor: 'constant-vus', vus: n, duration: `${LEVEL_SECONDS}s`, startTime: `${start}s`, gracefulStop: '70s', tags: { level: `c${n}` } };
  start += LEVEL_SECONDS + GAP;
  thresholds[`npc_chat_ms{level:c${n}}`] = ['p(95)>=0'];
  thresholds[`npc_chat_ms{level:c${n},mode:talk}`] = ['p(95)>=0'];
  thresholds[`npc_chat_ms{level:c${n},mode:rest}`] = ['p(95)>=0'];
  thresholds[`npc_talk_rate{level:c${n}}`] = ['rate>=0'];
}
export const options = { scenarios, thresholds, summaryTrendStats, setupTimeout: '5m' };

export function setup() {
  return { cookies: loginAll(Math.max(...LEVELS)) };
}

export default function (data) {
  const cookie = data.cookies[(exec.vu.idInTest - 1) % data.cookies.length];
  const npc = NPCS[(exec.vu.idInTest * 7 + exec.vu.iterationInScenario) % NPCS.length];
  const [kind, message] = PROMPTS[(exec.vu.idInTest + exec.vu.iterationInScenario) % PROMPTS.length];
  const res = http.post(`${BASE_URL}/api/v1/npcs/${npc}/chat`, JSON.stringify({ message, history: [], clock: '14:00' }),
    { headers: jsonAuthed(cookie), tags: { name: 'npc.chat', kind }, timeout: TIMEOUT });
  if (res.status === 429) {
    limited.add(1);
    sleep(PAUSE);
    return;
  }
  const ok = check(res, { 'NPC 대답 200': (r) => r.status === 200, '대사가 있음': (r) => r.status === 200 && String(r.json('speech') || '').length > 0 });
  okRate.add(ok);
  if (!ok) {
    errors.add(1, { status: String(res.status) });
    // 첫 실패 몇 건만 상태와 오류 코드를 남긴다 (본문 · 쿠키는 남기지 않는다)
    if (exec.vu.iterationInScenario < 2) console.error(`NPC 실패 ${npc} status=${res.status} code=${res.status >= 400 && res.status < 600 ? res.json('code') : res.error_code}`);
    sleep(PAUSE);
    return;
  }
  const mode = res.json('mode') === 'rest' ? 'rest' : 'talk';
  chatMs.add(res.timings.duration, { mode });
  talkRate.add(mode === 'talk');
  speechChars.add(String(res.json('speech')).length, { mode });
  sleep(PAUSE);
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'npc-load', profile: MODE, levels: LEVELS, levelSeconds: LEVEL_SECONDS, pauseSeconds: PAUSE,
    promptKinds: PROMPTS.map((p) => p[0]), npcs: NPCS.length, timeout: TIMEOUT, baseUrl: BASE_URL,
    model: __ENV.NPC_MODEL_LABEL || '', label: __ENV.TEST_LABEL || '', startedAt: __ENV.TEST_STARTED_AT || '',
  });
}
