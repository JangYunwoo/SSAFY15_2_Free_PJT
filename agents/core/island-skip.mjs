// 섬 WebSocket hello 의 skip: 실행기가 읽지 않는 사건은 서버가 이 접속에 보내지 않게 한다 (Island.hello → Resident.skipFishing).
// 100명이면 다른 사람 낚시 단계 중계(t:fishing)가 받은 메시지의 약 40% 였다 (ai-perf-20261112e). 메시지마다 압축 해제 · JSON 해석 비용이 든다.
// 실행기가 이 사건을 쓰기 시작하면 여기서 빼야 한다 (test/island-skip.test.mjs 가 확인).
export const HELLO_SKIP = Object.freeze(['fishing']);
