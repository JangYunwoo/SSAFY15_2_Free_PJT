import { call } from './v1.js';

export const storyApi = {
  discoveries: () => call('GET', '/me/place-discoveries'),
  discoverVisit: (placeCode) => call('POST', '/me/place-discoveries/visit', { placeCode }),
  progress: () => call('GET', '/me/main-story'),
  optIn: () => call('POST', '/me/main-story/opt-in'),
  meetKimssafy: () => call('POST', '/me/main-story/events/kimssafy-met'),
  tutorialComplete: () => call('POST', '/me/main-story/events/tutorial-complete'),
  failure: () => call('POST', '/me/main-story/events/failure'),
  license: () => call('POST', '/me/main-story/license'),
  combineClues: () => call('POST', '/me/main-story/events/combine-clues'),
};
