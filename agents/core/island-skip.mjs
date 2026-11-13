// 섬 WebSocket hello 의 skip: 실행기가 읽지 않는 사건은 서버가 이 접속에 보내지 않게 한다 (Island.hello → Resident.skipFishing · skipRoster · skipTram).
// 100명이면 다른 사람 낚시 단계 중계(t:fishing)가 받은 메시지의 약 40% 였다 (ai-perf-20261112e). 메시지마다 압축 해제 · JSON 해석 비용이 든다.
// 실행기가 이 사건을 쓰기 시작하면 여기서 빼야 한다 (test/island-skip.test.mjs 가 확인).
// roster: 먼 주민의 대강 자리 (5초마다 · 약 2,700자). 실행기는 읽지 않는다 (가까운 · 중간 거리 주민은 state 로 받음).
// tram: 열차 자리 (0.2초마다 · 남은 메시지의 약 30%). 실행기는 열차를 기다리거나 탈 때만 쓴다(tram.mjs position) →
//   서버가 그때(tram.wait ~ 내림)만 보낸다. 받지 않는 게 아니라 '필요할 때만' 받는다.
export const HELLO_SKIP = Object.freeze(['fishing', 'roster', 'tram']);
/** 서버가 조건부로 계속 보내는 것 (실행기가 그때 읽는다): 사건 → 그때 */
export const SKIP_WHEN_IDLE = Object.freeze({ tram: '열차를 기다리거나 타고 있지 않을 때' });
