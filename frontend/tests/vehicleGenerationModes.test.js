// @covers frontend/src/components/GaragePanel.jsx
// @covers frontend/src/components/AiModePicker.jsx
// @covers frontend/src/components/AiGenerationView.jsx
// @covers frontend/src/styles/vehicleCreation.css
// AI 자동차 2단계 베타: "게임 디자인 자동차" / "실제 자동차" 두 모드가 화면 · 요청 · 복구 · 분석에서 분리되는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createCreationOptions, normalizeOptions } from '../src/vehicle/creationFlow.js';
import {
  currentMode, GEN_MODE, isPhotoMode, modeParams, modeWire, normalizeV2, requestMode, V2_MODES, v2On,
} from '../src/vehicle/generationModes.js';
import { captureVehicleDrawings } from '../src/vehicle/drawingInputs.js';
import { createJob, watchJob } from '../src/api/generationApi.js';
import { invalidateSession } from '../src/api/v1.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const BASE = { flowEnabled: true, ai: { available: true, costCoins: 300, estimatedSeconds: 60 } };
const BETA = { ...BASE, ai: { ...BASE.ai, v2: { enabled: true, modes: ['GAME_DESIGN', 'REALISTIC_PHOTO'] } } };
const ready = async (raw) => { const s = createCreationOptions(async () => raw); await s.refresh('acc'); return s.get(); };
const garage = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/vehicleCreation.css', import.meta.url), 'utf8');

test('구버전 · 비베타 응답은 모드 카드 없이 기존 화면, 베타 응답만 두 모드', async () => {
  const old = await ready(BASE);
  assert.deepEqual(old.ai.v2, { enabled: false, modes: [] }, '구버전 응답(v2 필드 없음)도 처리');
  assert.equal(v2On(old, true), false);

  const off = await ready({ ...BASE, ai: { ...BASE.ai, v2: { enabled: false, modes: [] } } });
  assert.equal(v2On(off, true), false);

  const beta = await ready(BETA);
  assert.equal(v2On(beta, true), true);
  assert.deepEqual(beta.ai.v2.modes, ['GAME_DESIGN', 'REALISTIC_PHOTO']);
  assert.equal(v2On(beta, false), false, '새 진입 화면이 꺼지면(폰 차고 등) 예전 화면');

  const broken = createCreationOptions(async () => { throw new Error('down'); });
  await broken.refresh('acc');
  assert.equal(v2On(broken.get(), true), false, '설정을 못 받으면 기존 안전 경로');
  assert.equal(v2On({ status: 'loading', ai: null }, true), false);
});

test('이상한 v2 값은 꺼진 것으로 · 모르는 모드와 LEGACY 는 카드에서 빠진다', () => {
  assert.deepEqual(normalizeV2({ enabled: 'yes', modes: V2_MODES }), { enabled: false, modes: [] });
  assert.deepEqual(normalizeV2({ enabled: true, modes: ['LEGACY', 'ULTRA'] }), { enabled: false, modes: [] });
  assert.deepEqual(normalizeV2({ enabled: true, modes: ['REALISTIC_PHOTO', 'X'] }), { enabled: true, modes: ['REALISTIC_PHOTO'] });
  assert.deepEqual(normalizeOptions({ flowEnabled: true, ai: { v2: null } }).ai.v2, { enabled: false, modes: [] });
});

test('복구한 작업의 모드가 우선이고(새로고침 · 재로그인), 다시 만들기는 고른 모드를 지킨다', () => {
  assert.equal(currentMode(null, { mode: 'REALISTIC_PHOTO' }, true), 'REALISTIC_PHOTO');
  assert.equal(currentMode('GAME_DESIGN', { mode: 'REALISTIC_PHOTO' }, true), 'REALISTIC_PHOTO');
  assert.equal(currentMode('GAME_DESIGN', null, true), 'GAME_DESIGN', '작업을 비운 뒤(다시 만들기)에도 같은 모드');
  assert.equal(currentMode('GAME_DESIGN', { mode: 'LEGACY' }, true), 'GAME_DESIGN', 'LEGACY 작업은 모드를 바꾸지 않는다');
  assert.equal(currentMode('GAME_DESIGN', { mode: 'GAME_DESIGN' }, false), null, '베타가 꺼지면 모드 없음 (예전 화면)');
  assert.equal(currentMode('REALISTIC_PHOTO', null, true, ['GAME_DESIGN']), null, '서버가 허용하지 않는 모드는 고를 수 없다');
  assert.equal(currentMode('LEGACY', null, true), null);
  assert.equal(requestMode('GAME_DESIGN', true), 'GAME_DESIGN');
  assert.equal(requestMode('GAME_DESIGN', false), undefined, '비베타 화면은 mode 를 보내지 않는다');
  assert.equal(requestMode('LEGACY', true), undefined);
  assert.equal(isPhotoMode(GEN_MODE.PHOTO), true);
  assert.equal(isPhotoMode(GEN_MODE.GAME), false);
});

test('분석 이벤트에는 소문자 mode 만 남고 모르는 값은 버린다', () => {
  assert.deepEqual(modeParams('GAME_DESIGN'), { mode: 'game_design' });
  assert.deepEqual(modeParams('REALISTIC_PHOTO'), { mode: 'realistic_photo' });
  assert.deepEqual(modeParams('LEGACY'), { mode: 'legacy' });
  assert.deepEqual(modeParams('<script>'), {});
  assert.deepEqual(modeParams(undefined), {});
  assert.equal(modeWire('game_design'), null, '정해진 enum 값만');
});

test('createJob: 베타 모드는 본문에 mode 를 싣고, 없으면 기존 본문 그대로', async (t) => {
  invalidateSession(); const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ jobId: `job-${sent.length}`, mode: sent.at(-1).mode ?? 'LEGACY' }), { status: 202 });
  });
  const inputs = [{ fileId: 'f1', viewRole: 'FRONT', blob: 'drop-me' }];
  await createJob(inputs, 'k1', 'GAME_DESIGN');
  await createJob(inputs, 'k2', 'REALISTIC_PHOTO');
  await createJob(inputs, 'k3');
  assert.deepEqual(sent[0], { inputs: [{ fileId: 'f1', viewRole: 'FRONT' }], mode: 'GAME_DESIGN' });
  assert.deepEqual(sent[1], { inputs: [{ fileId: 'f1', viewRole: 'FRONT' }], mode: 'REALISTIC_PHOTO' });
  assert.deepEqual(sent[2], { inputs: [{ fileId: 'f1', viewRole: 'FRONT' }] }, '기존 요청은 mode 없이 (서버 LEGACY)');
});

test('watchJob 결과는 작업의 모드를 그대로 돌려준다 (결과 화면 · 분석)', async () => {
  const job = { jobId: 'j', status: 'SUCCEEDED', mode: 'REALISTIC_PHOTO' };
  const done = await watchJob('j', null, { get: async () => job, wait: async () => {} }).promise;
  assert.equal(done.mode, 'REALISTIC_PHOTO');
});

test('실제 자동차 모드는 그림판을 쓰지 않고 올린 사진만 받는다', async () => {
  const drawn = { isEmpty: () => false, toBlob: async () => new Blob(['drawn']), measure: () => ({ tooSmall: true }) };
  await assert.rejects(captureVehicleDrawings('side', { board: drawn, photoOnly: true }), { message: ko.aiModePhotoRequired, slot: 'front' });
  await assert.rejects(captureVehicleDrawings('both', { upload: { blob: new Blob(['p']) }, sideBoard: drawn, photoOnly: true }),
    { message: ko.aiModePhotoBothRequired, slot: 'side' });
  const photo = new Blob(['photo']);
  const [only] = await captureVehicleDrawings('side', { board: drawn, upload: { blob: photo }, photoOnly: true });
  assert.equal(only.blob, photo);
  assert.equal(only.tooSmall, false);
  // 게임 디자인(기존)은 그림판 그대로
  const [fromBoard] = await captureVehicleDrawings('side', { board: drawn });
  assert.equal(fromBoard.tooSmall, true);
});

test('모드 문구는 i18n 키 (ko · en 모두) — 베타 안내 문구는 약속하지 않는 표현', () => {
  const keys = Object.keys(ko).filter((k) => k.startsWith('aiMode'));
  assert.ok(keys.length >= 20);
  for (const key of keys) assert.ok(en[key], `en 에 ${key} 가 없다`);
  assert.equal(ko.aiModeGameBeta, '현재 베타에서는 원본 그림을 기반으로 3D를 만듭니다.');
  assert.equal(ko.aiModePhotoBeta, '사진 한 장이면 보이지 않는 부분은 AI가 추정합니다.');
  assert.doesNotMatch(ko.aiModePhotoDesc + ko.aiModePhotoBeta, /똑같|동일|완벽/);
  assert.doesNotMatch(ko.aiModeGameDesc + ko.aiModeGameBeta, /보정|완성/);
});

test('화면: 카드 두 장(키보드 버튼 · 설명 연결), 확인 · 진행 · 실패에 모드 표시, LEGACY 는 그대로', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const h = React.createElement;
    const { AiModePicker, AiModeBadge, AiModeBar, AiPhotoSlot } = await vite.ssrLoadModule('/src/components/AiModePicker.jsx');
    const { AiConfirm, AiProgress, AiFailure } = await vite.ssrLoadModule('/src/components/AiGenerationView.jsx');

    const picker = renderToStaticMarkup(h(AiModePicker, { modes: V2_MODES, onPick() {} }));
    const cards = picker.match(/<button[^>]*class="ai-mode-card"[^>]*>/g) || [];
    assert.equal(cards.length, 2, '모드 카드 두 장');
    for (const card of cards) {
      assert.match(card, /type="button"/, '버튼이라 Tab · Enter · Space 로 고를 수 있다');
      assert.match(card, /aria-describedby="ai-mode-[A-Z_]+-desc ai-mode-[A-Z_]+-beta"/);
    }
    assert.match(picker, new RegExp(ko.aiModeGameTitle)); assert.match(picker, new RegExp(ko.aiModePhotoTitle));
    assert.match(picker, /aria-labelledby="ai-mode-pick-title"/);

    assert.equal(renderToStaticMarkup(h(AiModeBadge, { mode: 'LEGACY' })), '');
    assert.equal(renderToStaticMarkup(h(AiModeBar, { mode: undefined, onChange() {} })), '');
    assert.match(renderToStaticMarkup(h(AiModeBar, { mode: 'GAME_DESIGN', onChange() {} })), new RegExp(ko.aiModeChange));
    assert.match(renderToStaticMarkup(h(AiPhotoSlot, { onPick() {} })), /<button type="button" class="ai-photo-slot"/);

    const confirmBase = { preview: 'blob:x', cost: 300, seconds: 60, coins: 1000, onCancel() {}, onConfirm() {} };
    const legacy = renderToStaticMarkup(h(AiConfirm, confirmBase));
    assert.match(legacy, new RegExp(ko.aiGenConfirmTitle));
    assert.doesNotMatch(legacy, /ai-mode-badge/, '비베타 확인 화면은 그대로');
    const photo = renderToStaticMarkup(h(AiConfirm, { ...confirmBase, mode: 'REALISTIC_PHOTO' }));
    assert.match(photo, new RegExp(ko.aiModePhotoConfirmTitle));
    assert.match(photo, /ai-mode-badge[^>]*data-mode="REALISTIC_PHOTO"/);
    assert.match(photo, new RegExp(ko.aiModePhotoTip1));
    const game = renderToStaticMarkup(h(AiConfirm, { ...confirmBase, mode: 'GAME_DESIGN' }));
    assert.match(game, /data-mode="GAME_DESIGN"/);
    assert.match(game, new RegExp(ko.aiGenConfirmTitle));

    const job = { jobId: 'j', status: 'GENERATING', progressPercent: 40, mode: 'GAME_DESIGN', attemptCount: 0 };
    assert.match(renderToStaticMarkup(h(AiProgress, { phase: 'working', job, onCancel() {}, onClose() {} })), /data-mode="GAME_DESIGN"/);
    assert.match(renderToStaticMarkup(h(AiProgress, { phase: 'uploading', job: null, mode: 'REALISTIC_PHOTO', onCancel() {}, onClose() {} })), /data-mode="REALISTIC_PHOTO"/);
    assert.doesNotMatch(renderToStaticMarkup(h(AiProgress, { phase: 'working', job: { ...job, mode: 'LEGACY' }, onCancel() {}, onClose() {} })), /ai-mode-badge/);
    const failed = { jobId: 'j', status: 'FAILED', errorCode: 'JOB_TIMEOUT', mode: 'REALISTIC_PHOTO', charge: null };
    assert.match(renderToStaticMarkup(h(AiFailure, { job: failed, retryable: true, onRedraw() {}, onRetry() {} })), /data-mode="REALISTIC_PHOTO"/);
  } finally { await vite.close(); }
});

test('차고: 베타만 카드 · 실사는 그림판 숨김 · 접수에 mode · 결과는 작업 모드', () => {
  assert.match(garage, /const v2 = v2On\(opts, flow\)/);
  assert.match(garage, /const picking = v2 && !aiMode && !jobOn/, '모드를 고르기 전에는 카드만 (베타만)');
  assert.match(garage, /\{picking && <AiModePicker/);
  assert.match(garage, /className=\{up \|\| photo \? 'hidden' : 'garage-draw-pad'\}/, '실사 모드는 그림판을 숨긴다');
  assert.match(garage, /garage-draw-tools\$\{photo \? ' hidden' : ''\}/, '그림판 도구도 숨긴다');
  assert.match(garage, /captureVehicleDrawings\(view, \{[^}]*photoOnly: photo \}\)/);
  assert.match(garage, /create: \(inputs\) => createJob\(inputs, undefined, mode, sameSubjectConfirmed\)/);
  assert.match(garage, /mode: requestMode\(aiMode, v2\)/, '비베타는 mode 를 보내지 않는다');
  assert.match(garage, /submitAi\(ask\.drawings, ask\.mode, sameSubjectConfirmed\)/);
  assert.match(garage, /currentMode\(chosenMode, phase !== 'idle' \? job : null, v2/, '복구한 작업 모드');
  assert.match(garage, /if \(account !== modeAccount\) \{ modeAccount = account; lastAiMode = null; \}/, '계정이 바뀌면 고른 모드를 지운다');
  assert.match(garage, /<AiResult job=\{job\}/);
});

test('모바일 폭: 카드 칸은 화면보다 넓어지지 않는다', () => {
  assert.match(css, /\.ai-mode-cards \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 220px\), 1fr\)\)/);
  assert.match(css, /\.ai-mode-card \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/s);
  assert.match(css, /\.ai-mode-bar \{[^}]*flex-wrap: wrap/);
});
