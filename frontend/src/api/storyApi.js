import { call } from './v1.js';

export const storyApi = {
  discoveries: () => call('GET', '/me/place-discoveries'),
  discoverVisit: (placeCode) => call('POST', '/me/place-discoveries/visit', { placeCode }),
  progress: () => call('GET', '/me/main-story'),
  optIn: () => call('POST', '/me/main-story/opt-in'),
};
