import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COACH_STEPS, coachReady, coachSeen, markCoachSeen, coachSeenKey, bubblePlace } from '../src/game/coachMarksScript.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// Value: protects=첫 화면에서 미션 카드 → 미니맵 → 휴대폰을 차례로 짚고 대상 요소가 실제로 있음; fails_when=순서가 바뀌거나 data-coach 속성이 빠져 짚을 곳을 못 찾음; why_new=1103 첫 10분 이탈 개선; seam=script data + source contract; no_claim=실제 위치 계산 화면
test('짚는 순서와 대상: 미션 카드 → 미니맵 → 휴대폰, 대상이 화면 소스에 있음', () => {
  assert.deepEqual(COACH_STEPS.map((s) => s.id), ['mission', 'minimap', 'phone']);
  // 문구는 번역 키: 한국어는 한 줄(60자) · 터치 문구는 두 언어 모두 키보드 키 없음
  for (const s of COACH_STEPS) assert.ok(ko[s.title] && ko[s.line] && (!s.touch || ko[s.touch]), `${s.id} 한국어 문구`);
  for (const s of COACH_STEPS) assert.ok(ko[s.line].length <= 60 && (ko[s.touch] || '').length <= 60, `${s.id} 한 줄`);
  for (const s of COACH_STEPS) assert.doesNotMatch(ko[s.touch] || '', /[MP] 키/, `${s.id} 터치 문구에 키보드 키 없음`);
  for (const s of COACH_STEPS) assert.doesNotMatch(en[s.touch] || '', /\b(press|key) [MP]\b|\b[MP] key\b/i, `${s.id} 영어 터치 문구에 키보드 키 없음`);
  assert.match(src('../src/components/MainStoryCard.jsx'), /data-coach="mission"/);
  assert.match(src('../src/components/WorldHud.jsx'), /data-coach="minimap"/);
  assert.match(src('../src/components/WorldHud.jsx'), /id="phoneBtn"/);
});

test('화면 안내는 열 때 기록하고, 튜토리얼 다시 보기로 재출력하지 않는다', () => {
  const component = src('../src/components/CoachMarks.jsx');
  assert.match(component, /if \(open \|\| !ready \|\| coachSeen\(accountId\)\) return undefined/);
  assert.match(component, /setTimeout\(\(\) => \{\s*if \(coachSeen\(accountId\)\) return;\s*markCoachSeen\(accountId\);\s*setI\(0\);\s*setOpen\(true\);/);
  assert.match(src('../src/game/engine.js'), /if \(ft\.replay\) \{ tutorial\.resume\(\); return; \}/);
});

// Value: protects=튜토리얼 컷신 · 김싸피 대화 · 창이 열린 동안엔 띄우지 않음; fails_when=대화 중에 덮어 버림; why_new=1103; seam=pure function; no_claim=타이밍
test('뜨는 때: 월드에서 아무 창도 없고, 김싸피와 첫 대화(1장 첫 두 단계)를 끝낸 뒤', () => {
  const base = { mode: 'world' };
  const story = (currentStep) => ({ enabled: true, enrolled: true, status: 'ACTIVE', currentStep });
  assert.equal(coachReady(base, story('TOUR_GWANGHWAMUN')), true);
  assert.equal(coachReady(base, null), true, '스토리 없는 손님도 미니맵 · 휴대폰은 짚음');
  assert.equal(coachReady(base, story('ARRIVE_GWANGHWAMUN')), false);
  assert.equal(coachReady(base, story('REUNION_TALK')), false);
  for (const k of ['firstTutorial', 'touring', 'dialog', 'reunion', 'mapBig', 'phone', 'chatOpen']) assert.equal(coachReady({ ...base, [k]: {} }, null), false, k);
  assert.equal(coachReady({ mode: 'interior' }, null), false);
});

test('본 적 있음은 계정마다 · 저장소가 막혀도 오류 없음', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(coachSeen('a', storage), false);
  markCoachSeen('a', storage);
  assert.equal(box.get(coachSeenKey('a')), '1');
  assert.equal(coachSeen('a', storage), true);
  assert.equal(coachSeen('b', storage), false);
  assert.equal(coachSeenKey(null), 'coachmarks:v1:guest');
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(coachSeen('c', broken), false);
  assert.doesNotThrow(() => markCoachSeen('c', broken));
  assert.equal(coachSeen('c', broken), true);
});

test('말풍선 자리: 아래가 좁으면 위, 화면 밖으로 안 나감', () => {
  const view = { w: 800, h: 600 };
  const top = bubblePlace({ top: 10, bottom: 60, left: 300, width: 200, height: 50 }, view);
  assert.equal(top.below, true);
  const phone = bubblePlace({ top: 500, bottom: 590, left: 720, width: 70, height: 90 }, view);
  assert.equal(phone.below, false);
  assert.ok(phone.left + 300 <= 792 && phone.top >= 8);
});
