import test from 'node:test';
import assert from 'node:assert/strict';

import { mainStory } from '../src/game/mainStory.js';

test('main story presents hints only after the configured failure thresholds', () => {
  mainStory.snapshot = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true,
    currentStep: 'COMPLETE_FIRST_RACE', assistLevel: 0 };
  assert.doesNotMatch(mainStory.presentation().speech, /힌트|보조 옵션/);
  mainStory.snapshot.assistLevel = 1;
  assert.match(mainStory.presentation().speech, /힌트/);
  mainStory.snapshot.assistLevel = 2;
  assert.match(mainStory.presentation().speech, /보조 옵션/);
});

test('disabled Kimssafy tutorial falls back to the legacy flow', () => {
  mainStory.snapshot = { enabled: true, enrolled: true, kimssafyTutorialEnabled: false,
    currentStep: 'ARRIVE_GWANGHWAMUN', assistLevel: 0 };
  assert.equal(mainStory.presentation(), null);
});
