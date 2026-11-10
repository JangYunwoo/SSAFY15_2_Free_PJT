// ============================================================
//  미니게임 제목 · 조작 힌트 · 결과 제목 · 소개 문구를 현재 언어로
//  - 각 게임의 static meta 는 한국어(기본 언어) 그대로 두고, 화면에 보일 때만 번역 키(miniTitle_<id> …)를 찾는다
//  - 키가 없는 게임(배틀로얄 · 서바이벌 등)은 meta 의 값을 그대로 쓴다 → 등록만 하면 한국어로는 전처럼 보인다
//  - meta.params 가 있으면 문구 안 {값} 에 넣는다 (자물쇠 찾기의 벌점 · 목표, 비행기 편명)
// ============================================================
import { i18n } from '../../i18n.js';
import { INTRO } from './intro.js';

const pick = (key, fallback, params, t) => {
  const text = t(key, params);
  return text === key ? fallback : text;
};

/** 게임 이름 (상단 HUD · 소개 화면 · 주민 위치 표시) */
export const miniTitle = (meta, t = i18n.t) => pick(`miniTitle_${meta?.id}`, meta?.title || '', meta?.params || {}, t);
/** 키보드 조작 힌트 */
export const miniHint = (meta, t = i18n.t) => pick(`miniHint_${meta?.id}`, meta?.hint || '', meta?.params || {}, t);
/** 결과 창 제목: 게임이 판마다 정한 resultTitle(이미 번역됨)이 static meta 와 다르면 그것, 아니면 meta 기본값의 번역 */
export const miniResultTitle = (meta, staticMeta = meta, t = i18n.t) => {
  if (meta?.resultTitle && meta.resultTitle !== staticMeta?.resultTitle) return meta.resultTitle;
  return pick(`miniResult_${meta?.id}`, meta?.resultTitle || t('miniFinishDefault'), meta?.params || {}, t);
};
/** 소개 문장 목록 (intro.js 의 lines 를 '|' 로 이은 키) · 없으면 intro.js 의 한국어 */
export function miniIntroLines(id, t = i18n.t) {
  const key = `miniIntro_${id}`;
  const text = t(key);
  if (text !== key) return text.split('|');
  return INTRO[id]?.lines || null;
}
