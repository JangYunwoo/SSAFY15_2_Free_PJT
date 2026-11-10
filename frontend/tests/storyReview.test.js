import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StoryReview, reviewBarVisible, reviewLabel } from '../src/game/storyReview.js';
import { reviewModeSummary, reviewReasonError } from '../admin/storyReviewText.js';

const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const on = { enabled: true, available: true, chapter: 2, step: 'TRY_DELIVERY', position: '2:TRY_DELIVERY', canPrev: true, canNext: true };
const story = { enabled: true, enrolled: true, status: 'ACTIVE', currentChapter: 2, currentStep: 'TRY_DELIVERY' };

// Value: protects=review buttons only show for review-mode accounts with main story in progress on the open world; fails_when=any gate is dropped; why_new=story review mode is new; seam=storyReview.js; no_claim=server authorization
test('review bar shows only when review mode is on and the main story is in progress', () => {
  assert.equal(reviewBarVisible(on, story), true);
  assert.equal(reviewBarVisible({ enabled: false }, story), false, '모드 꺼짐');
  assert.equal(reviewBarVisible(null, story), false);
  assert.equal(reviewBarVisible({ ...on, available: false }, story), false, '본편 완료');
  assert.equal(reviewBarVisible(on, { ...story, enrolled: false }), false, '메인 스토리 미등록');
  assert.equal(reviewBarVisible(on, null), false);
  assert.equal(reviewBarVisible(on, story, { inside: true }), false, '건물 안');
  assert.equal(reviewBarVisible(on, story, { mapBig: true }), false, '큰 지도');
  assert.equal(reviewBarVisible(on, story, { firstTutorial: true }), false, '첫 튜토리얼');
});

test('review label shows chapter and step title or act title', () => {
  assert.equal(reviewLabel(on), '2장 · 먹고살기 1/2 과일배달');
  assert.equal(reviewLabel({ enabled: true, act: 'ACT4', actTitle: '4막 · 사업' }), '4막 · 사업');
  assert.equal(reviewLabel({ enabled: true, chapter: 3, step: 'UNKNOWN_STEP' }), '3장 · UNKNOWN_STEP');
  assert.equal(reviewLabel(null), '');
});

// Value: protects=a press sends the seen position, refreshes the mission card only on change, and a 403 hides the bar; fails_when=from is dropped or refresh is skipped; why_new=review-step client is new; seam=StoryReview; no_claim=network retries
test('step sends the seen position, refreshes the story when moved, and turns off on 403', async () => {
  const calls = [];
  let reply = { ...on, position: '2:MEET_YUNA', step: 'MEET_YUNA', changed: true };
  const api = {
    reviewMode: async () => on,
    reviewStep: async (direction, from) => { calls.push([direction, from]); if (reply instanceof Error) throw reply; return reply; },
  };
  const review = new StoryReview(api);
  review.setOwner('me');
  await review.refresh();
  let refreshed = 0;
  await review.step('next', async () => { refreshed += 1; });
  assert.deepEqual(calls, [['next', '2:TRY_DELIVERY']]);
  assert.equal(refreshed, 1);
  assert.equal(review.get().position, '2:MEET_YUNA');

  reply = { ...review.get(), changed: false };
  await review.step('prev', async () => { refreshed += 1; });
  assert.equal(refreshed, 1, '바뀐 게 없으면 다시 받지 않음');

  reply = Object.assign(new Error('off'), { status: 403 });
  await assert.rejects(review.step('next'));
  assert.equal(review.get().enabled, false);
  assert.equal(review.busy, false);
});

// 2026-11-06: 오른쪽 위 '받은 퀘스트' 카드 · 관리자 스토리 검토 줄은 화면에서 숨김 (코드는 그대로) → 버그 단추 · ❗ 는 늘 고정 자리
test('quest card and review bar are hidden; the bug button and quest ! stay at their fixed spots', () => {
  const column = hud.indexOf('<div className={`hud-map-column');
  assert.ok(column >= 0);
  assert.doesNotMatch(hud, /<QuestTracker |<StoryReviewBar |reviewBar/);
  assert.equal(hud.match(/<QuestBang /g).length, 1, 'one QuestBang element');
  const bug = hud.indexOf('{bugButton}', column), bang = hud.indexOf('{questBang}', column);
  assert.ok(bug > column && bang > bug, 'bug button then quest ! outside the map column');
});

test('admin review mode text and reason check', () => {
  assert.equal(reviewReasonError(' '), null, '이유 입력 제거 (작업지시 6번): 비워도 됨');
  assert.equal(reviewReasonError('x'.repeat(501)), '사유는 500자 이내로 써 주세요.');
  assert.equal(reviewReasonError('대사 검토'), null);
  assert.match(reviewModeSummary({ enabled: true, enabledAt: '2026-10-31T00:00:00Z', reason: '대사 검토' }), /^켜짐 · .* · 사유: 대사 검토$/);
  assert.equal(reviewModeSummary({ enabled: false, allowed: false }), '꺼짐 · 정지 · 탈퇴한 계정에는 켤 수 없어요');
  assert.equal(reviewModeSummary({ enabled: false, allowed: true }), '꺼짐');
});
