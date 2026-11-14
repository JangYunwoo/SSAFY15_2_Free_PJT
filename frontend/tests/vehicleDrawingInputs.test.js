// @covers frontend/src/components/GaragePanel.jsx
// @covers frontend/src/components/AiGenerationView.jsx
// @covers frontend/src/styles/vehicleCreation.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureVehicleDrawings, submitVehicleDrawings, supportsAiDrawing } from '../src/vehicle/drawingInputs.js';
import { createJob } from '../src/api/generationApi.js';
import { invalidateSession } from '../src/api/v1.js';
import ko from '../src/i18n/locales/ko.js';

const blob = name => new Blob([name], { type: 'image/png' });
const board = (image, small = false) => ({ isEmpty: () => false, toBlob: async () => image, measure: () => ({ tooSmall: small }) });

test('명시적으로 선택한 보정 파일은 재업로드 없이 생성 입력으로 전달하고 원본 선택은 원본을 유지한다', async () => {
  let uploads=0;
  for (const selected of ['original-file','corrected-file']) {
    const result = await submitVehicleDrawings([{fileId:selected, viewRole:'FRONT', blob:blob('original')}], {
      upload: async () => { uploads++; throw new Error('must not replace selected input'); },
      create: async inputs => inputs,
    });
    assert.deepEqual(result,[{fileId:selected,viewRole:'FRONT'}]);
  }
  assert.equal(uploads,0);
  await assert.rejects(submitVehicleDrawings([{fileId:'corrected-file',viewRole:'FRONT'}], {
    isCurrent:()=>false, upload:async()=>{}, create:async()=>assert.fail('old account must not submit'),
  }),{code:'SESSION_CHANGED'});
});

test('앞+옆은 각 판 또는 업로드에서 그림을 모으고 Worker의 정면·왼쪽을 바라보는 옆면으로 전달한다', async () => {
  const front = blob('front'), side = blob('side');
  for (const sources of [
    { board: board(front), sideBoard: board(side) },
    { upload: { blob: front }, sideUpload: { blob: side } },
    { upload: { blob: front }, sideBoard: board(side) },
    { board: board(front), sideUpload: { blob: side } },
  ]) {
    const drawings = await captureVehicleDrawings('both', sources);
    assert.deepEqual(drawings.map(d => [d.slot, d.viewRole, d.blob]), [['front', 'FRONT', front], ['side', 'RIGHT', side]]);
    assert.ok(drawings.every(d => !d.tooSmall));
  }
});

test('한쪽 그림이 없으면 캡처 전에 멈추고 비어 있는 판을 알려준다', async () => {
  const front = blob('front'); let captures = 0;
  const filled = { ...board(front), toBlob: async () => { captures++; return front; } };
  await assert.rejects(captureVehicleDrawings('both', { board: filled }), { slot: 'side' });
  await assert.rejects(captureVehicleDrawings('both', { sideBoard: filled }), { slot: 'front' });
  await assert.rejects(captureVehicleDrawings('both', { board: filled, sideBoard: { isEmpty: () => true } }), { slot: 'side' });
  await assert.rejects(captureVehicleDrawings('side', {}), { slot: 'front' });
  assert.equal(captures, 0);
});

test('작은 그림 경고는 두 판 모두 검사하고 한 장 모드에서는 남은 옆판을 보내지 않는다', async () => {
  const front = blob('front'), side = blob('side');
  const both = await captureVehicleDrawings('both', { board: board(front), sideBoard: board(side, true) });
  assert.equal(both[1].tooSmall, true);
  assert.equal(both[0].tooSmall, false);
  for (const view of ['side', 'front']) {
    const lone = await captureVehicleDrawings(view, { upload: { blob: front }, sideBoard: board(side, true) });
    assert.equal(lone.length, 1);
    assert.equal(lone[0].blob, front);
    assert.equal(lone[0].viewRole, 'FRONT');
  }
  assert.equal(supportsAiDrawing('both'), true);
  assert.equal(supportsAiDrawing('side'), true);
  assert.equal(supportsAiDrawing('front'), false);
});

test('두 그림은 하나의 AI 작업과 결제 키로 접수하고 기존 한 장 API 호출도 유지한다', async t => {
  invalidateSession(); const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ jobId: 'job' }), { status: 202 });
  });
  const inputs = [{ fileId: 'front-file', viewRole: 'FRONT' }, { fileId: 'side-file', viewRole: 'RIGHT' }];
  await createJob(inputs, 'two-views-one-job');
  await createJob('legacy-file', 'one-view');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].url, '/api/v1/generation-jobs');
  assert.deepEqual(JSON.parse(sent[0].options.body), { inputs });
  assert.equal(sent[0].options.headers['Idempotency-Key'], 'two-views-one-job');
  assert.deepEqual(JSON.parse(sent[1].options.body), { inputs: [{ fileId: 'legacy-file', viewRole: 'FRONT' }] });
});

test('두 그림 업로드를 끝낸 뒤 한 번만 접수하고 옆그림 업로드 실패 시 접수하지 않는다', async () => {
  const drawings = await captureVehicleDrawings('both', { board: board(blob('front')), sideBoard: board(blob('side')) });
  const events = [], notes = [];
  const result = await submitVehicleDrawings(drawings, {
    upload: async (image, note) => { const name = await image.text(); events.push(name); note('upload'); return { fileId: `${name}-file` }; },
    create: async inputs => { events.push('create'); assert.deepEqual(inputs.map(i => i.viewRole), ['FRONT', 'RIGHT']); return { jobId: 'one-job' }; },
    onStep: (drawing, step) => notes.push([drawing.slot, step]),
  });
  assert.deepEqual(result, { jobId: 'one-job' });
  assert.deepEqual(events, ['front', 'side', 'create']);
  assert.deepEqual(notes, [['front', 'upload'], ['side', 'upload']]);
  for (const failingImage of ['front', 'side']) {
    let submitted = 0;
    await assert.rejects(submitVehicleDrawings(drawings, {
      upload: async image => { if (await image.text() === failingImage) throw new Error('upload failed'); return { fileId: 'file' }; },
      create: async () => { submitted++; },
    }), /upload failed/);
    assert.equal(submitted, 0, 'failed uploads must not trigger a generation charge');
  }
});

test('확인창은 두 그림을 보여 주고 AI 실패 시 두 그림으로 브라우저 3D 생성에 이어간다', () => {
  const panel = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');
  const confirm = readFileSync(new URL('../src/components/AiGenerationView.jsx', import.meta.url), 'utf8');
  assert.match(panel, /captureVehicleDrawings\(view, \{ board, upload, sideBoard, sideUpload, photoOnly: photo \}\)/);
  assert.match(panel, /<GameInputConfirm ask=\{aiAsk\}/);
  const corrected = readFileSync(new URL('../src/components/GameInputConfirm.jsx', import.meta.url), 'utf8');
  assert.match(corrected, /sidePreview=\{ask.sideUrl\}/);
  assert.match(confirm, /src=\{sidePreview\} alt=\{t\('aiGenSideAlt'\)\}/);
  assert.equal(ko.aiGenSideAlt, 'AI로 만들 자동차 옆모습');
  assert.match(panel, /loadSide: blobImage\(side\), sideBlob: side/);
  assert.match(panel, /view: lastAiView/);
  assert.match(panel, /URL.revokeObjectURL\(aiAsk.sideUrl\)/);
  // 베타 실제 자동차(사진) 모드만 AI 로 못 만드는 앞모습 한 장을 뺀다. 그 밖은 기존 보는 방향 그대로
  assert.match(panel, /const views = photo \? TARGET_VIEWS\[target\]\.filter\(supportsAiDrawing\) : TARGET_VIEWS\[target\];/);
  assert.doesNotMatch(panel, /starterRequired|CREATE_STARTER_VEHICLE/, '옛 메인 스토리 첫 차 강제(앞+옆)는 없음');
});

test('그림 업로드 중 계정이 바뀌면 다음 그림 전송과 유료 접수를 중단한다', async () => {
  const drawings = await captureVehicleDrawings('both', { board: board(blob('front')), sideBoard: board(blob('side')) });
  for (const expireAt of [0, 1, 2]) {
    let uploaded = 0, submitted = 0;
    await assert.rejects(submitVehicleDrawings(drawings, {
      isCurrent: () => uploaded < expireAt,
      upload: async () => { uploaded++; return { fileId: 'file' }; },
      create: async () => { submitted++; },
    }), { code: 'SESSION_CHANGED' });
    assert.equal(uploaded, expireAt);
    assert.equal(submitted, 0);
  }
});
