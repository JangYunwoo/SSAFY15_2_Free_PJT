import { call } from './v1.js';

export const onboardingApi = {
  get: () => call('GET', '/me/onboarding'),
  start: () => call('POST', '/me/onboarding/start'),
  skip: () => call('POST', '/me/onboarding/skip'),
  restart: () => call('POST', '/me/onboarding/restart'),
};
