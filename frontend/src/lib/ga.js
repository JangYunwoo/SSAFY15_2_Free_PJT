// ============================================================
//  Google Analytics 4 — 방문 · 참여 시간 · 기기 · 유입 경로 + 게임 콘텐츠 이벤트
//  - 측정 ID 는 VITE_GA_MEASUREMENT_ID (운영 빌드 .env.production 에만). 없으면 아무것도 하지 않음
//    → 개발 PC(npm run dev) 데이터가 운영 통계에 섞이지 않음
//  - 개인정보 · 닉네임 · 로그인 id · 플레이어 id 는 보내지 않음. 콘텐츠 코드(트랙 · 퀘스트 · NPC) 정도만
//  - 같은 경기 · 작업 · 퀘스트는 이 탭에서 한 번만 (key 로 중복 방지)
//  - 실패해도 조용히 넘어감: 통계 때문에 게임이 멈추면 안 됨
// ============================================================

const ID = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GA_MEASUREMENT_ID) || '';
const sent = new Set();
let started = false;

export const gaEnabled = () => !!ID && typeof window !== 'undefined';

/** 게임 화면을 열 때 한 번 (관리자 화면에서는 부르지 않음) */
export function initGa() {
  if (!gaEnabled() || started) return;
  started = true;
  try {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); }; // eslint-disable-line prefer-rest-params
    window.gtag('js', new Date());
    // 광고 개인화 · 구글 신호(교차 기기 추적)는 쓰지 않음
    window.gtag('config', ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID)}`;
    document.head.appendChild(s);
  } catch { /* 통계 실패는 무시 */ }
}

/** 이벤트 하나. key 를 주면 이 탭에서 같은 key 는 한 번만 */
export function gaEvent(name, params = {}, key = null) {
  if (!gaEnabled()) return false;
  if (key) {
    if (sent.has(key)) return false;
    sent.add(key);
  }
  try {
    window.gtag?.('event', name, params);
    return true;
  } catch {
    return false;
  }
}

/** promise 가 성공하면 이벤트를 보내고 결과는 그대로 돌려준다 (API 도우미에 끼우는 용도) */
export function gaOnSuccess(promise, fn) {
  return promise.then((result) => {
    try { fn(result); } catch { /* 무시 */ }
    return result;
  });
}
