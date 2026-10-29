import { call } from './v1.js';

export const storyApi = {
  discoveries: () => call('GET', '/me/place-discoveries'),
  discoverVisit: (placeCode) => call('POST', '/me/place-discoveries/visit', { placeCode }),
  exploreCurrentArea: () => call('POST', '/me/place-discoveries/explore'),
  progress: () => call('GET', '/me/main-story'),
  optIn: () => call('POST', '/me/main-story/opt-in'),
  pause: () => call('POST', '/me/main-story/pause'),
  resume: () => call('POST', '/me/main-story/resume'),
  meetKimssafy: () => call('POST', '/me/main-story/events/kimssafy-met'),
  completeGwanghwamunTour: () => call('POST', '/me/main-story/events/gwanghwamun-tour-complete'),
  mapOpened: () => call('POST', '/me/main-story/events/map-opened'),
  localNpcTalked: () => call('POST', '/me/main-story/events/local-npc-talked'),
  tutorialComplete: () => call('POST', '/me/main-story/events/tutorial-complete'),
  failure: () => call('POST', '/me/main-story/events/failure'),
  licenseTest: () => call('POST', '/me/main-story/license/test'),
  license: (attemptId) => call('POST', '/me/main-story/license', { attemptId }),
  combineClues: () => call('POST', '/me/main-story/events/combine-clues'),
  acknowledgeCompletion: (chapter) => call('POST', `/me/main-story/completions/${chapter}/ack`),
  walkingChallenge: () => call('POST', '/me/main-story/events/walking-challenge'),
};
