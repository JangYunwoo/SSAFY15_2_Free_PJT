import test from 'node:test';
import assert from 'node:assert/strict';
import { MainStory, mainStory } from '../src/game/mainStory.js';

const snapshot = {
  enabled: true,
  enrolled: true,
  kimssafyTutorialEnabled: true,
  currentChapter: 6,
  currentStep: 'COMBINE_CLUES',
  assistLevel: 0,
  phases: [1, 2, 3, 4, 5, 6].map((chapter) => ({ chapter, status: chapter < 6 ? 'COMPLETED' : 'ACTIVE' })),
  unlockedContent: ['MAP', 'RACING', 'PROPERTY', 'AI_CREATION', 'CLUE_HUNT'],
};

test('main story exposes six phases, unlocks, and the clue action from server state', async () => {
  const api = {
    progress: async () => snapshot,
    combineClues: async () => ({ ...snapshot, currentStep: 'EXPLORE_FINAL_LANDMARK' }),
  };
  const story = new MainStory(api);
  let changes = 0;
  story.subscribe(() => { changes += 1; });
  story.setOwner('player-1');
  const loaded = await story.refresh();

  assert.equal(loaded.phases.length, 6);
  assert.equal(story.unlocked('AI_CREATION'), true);
  assert.equal(story.unlocked('SECRET_STUDIO'), false);
  assert.deepEqual(story.presentation().buttons, [{ action: 'main_story_combine_clues', label: '보물 단서 조합하기' }]);

  await story.combineClues();
  assert.equal(story.get().currentStep, 'EXPLORE_FINAL_LANDMARK');
  assert.ok(changes >= 3);
});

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

test('an existing account can explicitly opt in before Kimssafy starts the story', async () => {
  const calls = [];
  const story = new MainStory({
    optIn: async () => { calls.push('opt-in'); return { enabled: true, enrolled: true, currentStep: 'ARRIVE_GWANGHWAMUN' }; },
  });
  story.setOwner('existing-account');

  const snapshot = await story.optIn();
  assert.equal(snapshot.enrolled, true);
  assert.equal(snapshot.currentStep, 'ARRIVE_GWANGHWAMUN');
  assert.deepEqual(calls, ['opt-in']);
});

test('phase one tasks close naturally and require returning to Kimssafy between tasks', async () => {
  const story = new MainStory({
    completeGwanghwamunTour: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'RETURN_AFTER_TOUR' }),
    mapOpened: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'RETURN_AFTER_MAP' }),
    localNpcTalked: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'RETURN_AFTER_LOCAL' }),
  });
  story.snapshot = { ...snapshot, currentChapter: 1, currentStep: 'TOUR_GWANGHWAMUN' };
  assert.deepEqual(story.presentation().buttons, [{ action: 'main_story_accept', label: '알겠어, 다녀올게' }]);
  await story.completeTour();
  assert.equal(story.get().currentStep, 'RETURN_AFTER_TOUR');
  await story.mapOpened();
  assert.equal(story.get().currentStep, 'RETURN_AFTER_MAP');
  await story.localNpcTalked();
  assert.equal(story.get().currentStep, 'RETURN_AFTER_LOCAL');
});

test('livelihood onboarding explains and routes every job before vehicle creation', () => {
  const expected = {
    TRY_DELIVERY: 'main_story_job_delivery',
    TRY_MINIGAME: 'main_story_job_minigame',
    TRY_FISHING: 'main_story_job_fishing',
    TRY_FARMING: 'main_story_job_farming',
    CREATE_FIRST_VEHICLE: 'main_story_create_vehicle',
    EQUIP_FIRST_VEHICLE: 'main_story_equip_vehicle',
  };
  for (const [currentStep, action] of Object.entries(expected)) {
    mainStory.snapshot = { ...snapshot, currentChapter: currentStep.startsWith('TRY_') ? 2 : 3, currentStep };
    const view = mainStory.presentation();
    assert.equal(view.buttons[0].action, action);
    assert.match(view.speech, /배달|미니게임|낚시|농사|자동차/);
  }
});
