import test from 'node:test';
import assert from 'node:assert/strict';
import { i18n, LANGUAGES } from '../src/i18n.js';

test('Korean and English can be selected', () => {
  assert.deepEqual(LANGUAGES.map(({ code }) => code), ['ko', 'en']);
  i18n.set('en'); assert.equal(i18n.t('continue'), 'Continue');
  i18n.set('ko');
  assert.equal(i18n.t('continue'), '이어하기');
  assert.equal(i18n.t('login'), '아이디 로그인');
  assert.equal(i18n.t('signup'), '회원가입');
  assert.equal(i18n.t('choose'), '회원 모습 고르기');
  assert.equal(i18n.t('missing-key'), 'missing-key');
});
