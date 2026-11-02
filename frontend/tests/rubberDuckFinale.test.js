import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LANDMARKS, SEOKCHON_LAKES, seokchonLakeD } from '../src/game/seoulMap.js';
import { RUBBER_DUCK_SPOT, insideRubberDuckSpot, rubberDuckStep } from '../src/game/rubberDuckSpot.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

// Value: protects=#16 the final duck view completes by stepping into a visible ground circle in front of the duck; fails_when=spot moves into water/behind the duck or E-dialog becomes the trigger again; why_new=1101 #16 replaces the dialog trigger; seam=rubberDuckSpot.js + engine wiring; no_claim=server position validation
test('the Rubber Duck viewing spot sits on the south lakeside walkway in front of the duck', () => {
  const site = LANDMARKS.find((l) => l.id === 'seokchon');
  const lake = SEOKCHON_LAKES[1];
  const lx = RUBBER_DUCK_SPOT.x - site.x, lz = RUBBER_DUCK_SPOT.z - site.z;
  const d = seokchonLakeD(lake, lx, lz);
  assert.ok(d > 1 && d < 1.12, `spot must be on the walkway ring, got ${d}`); // 물이 아닌 둘레 산책로
  assert.ok(lz > lake.z + lake.rz * 0.8, 'spot is on the south shore (in front of the duck)');
  assert.ok(Math.abs(lx - lake.x) < 1.5, 'spot faces the duck');
  assert.ok(RUBBER_DUCK_SPOT.r >= 1.5, 'big ground circle');
  assert.equal(insideRubberDuckSpot(RUBBER_DUCK_SPOT.x + 1, RUBBER_DUCK_SPOT.z), true);
  assert.equal(insideRubberDuckSpot(RUBBER_DUCK_SPOT.x + RUBBER_DUCK_SPOT.r + 0.1, RUBBER_DUCK_SPOT.z), false);
});

test('only the active final step shows the duck circle', () => {
  assert.equal(rubberDuckStep({ status: 'ACTIVE', currentChapter: 6, currentStep: 'CLUE_JAMSIL' }), true);
  assert.equal(rubberDuckStep({ status: 'ACTIVE', currentChapter: 6, currentStep: 'EXPLORE_FINAL_LANDMARK' }), true);
  assert.equal(rubberDuckStep({ status: 'ACTIVE', currentChapter: 6, currentStep: 'COMBINE_CLUES' }), false);
  assert.equal(rubberDuckStep({ status: 'COMPLETED', currentChapter: 6, currentStep: 'COMPLETED' }), false);
});

test('entering the circle records the view and guidance targets the spot', () => {
  const engine = read('../src/game/engine.js');
  assert.match(engine, /insideRubberDuckSpot\(player\.position\.x, player\.position\.z, target\)/);
  assert.match(engine, /mainStory\.rubberDuckViewed\(\)/);
  assert.match(engine, /kind === 'rubber_duck'\) \{\s*target = RUBBER_DUCK_SPOT;/);
  assert.doesNotMatch(engine, /storyEvent === 'RUBBER_DUCK_VIEWED'/);
});

test('chapter six is a clue combination followed by one Rubber Duck view', () => {
  const story = read('../src/game/mainStory.js');
  assert.match(story, /6: \[\['COMBINE_CLUES', '다섯 단서 조합'\], \['CLUE_JAMSIL', '석촌호수 러버덕 보기'\]/);
  assert.match(story, /석촌호수 러버덕 사진/);
  assert.doesNotMatch(story, /서울 명소 6곳·남산 탐험|남산 봉수대 불씨/);
});
