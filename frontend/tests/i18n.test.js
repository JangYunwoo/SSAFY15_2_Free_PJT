import test from 'node:test';
import assert from 'node:assert/strict';
import { i18n, LANGUAGES } from '../src/i18n.js';

test('Korean and English can be selected', () => {
  assert.deepEqual(LANGUAGES.map(({ code }) => code), ['ko', 'en']);
  i18n.set('en'); assert.equal(i18n.t('continue'), 'Continue');
  i18n.set('ko'); assert.equal(i18n.t('continue'), '이어하기');
  assert.equal(i18n.t('missing-key'), 'missing-key');
});
