import { useEffect, useSyncExternalStore } from 'react';
import { toast } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';
import { storyReview, reviewBarVisible, reviewLabel } from '../game/storyReview.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

/**
 * 스토리 검토 모드 ◀ 이전 · 다음 ▶ (관리자가 켠 관리자 · QA 계정, 메인 스토리 진행 중일 때만).
 * 우상단 지도 열에서 「받은 퀘스트」 카드 바로 아래에 놓여 미니맵 · 퀘스트 카드와 겹치지 않는다.
 * 누르면 서버가 한 칸 옮기고(보상 없음), 메인 미션 카드 · 안내 · 대사는 진행을 다시 받아 바로 바뀐다.
 */
export default function StoryReviewBar({ inside = false, mapBig = false, firstTutorial = false }) {
  const { t } = useI18n();
  const review = useSyncExternalStore((fn) => storyReview.subscribe(fn), storyReview.get);
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  // 스스로 진행해도 자리가 맞게: 메인 스토리 단계가 바뀌면 검토 상태도 다시 받는다
  useEffect(() => { void storyReview.refresh().catch(() => {}); }, [snapshot?.currentChapter, snapshot?.currentStep, snapshot?.status]);
  if (!reviewBarVisible(review, snapshot, { inside, mapBig, firstTutorial })) return null;
  const busy = storyReview.busy;
  const go = (direction) => storyReview.step(direction, () => mainStory.refresh())
    .catch((e) => toast(localizedErrorMessage(e, i18n.t, 'reviewBarFailed')));
  return <div className="story-review-bar" role="group" aria-label={t('reviewBarAria')}>
    <button type="button" onClick={() => go('prev')} disabled={busy || !review.canPrev} aria-label={t('reviewBarPrevAria')}>◀ {t('reviewBarPrev')}</button>
    <small title={t('reviewBarTitle')}>{reviewLabel(review)}</small>
    <button type="button" onClick={() => go('next')} disabled={busy || !review.canNext} aria-label={t('reviewBarNextAria')}>{t('reviewBarNext')} ▶</button>
  </div>;
}
