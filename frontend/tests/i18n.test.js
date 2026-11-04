// @covers frontend/src/components/LanguageSelector.jsx
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { i18n, LANGUAGES } from '../src/i18n.js';
import { chooseLanguageSelectorPosition } from '../src/components/languageSelectorPosition.js';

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
  assert.match(selector, /chooseLanguageSelectorPosition/);
  assert.match(selector, /\.main-story-card/);
  assert.match(selector, /\.mapWrap/);
  assert.match(selector, /new MutationObserver\(observeLayout\)/);
  assert.match(selector, /bounds\?\.width > 0 && bounds\?\.height > 0/);
  assert.match(selector, /event\.key === 'Escape'/);
  assert.match(selector, /!root\.current\?\.contains\(event\.target\)/);
  assert.match(selector, /aria-pressed=\{language === item\.code\}/);
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<LanguageSelector mode=\{mode\} \/>/);
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.language-selector\.in-game \{[^}]*top: 26px;[^}]*left:/);
  assert.doesNotMatch(css, /\.language-selector\.in-game \{[^}]*bottom:/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.language-selector\.in-game \.language-options button \{[^}]*width: 36px;[^}]*height: 30px/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.language-selector\.in-game \.language-options img \{[^}]*width: 28px;[^}]*height: 19px/);
});

test('language selector avoids the mission card as the viewport narrows', () => {
  const clock = { left: 20, right: 380, top: 20, bottom: 170 };
  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    mission: { left: 560, right: 980, top: 20, bottom: 110 },
    minimap: { left: 1120 },
    selectorWidth: 42,
    viewportWidth: 1400,
    leftHudBottom: 440,
  }), { left: '388px', top: '28px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    mission: { left: 370, right: 930, top: 20, bottom: 110 },
    minimap: { left: 990 },
    selectorWidth: 36,
    viewportWidth: 1100,
    leftHudBottom: 440,
  }), { left: '938px', top: '28px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    mission: { left: 200, right: 650, top: 20, bottom: 110 },
    minimap: { left: 690 },
    selectorWidth: 80,
    viewportWidth: 760,
    leftHudBottom: 440,
  }), { left: '20px', top: '448px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    viewportWidth: 500,
  }), { left: '388px', top: '28px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    minimap: { left: 450 },
    selectorWidth: 42,
    viewportWidth: 600,
  }), { left: '388px', top: '28px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock,
    mission: { left: 370, right: 500, top: 20, bottom: 110 },
    selectorWidth: 36,
    viewportWidth: 600,
  }), { left: '508px', top: '28px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock: { left: 740, right: 760, top: 20, bottom: 170 },
    selectorWidth: 80,
    viewportWidth: 760,
  }), { left: '672px', top: '178px' });

  assert.deepEqual(chooseLanguageSelectorPosition({
    clock: { left: 0, right: 700, top: 20, bottom: 170 },
    selectorWidth: 80,
    viewportWidth: 760,
    leftHudBottom: 100,
  }), { left: '8px', top: '178px' });
});
