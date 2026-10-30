import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Seokchon lake exposes one explicit Rubber Duck viewing interaction', () => {
  const landmarks = read('../src/game/landmarks.js');
  assert.match(landmarks, /rubberDuck\(M, SEOKCHON_LAKES\[1\]/);
  assert.match(landmarks, /seokchonLakePoint\(SEOKCHON_LAKES\[1\], 0, 1\.08\)/);
  assert.match(landmarks, /label: '러버덕 바라보기'/);
  assert.match(landmarks, /storyEvent: 'RUBBER_DUCK_VIEWED'/);
});

test('the Rubber Duck dialog completes only the active final step', () => {
  const engine = read('../src/game/engine.js');
  assert.match(engine, /storyEvent === 'RUBBER_DUCK_VIEWED'/);
  assert.match(engine, /\['CLUE_JAMSIL', 'EXPLORE_FINAL_LANDMARK'\]\.includes\(mainStory\.snapshot\.currentStep\)/);
  assert.match(engine, /mainStory\.rubberDuckViewed\(\)/);
  assert.match(engine, /kind === 'rubber_duck'[\s\S]*storyEvent === 'RUBBER_DUCK_VIEWED'/);
});

test('chapter six is a clue combination followed by one Rubber Duck view', () => {
  const story = read('../src/game/mainStory.js');
  assert.match(story, /6: \[\['COMBINE_CLUES', '다섯 단서 조합'\], \['CLUE_JAMSIL', '석촌호수 러버덕 보기'\]/);
  assert.match(story, /석촌호수 러버덕 사진/);
  assert.doesNotMatch(story, /서울 명소 6곳·남산 탐험|남산 봉수대 불씨/);
});
