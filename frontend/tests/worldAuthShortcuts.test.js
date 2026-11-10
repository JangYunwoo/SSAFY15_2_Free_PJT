import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { authEntryTarget, authenticatedAccount, openAuthShortcut, refreshAuthenticatedAccount } from '../src/game/authShortcut.js';

test('게스트는 게임 메뉴에서 로그인·회원가입 진입점을 바로 연다', async () => {
  const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /!account\?\.authenticated/);
  assert.match(hud, /engine\?\.openAuth\(\)/);
  assert.match(hud, /t\('hudAuth'\)/);
});

test('실내에서 인증 화면을 열면 기존 퇴장 정리를 먼저 수행한다', async () => {
  const engine = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /leaveShop\(\(\) => beginAuth\(\(change\) => change\(\)\), 'title'\)/);
  assert.match(engine, /if \(destination === 'world'\) \{ setMode\('world'\); snapCamera\(\); \}/);
});

test('인증 바로가기는 진행 중 기능을 멈춘 뒤 인증 진입 화면으로 전환한다', () => {
  const calls = [], actions = {
    stopQuest: () => calls.push('quest'), stopStory: () => calls.push('story'), click: () => calls.push('click'),
    setTitleView: (view) => calls.push(`view:${view}`),
    transition: (change) => { calls.push('transition'); change(); },
    setMode: (mode) => calls.push(`mode:${mode}`), titleShot: (shot) => calls.push(`shot:${shot}`),
  };
  openAuthShortcut(actions);
  assert.deepEqual(calls, ['quest', 'story', 'click', 'view:auth', 'transition', 'mode:title', 'shot:home']);
});

test('게임 메뉴 인증 진입점은 GitLab 설정과 무관하게 아이디 로그인을 연다', () => {
  assert.equal(authEntryTarget(), 'login');
});

test('만료된 계정 객체는 로그인된 계정으로 취급하지 않는다', () => {
  const active = { id: 1, nickname: '주민', authenticated: true };
  assert.equal(authenticatedAccount(null), null);
  assert.equal(authenticatedAccount({ ...active, authenticated: false }), null);
  assert.equal(authenticatedAccount(active), active);
});

test('시작 화면 계정 새로고침은 관리자 닉네임 변경을 반영하고 만료 세션을 지운다', async () => {
  const current = { id: 'p1', nickname: 'Han', authenticated: true };
  let changed = null, expired = 0;
  assert.equal(await refreshAuthenticatedAccount({
    api: { me: async () => ({ player: { id: 'p1', nickname: '한주민' } }) }, current,
    onChanged: async (me) => { changed = me; }, onExpired: () => { expired += 1; },
  }), 'changed');
  assert.equal(changed.player.nickname, '한주민');
  assert.equal(expired, 0);

  assert.equal(await refreshAuthenticatedAccount({
    api: { me: async () => { throw Object.assign(new Error('끝난 세션'), { status: 401 }); } }, current,
    onChanged: () => {}, onExpired: () => { expired += 1; },
  }), 'expired');
  assert.equal(expired, 1);
  assert.equal(await refreshAuthenticatedAccount({
    api: { me: async () => { throw new Error('offline'); } }, current,
    onChanged: () => {}, onExpired: () => { expired += 1; },
  }), 'unavailable');
  assert.equal(expired, 1, '네트워크 오류는 로그인 상태를 지우지 않는다');
});

test('시작 화면은 아이디 로그인·회원가입을 항상 보이고 GitLab도 함께 제공한다', async () => {
  const title = await readFile(new URL('../src/components/TitleScreen.jsx', import.meta.url), 'utf8');
  assert.match(title, /authEntryTarget\(\)/);
  assert.match(title, />\{t\('login'\)\}<\/button>/);
  assert.match(title, />\{t\('signup'\)\}<\/button>/);
  assert.match(title, /location\.assign\('\/api\/v1\/auth\/gitlab\/start'\)/);
});

test('회원 모습 고르기는 아직 주민을 안 만든 회원에게만 보인다', async () => {
  const title = await readFile(new URL('../src/components/TitleScreen.jsx', import.meta.url), 'utf8');
  assert.match(title, /\{account && !saved && <button[^>]*>\{t\('choose'\)\}<\/button>\}/);
  assert.match(title, /onNew=\{startIntro\}/);
});

test('GitLab 버튼은 위 전체 폭, 아이디 로그인과 회원가입은 아래 한 줄에 배치된다', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.title-menu \{[^}]*width: min\(480px, 100%\)/);
  assert.match(css, /\.title-account \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.title-account \.btn \{[^}]*white-space: nowrap/);
  assert.match(css, /\.title-account \.btn\.green \{ grid-column: 1 \/ -1; grid-row: 1; \}/);
  assert.match(css, /\.title-account \.btn:not\(\.green\) \{ grid-row: 2; \}/);
});
