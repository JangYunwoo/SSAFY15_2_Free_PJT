import test from 'node:test';
import assert from 'node:assert/strict';
import { ARRIVAL_SHOTS, TOUR_SHOTS, shotsSeconds, openSide, STEPS, SKIP_NOTE, TALK_GOAL, tutorialScript } from '../src/game/firstTutorialScript.js';
import ko from '../src/i18n/locales/ko.js';

test('첫 튜토리얼 컷신: 장면마다 카메라 이동 3~6초 · 전체 이동 시간 1분 30초 이내', () => {
  for (const s of [...ARRIVAL_SHOTS, ...TOUR_SHOTS]) {
    assert.ok(s.secs >= 3 && s.secs <= 6, `${s.id} ${s.secs}초`);
    assert.ok(s.line && s.line.length <= 90, `${s.id} 자막`);
  }
  assert.ok(shotsSeconds(ARRIVAL_SHOTS) + shotsSeconds(TOUR_SHOTS) <= 90);
});

test('첫 튜토리얼 장면 순서: 도착 → 인사 → (말 걸기) → 지도 별 · 낚시 · 농사 · 팔기 · 꾸미기 · 로또 · 집 · 수상택시 · 폰 택시 · 친구와 사진 → 다시 역', () => {
  assert.deepEqual(ARRIVAL_SHOTS.map((s) => s.id), ['arrive', 'greet']);
  assert.deepEqual(TOUR_SHOTS.map((s) => s.id), ['hello', 'map', 'fish', 'farm', 'sellFish', 'sellCrop', 'market', 'salon', 'boutique', 'lotto', 'realty', 'loan', 'taxi', 'cab', 'photo', 'back']);
  assert.deepEqual(STEPS, ['ARRIVAL', 'TALK', 'TOUR', 'DONE']); // 서버 TutorialService.STEPS 와 같음
  // 로또 대사는 실제 규칙(매일 오후 5시 · 1등 4,000냥 · 은행에서 받기)과 같게
  const lotto = TOUR_SHOTS.find((s) => s.id === 'lotto').line;
  for (const word of ['500냥', '오후 5시', '1등이 꼭', '4,000냥', '은행에 와서 받아']) assert.ok(lotto.includes(word), word);
  assert.match(SKIP_NOTE, /튜토리얼 다시 보기/);
  assert.ok(TALK_GOAL.pc.includes('E') && TALK_GOAL.touch.includes('말 걸기'));
});

test('가게 문 앞 바깥 방향: 걸을 수 있는 쪽', () => {
  const south = openSide((x, z) => z > 0, 0, 0); // 남쪽(+z)만 트임
  assert.ok(south.z > 0.9, JSON.stringify(south));
  const west = openSide((x) => x < 0, 0, 0);
  assert.ok(west.x < -0.9, JSON.stringify(west));
});

test('영어 튜토리얼은 같은 장면과 규칙을 영어로 제공한다', () => {
  const english = tutorialScript('en-US');
  assert.deepEqual(english.arrivalShots.map((shot) => shot.id), ARRIVAL_SHOTS.map((shot) => shot.id));
  assert.deepEqual(english.tourShots.map((shot) => shot.id), TOUR_SHOTS.map((shot) => shot.id));
  assert.match(english.talkGoal.pc, /WASD/);
  assert.match(english.talkGoal.touch, /Talk/);
  assert.doesNotMatch([
    english.speaker, english.stationName, english.skipNote,
    ...Object.values(english.talkGoal),
    ...english.arrivalShots.flatMap((shot) => [shot.line, shot.badge || '']),
    ...english.tourShots.flatMap((shot) => [shot.line, shot.badge || '']),
  ].join(' '), /[가-힣]/);
  assert.equal(tutorialScript('ko-KR').tourShots, TOUR_SHOTS);
});

test('폰 택시 · 사진 장면: 실제 기능(폰 🚕 택시 앱 · 📷 카메라 앱)을 가리키고, 사진은 화면에만 보여 줌', async () => {
  const { readFileSync } = await import('node:fs');
  const cab = TOUR_SHOTS.find((s) => s.id === 'cab'), photo = TOUR_SHOTS.find((s) => s.id === 'photo');
  assert.match(cab.line, /폰/); assert.match(cab.line, /택시/);
  assert.match(photo.line, /사진/); assert.match(photo.line, /추억/);
  const phone = readFileSync(new URL('../src/components/Phone.jsx', import.meta.url), 'utf8');
  assert.match(phone, /id: 'cab', labelKey: 'phoneAppCab', icon: '🚕'/, '폰에 택시 앱');
  assert.match(phone, /id: 'camera', labelKey: 'phoneAppCamera', icon: '📷'/, '폰에 카메라 앱');
  assert.equal(ko.phoneAppCab, '택시');
  assert.equal(ko.phoneAppCamera, '카메라');
  const card = readFileSync(new URL('../src/components/FirstTutorial.jsx', import.meta.url), 'utf8');
  assert.match(card, /\['🚕', 'tutorialAppTaxi'\]/, '카드 속 택시 앱 아이콘이 폰과 같음');
  const dir = readFileSync(new URL('../src/game/firstTutorial.js', import.meta.url), 'utf8');
  assert.match(dir, /this\.snap = this\.env\.capture\?\.\(\)/, '찰칵한 순간 화면');
  assert.doesNotMatch(dir, /upload|fetch\(|localStorage/, '사진은 저장 · 업로드하지 않음');
});

// 컷신 위쪽 이모지 알림(🏦 대출 → 🏠 내 집 같은 badge)은 뺐다 (2026-11-05 · 대사로 충분)
test('first tutorial cutscenes show no emoji badge above the scene', async () => {
  const { readFileSync } = await import('node:fs');
  for (const lang of ['ko-KR', 'en-US']) {
    const s = tutorialScript(lang);
    for (const shot of [...s.arrivalShots, ...s.tourShots]) assert.equal(shot.badge, undefined, `${lang} ${shot.id}`);
  }
  const view = readFileSync(new URL('../src/components/FirstTutorial.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /ft-badge|shot\.badge/);
  assert.doesNotMatch(css, /\.ft-badge|ftBadge/);
});
