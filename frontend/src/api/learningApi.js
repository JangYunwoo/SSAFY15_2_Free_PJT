import { call, newKey } from './v1.js';

export const learningApi = {
  state: () => call('GET', '/me/learning', null, null, 8000),
  start: (durationMinutes, key = newKey()) => call('POST', '/me/learning/sessions', { durationMinutes }, key, 8000),
  claim: (sessionId, key = newKey()) => call('POST', `/me/learning/sessions/${encodeURIComponent(sessionId)}/claim`, null, key, 8000),
};
