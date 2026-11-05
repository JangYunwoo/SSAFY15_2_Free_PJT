import { i18n } from '../i18n.js';

// 그리기 · AI 생성 작업실 화면 글자 도우미 (7단계 영문화)
//  서버 · 엔진이 준 안내(한국어)는 한국어 화면에선 그대로, 영어 화면에선 한글이 없을 때만 그대로 · 있으면 번역 키로
const HANGUL = /[\uAC00-\uD7A3]/;

/** 받은 안내 한 줄: 한국어면 예전처럼 (message || fallback) · 영어면 한글 섞인 글을 englishKey 로 바꿈 */
export function shownMessage(message, fallbackKey, englishKey = fallbackKey) {
  if (i18n.get() === 'ko') return message || (fallbackKey ? i18n.t(fallbackKey) : message);
  if (message && !HANGUL.test(message)) return message;
  return englishKey ? i18n.t(englishKey) : '';
}

// AI 생성 작업 상태 → 글자 (api/generationApi.js JOB_LABEL 과 같은 한국어)
const JOB_KEYS = {
  QUEUED: 'aiGenJobQueued', PREPROCESSING: 'aiGenJobPreprocessing', GENERATING: 'aiGenJobGenerating',
  STYLING: 'aiGenJobStyling', OPTIMIZING: 'aiGenJobOptimizing', VALIDATING: 'aiGenJobValidating',
  SUCCEEDED: 'aiGenJobSucceeded', FAILED: 'aiGenJobFailed', TIMEOUT: 'aiGenJobTimeout', CANCELLED: 'aiGenJobCancelled',
};
export const jobLabel = (status) => (JOB_KEYS[status] ? i18n.t(JOB_KEYS[status]) : undefined);

// 판 위 안내 글 (components/drawGuide.js guideText 와 같은 한국어)
export function guideTextKey(subject, front) {
  if (front) return 'drawGuideFront';
  return subject === 'ride' ? 'drawGuideRide' : 'drawGuideSide';
}

// 예상 시간 (vehicle/creationFlow.js formatDuration 과 같은 한국어) · 모르면 '약 1분'
export function durationText(seconds) {
  if (!seconds) return i18n.t('aiGenAboutMinute');
  if (seconds < 60) return i18n.t('aiGenAboutSeconds', { count: Math.round(seconds) });
  return i18n.t('aiGenAboutMinutes', { count: Math.round(seconds / 60) });
}

// 작품 · 그림 종류 이름과 안내 (data/market.js MARKET_KINDS · game/drawingDesigns.js DRAWING_KINDS 와 같은 한국어)
const MARKET_KIND_KEYS = {
  top: ['marketKindTop', 'creatorHintTop'], furniture: ['marketKindFurniture', 'creatorHintFurniture'],
  hair: ['marketKindHair', 'creatorHintHair'], car: ['marketKindCar', 'creatorHintCar'],
};
export const marketKindText = (kind, info) => {
  const keys = MARKET_KIND_KEYS[kind];
  return keys ? { name: i18n.t(keys[0]), hint: i18n.t(keys[1]) } : { name: info?.name, hint: info?.hint };
};
const DRAWING_KIND_KEYS = {
  top: ['drawKindTop', 'drawHintTop'], hair: ['drawKindHair', 'drawHintHair'], furniture: ['drawKindFurniture', 'drawHintFurniture'],
};
export const drawingKindText = (kind, info) => {
  const keys = DRAWING_KIND_KEYS[kind];
  return keys ? { name: i18n.t(keys[0]), hint: i18n.t(keys[1]) } : { name: info?.name, hint: info?.hint };
};
