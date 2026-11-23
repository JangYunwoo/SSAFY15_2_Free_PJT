// @covers frontend/src/components/LanguageSelector.jsx
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditCatalogs, createI18n, i18n, LANGUAGES, localizedErrorMessage, normalizeLocale, resolveLocale, useI18n } from '../src/i18n.js';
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

test('locale registry normalizes regional tags and gives unknown foreign browsers English', () => {
  assert.equal(normalizeLocale('ko-KR'), 'ko');
  assert.equal(normalizeLocale('EN_us'), 'en');
  assert.equal(normalizeLocale('en_Latn_US'), 'en');
  assert.equal(normalizeLocale('fr-FR'), null);
  assert.equal(resolveLocale('en-US', 'ko-KR'), 'en');
  assert.equal(resolveLocale('unsupported', 'en-GB'), 'en');
  assert.equal(resolveLocale('', 'fr-FR'), 'en');
  assert.equal(resolveLocale('', ''), 'ko');
});

test('catalogs have the same translation keys', () => {
  assert.deepEqual(auditCatalogs(), {
    ko: { missing: [], extra: [] },
    en: { missing: [], extra: [] },
  });
  assert.deepEqual(auditCatalogs({
    ko: { messages: { plain: '기본', 'items.one': '{count}개', 'items.other': '{count}개' } },
    ar: { messages: { 'items.other': '{count}', 'items.few': '{count}', typo: 'extra' } },
  }, 'ko'), {
    ko: { missing: [], extra: [] },
    ar: { missing: ['plain'], extra: ['typo'] },
  });
});

test('i18n persists locale safely, interpolates, formats, and updates the document language', () => {
  const saved = new Map([['language', 'en-US']]);
  const root = {};
  let notifications = 0;
  const instance = createI18n({
    storage: { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    browserLocale: 'ko-KR',
    documentElement: root,
  });
  assert.equal(instance.get(), 'en');
  assert.equal(root.lang, 'en-US');
  assert.equal(instance.t('missing-{name}', { name: 'key' }), 'missing-key');
  assert.equal(instance.t('missing-{name}'), 'missing-{name}');
  assert.equal(instance.tn('residents', 1), '1 resident');
  assert.equal(instance.tn('residents', 3), '3 residents');
  assert.equal(instance.tn('continue', 1), 'Continue');
  assert.equal(instance.tn('missing', 3), 'missing.other');
  assert.equal(instance.formatNumber(1234.5), '1,234.5');
  const unsubscribe = instance.subscribe(() => { notifications += 1; });
  assert.equal(instance.set('ko-KR'), true);
  assert.equal(instance.set('ko'), false);
  assert.equal(instance.set('fr-FR'), false);
  unsubscribe();
  assert.equal(notifications, 1);
  assert.equal(saved.get('language'), 'ko');
  assert.equal(root.lang, 'ko-KR');
  assert.equal(root.dir, 'ltr');
  assert.equal(instance.tn('residents', 3), '주민 3명');
  assert.equal(instance.set('en'), true);
  assert.equal(notifications, 1);
  assert.match(instance.formatDate(new Date('2026-11-04T00:00:00Z'), { timeZone: 'UTC' }), /2026/);
});

test('blocked browser storage does not break locale selection', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const instance = createI18n({ storage: blocked, browserLocale: 'en-GB', documentElement: null });
  assert.equal(instance.get(), 'en');
  assert.doesNotThrow(() => instance.set('ko'));
  assert.equal(instance.get(), 'ko');
});

test('English mode never leaks unknown Korean API errors', () => {
  const messages = {
    errorNetwork: 'Network error', errorInvalidResponse: 'Invalid response', errorSessionChanged: 'Session changed',
    errorDuplicateTab: 'Duplicate tab', errorServerRoomsFull: 'Rooms full', errorGeneric: 'Try again', customFallback: 'Custom fallback',
  };
  const t = (key) => messages[key] || key;
  const before = i18n.get();
  try {
    i18n.set('en');
    assert.equal(localizedErrorMessage({ code: 'NETWORK', message: '연결 실패' }, t), 'Network error');
    assert.equal(localizedErrorMessage({ code: 'INVALID_RESPONSE', message: '잘못된 응답' }, t), 'Invalid response');
    assert.equal(localizedErrorMessage({ code: 'SESSION_CHANGED', message: '세션 변경' }, t), 'Session changed');
    assert.equal(localizedErrorMessage({ code: 'DUPLICATE_TAB', message: '중복 탭' }, t), 'Duplicate tab');
    assert.equal(localizedErrorMessage({ code: 'SERVER_ROOMS_FULL', message: '방 가득 참' }, t), 'Rooms full');
    assert.equal(localizedErrorMessage({ code: 'SOMETHING_NEW', message: '알 수 없는 오류' }, t), 'Try again');
    assert.equal(localizedErrorMessage(null, t, 'customFallback'), 'Custom fallback');
    i18n.set('ko');
    assert.equal(localizedErrorMessage({ code: 'SOMETHING_NEW', message: '알 수 없는 오류' }, t), '알 수 없는 오류');
  } finally { i18n.set(before); }
});

test('blocked localStorage getter falls back without throwing', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('blocked'); },
  });
  try {
    const instance = createI18n({ browserLocale: 'en-GB', documentElement: null });
    assert.equal(instance.get(), 'en');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('useI18n exposes the locale helpers to React consumers', () => {
  function Probe() {
    const value = useI18n();
    return React.createElement('span', null, [
      value.language,
      value.t('continue'),
      typeof value.tn,
      typeof value.formatNumber,
      typeof value.formatDate,
    ].join(':'));
  }
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), '<span>ko:이어하기:function:function:function</span>');
});

test('language selector opens a labelled picker and restores game focus after choosing a language', async () => {
  assert.deepEqual(LANGUAGES.map(({ code, flag }) => [code, flag]), [['ko', '/flags/kr.svg'], ['en', '/flags/us.svg']]);
  const selector = await readFile(new URL('../src/components/LanguageSelector.jsx', import.meta.url), 'utf8');
  assert.match(selector, /aria-expanded=\{open\} aria-controls=\{panelId\}/);
  assert.match(selector, /aria-labelledby=\{titleId\} hidden=\{!open\}/);
  assert.match(selector, /<h2 id=\{titleId\}>\{t\('languageSettings'\)\}<\/h2>/);
  assert.match(selector, /<span>\{item.label\}<\/span>/);
  assert.match(selector, /<img src=\{item\.flag\} alt=""/);
  assert.match(selector, /chooseLanguageSelectorPosition/);
  assert.match(selector, /\.mapWrap/);
  assert.match(selector, /new MutationObserver\(observeLayout\)/);
  assert.match(selector, /bounds\?\.width > 0 && bounds\?\.height > 0/);
  assert.match(selector, /event\.key !== 'Escape'/);
  assert.match(selector, /!root\.current\?\.contains\(event\.target\)/);
  assert.match(selector, /aria-pressed=\{language === item\.code\}/);
  assert.match(selector, /setLanguage\(item\.code\);\s*setOpen\(false\);\s*const focusTarget = inGame \? canvasRef\.current : trigger\.current;/);
  assert.match(selector, /focusTarget\?\.focus\(\{ preventScroll: true \}\)/);
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  // 언어 단추는 시작 화면(TitleScreen) · 섬 ☰ 메뉴(WorldHud)에만 — App 이 로딩 · 주민 만들기 · 미니게임 화면에 따로 띄우지 않음
  assert.doesNotMatch(app, /LanguageSelector/, 'no floating selector on loading, character making or minigames');
  const title = await readFile(new URL('../src/components/TitleScreen.jsx', import.meta.url), 'utf8');
  assert.match(title, /<span className="pill who"><button type="button" className="link-btn" onClick=\{onLogout\}>\{t\('logout'\)\}<\/button><\/span>\s*<LanguageSelector mode="title" inline \/>/, 'signed in, the title chip shows only logout with the flag right beside it');
  assert.doesNotMatch(title, /t\('honorific'\)/, 'the title chip no longer shows the avatar and nickname');
  assert.match(title, /\{!\(view === 'menu' && account\) && <LanguageSelector mode="title" \/>\}/, 'other title views keep the floating flag');
  assert.match(selector, /inHud \? 'in-hud' : inline \? 'inline' : inGame/);
  const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /<LanguageSelector mode=\{inside \? 'interior' : 'world'\} canvasRef=\{canvasRef\} inHud \/>/, 'on the island it sits in the ☰ menu');
  const order = ['id="bell"', '<HudMenu menuRef', 'className="hud-menu-items"', '<MusicToggle engine={engine} />', 'canvasRef={canvasRef} inHud', '</nav>', '</HudMenu>'].map((needle) => hud.indexOf(needle));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), `left column: coins → menu, with music → language inside the menu (${order})`);
  const music = await readFile(new URL('../src/components/MusicToggle.jsx', import.meta.url), 'utf8');
  assert.match(music, /data-keep-menu/, 'toggling music keeps the menu open so the new state shows');
  assert.match(music, /type="range"/, 'the island menu exposes one music volume slider');
  assert.doesNotMatch(music, /musicToggle\(\)/, 'the island menu no longer renders a separate music on/off button');
  assert.match(music, /setMusicVolume\(event\.currentTarget\.valueAsNumber \/ 100\)/, 'slider changes the shared island BGM volume');
  assert.match(hud, /!button\.hasAttribute\('data-keep-menu'\)/, 'the menu respects data-keep-menu');
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.music-control \{ display: grid; align-self: stretch; gap: 5px; width: 100%; box-sizing: border-box; \}/, 'the music slider card stretches to the same menu width as the other controls');
  assert.match(css, /#hud #bell, #hud \.language-trigger-pill, #hud \.hud-menu-toggle \{ min-height: 36px;/, 'the remaining left pills share one height');
  assert.match(selector, /\$\{open \? ' open' : ''\}/, 'the open picker marks its root');
  assert.match(css, /#hud \.language-selector\.in-hud \.language-picker \{ position: static;/, 'inside the scrolling menu the picker unfolds in place instead of floating');
  assert.match(css, /#bell \{ padding: 6px 16px; font-size: 16px; \}/, 'coins pill uses the same text size as the others');
  assert.match(css, /\.language-selector\.in-game \{[^}]*top: var\(--language-top, 26px\);[^}]*left:/);
  assert.doesNotMatch(css, /\.language-selector\.in-game \{[^}]*bottom:/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.language-selector\.in-game \.language-trigger \{[^}]*width: 36px;[^}]*height: 30px/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.language-selector\.in-game \.language-trigger img \{[^}]*width: 27px;[^}]*height: 18px/);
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
