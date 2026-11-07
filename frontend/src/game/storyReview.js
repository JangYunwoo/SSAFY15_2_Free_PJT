import { storyApi } from '../api/storyApi.js';
import { stepTitle } from './mainStory.js';
import { i18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

/**
 * 스토리 검토 모드 (2번작업 추가 1장). 관리자가 켠 관리자 · QA 계정만 서버가 enabled=true 를 준다.
 * 화면은 서버 값만 믿고, 넘기기도 서버가 다시 확인한다 (꺼지면 403).
 */

/** 버튼 줄을 보일까: 모드 켜짐 + 본편 진행 중(피날레 전) + 메인 스토리 등록 · 큰 지도 · 건물 안 · 첫 튜토리얼이 아님 */
export function reviewBarVisible(review, snapshot, { inside = false, mapBig = false, firstTutorial = false } = {}) {
  if (!review?.enabled || !review.available) return false;
  if (inside || mapBig || firstTutorial) return false;
  return !!snapshot?.enabled && !!snapshot.enrolled;
}

/** 작은 자리 표시: "2장 · 배달" 또는 "3막 · …" (t · language 를 주면 그 언어로 · 영어는 단계 코드로 읽히는 제목) */
export function reviewLabel(review, t = i18n.t, language = i18n.get()) {
  if (!review) return '';
  if (review.act) return review.actTitle ? englishContent(review.actTitle, { language, code: review.act, fallback: 'Act' }) : review.act;
  if (!review.chapter) return '';
  return t('storyReviewChapter', { chapter: review.chapter, title: englishContent(stepTitle(review.step), { language, code: review.step, fallback: 'Story step' }) });
}

export class StoryReview {
  constructor(api = storyApi) {
    this.api = api; this.state = null; this.owner = null; this.busy = false; this.listeners = new Set(); this.generation = 0;
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.state;
  emit() { for (const fn of this.listeners) fn(this.state); }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.owner = owner; this.state = null; this.generation += 1; this.emit();
  }
  async refresh() {
    if (!this.owner) return null;
    const generation = this.generation;
    const state = await this.api.reviewMode().catch(() => ({ enabled: false }));
    if (generation !== this.generation) return this.state;
    this.state = state; this.emit(); return state;
  }
  /** 한 칸 넘기기 → 새 자리. 화면이 본 자리(from)를 같이 보내 두 번 눌러도 한 칸만 간다. */
  async step(direction, onMoved) {
    if (this.busy || !this.state?.enabled) return this.state;
    this.busy = true; this.emit();
    const generation = this.generation;
    try {
      const state = await this.api.reviewStep(direction, this.state.position);
      if (generation !== this.generation) return this.state;
      this.state = state;
      if (state?.changed) await onMoved?.();
      return state;
    } catch (error) {
      if (error?.status === 403) this.state = { enabled: false };
      throw error;
    } finally {
      this.busy = false; this.emit();
    }
  }
}

export const storyReview = new StoryReview();
