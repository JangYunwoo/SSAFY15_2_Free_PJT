import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { authEntryTarget, openAuthShortcut } from '../src/game/authShortcut.js';

test('게스트는 게임 메뉴에서 로그인·회원가입 진입점을 바로 연다', async () => {
  const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /!account\?\.authenticated/);
  assert.match(hud, /engine\?\.openAuth\(\)/);
  assert.match(hud, /로그인·회원가입/);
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

test('인증 진입점은 서버 설정에 따라 GitLab 또는 자체 로그인으로 연결된다', () => {
  assert.equal(authEntryTarget(null), null);
  assert.equal(authEntryTarget(false), 'login');
  assert.equal(authEntryTarget(true), 'gitlab');
});

test('시작 화면은 GitLab 설정을 확인한 뒤 올바른 인증 경로를 연다', async () => {
  const title = await readFile(new URL('../src/components/TitleScreen.jsx', import.meta.url), 'utf8');
  assert.match(title, /authEntryTarget\(gitlabEnabled\)/);
  assert.match(title, /location\.assign\('\/api\/v1\/auth\/gitlab\/start'\)/);
});
