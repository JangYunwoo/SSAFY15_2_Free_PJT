// 부하 단계. 숫자는 SLO 가 아니라 첫 실험용 초기값이다.
// VU 는 "동시에 요청을 돌리는 가상 사용자"이지 게임 접속자 수가 아니다.
// 모든 단계에 올라가기(ramp-up) · 내려오기(ramp-down)가 있고, 시간 · VU 에 상한이 있다.
export const PROFILES = {
  smoke: { maxVus: 1, stages: [{ duration: '30s', target: 1 }] },
  baseline: { maxVus: 5, stages: [{ duration: '10s', target: 5 }, { duration: '1m', target: 5 }, { duration: '5s', target: 0 }] },
  load: { maxVus: 20, stages: [{ duration: '20s', target: 20 }, { duration: '3m', target: 20 }, { duration: '10s', target: 0 }] },
  high: { maxVus: 50, stages: [{ duration: '30s', target: 50 }, { duration: '5m', target: 50 }, { duration: '15s', target: 0 }] },
  // 한계 찾기: 앞 단계가 안정적일 때만. 25명씩 올리며 각 단계 90초 유지
  stress: {
    maxVus: 100,
    stages: [
      { duration: '20s', target: 25 }, { duration: '90s', target: 25 },
      { duration: '20s', target: 50 }, { duration: '90s', target: 50 },
      { duration: '20s', target: 75 }, { duration: '90s', target: 75 },
      { duration: '20s', target: 100 }, { duration: '90s', target: 100 },
      { duration: '20s', target: 0 },
    ],
  },
  // 오래 버티기: 20 VU 로 15분. 메모리 · 연결이 시간이 지나며 새는지 본다
  soak: { maxVus: 20, stages: [{ duration: '30s', target: 20 }, { duration: '15m', target: 20 }, { duration: '10s', target: 0 }] },
  soak60: { maxVus: 20, stages: [{ duration: '30s', target: 20 }, { duration: '60m', target: 20 }, { duration: '10s', target: 0 }] },
  // 100명 고정 (stress 에서 본 구간을 같은 조건으로 다시 재는 용도)
  peak: { maxVus: 100, stages: [{ duration: '30s', target: 100 }, { duration: '3m', target: 100 }, { duration: '15s', target: 0 }] },
  // 처리 한계 찾기: 생각 시간 없이(THINK_MAX=0) 계속 요청한다. 사람 수가 아니라 '동시에 처리 중인 요청 수'에 가깝다.
  // 사람별 읽기 상한(600회/분)에 걸리므로 측정 서버를 RATE_LIMIT_MAX_READ_REQUESTS 를 올려 띄운 뒤에만 쓴다.
  cap10: { maxVus: 10, stages: [{ duration: '10s', target: 10 }, { duration: '60s', target: 10 }, { duration: '5s', target: 0 }] },
  cap25: { maxVus: 25, stages: [{ duration: '10s', target: 25 }, { duration: '60s', target: 25 }, { duration: '5s', target: 0 }] },
  cap50: { maxVus: 50, stages: [{ duration: '10s', target: 50 }, { duration: '60s', target: 50 }, { duration: '5s', target: 0 }] },
  cap100: { maxVus: 100, stages: [{ duration: '10s', target: 100 }, { duration: '60s', target: 100 }, { duration: '5s', target: 0 }] },
  cap200: { maxVus: 200, stages: [{ duration: '10s', target: 200 }, { duration: '60s', target: 200 }, { duration: '5s', target: 0 }] },
  // 전 · 후 짧게 번갈아 재기용: 준비 운동 20초 · 1명 45초(대기 없는 순수 응답 시간) · 동시 50 을 30초
  warm25: { maxVus: 25, stages: [{ duration: '5s', target: 25 }, { duration: '20s', target: 25 }, { duration: '2s', target: 0 }] },
  one1: { maxVus: 1, stages: [{ duration: '1s', target: 1 }, { duration: '45s', target: 1 }] },
  cap50q: { maxVus: 50, stages: [{ duration: '5s', target: 50 }, { duration: '30s', target: 50 }, { duration: '2s', target: 0 }] },
};

export function profile() {
  const name = __ENV.TEST_PROFILE || 'smoke';
  const p = PROFILES[name];
  if (!p) throw new Error(`TEST_PROFILE 은 ${Object.keys(PROFILES).join(' | ')} 중 하나`);
  return { name, ...p };
}
