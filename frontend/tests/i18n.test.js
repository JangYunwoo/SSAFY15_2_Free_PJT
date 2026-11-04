// @covers frontend/src/components/LanguageSelector.jsx
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

test('language selector shows flags only and collapses inside the game', async () => {
  assert.deepEqual(LANGUAGES.map(({ code, flag }) => [code, flag]), [['ko', '/flags/kr.svg'], ['en', '/flags/us.svg']]);
  const selector = await readFile(new URL('../src/components/LanguageSelector.jsx', import.meta.url), 'utf8');
  assert.match(selector, /aria-label="언어\(Language\)"/);
  assert.doesNotMatch(selector, /<select/);
  assert.doesNotMatch(selector, />언어\(Language\)<\/span>/);
  assert.match(selector, /inGame && !open \? flagButton\(active, true\)/);
  assert.match(selector, /<img src=\{item\.flag\} alt=""/);
  assert.match(selector, /clock\.getBoundingClientRect\(\)/);
  assert.match(selector, /bounds\.right \+ 14/);
  assert.match(selector, /event\.key === 'Escape'/);
  assert.match(selector, /!root\.current\?\.contains\(event\.target\)/);
  assert.match(selector, /aria-pressed=\{language === item\.code\}/);
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<LanguageSelector mode=\{mode\} \/>/);
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.language-selector\.in-game \{[^}]*top: 26px;[^}]*left:/);
  assert.doesNotMatch(css, /\.language-selector\.in-game \{[^}]*bottom:/);
});
