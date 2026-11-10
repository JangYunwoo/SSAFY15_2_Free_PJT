import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { FRONT_GUIDE_TEXT, GUIDE_TEXT, RIDE_GUIDE_TEXT, FRONT_LABEL, BACK_LABEL } from '../src/components/drawGuide.js';
import { JOB_LABEL } from '../src/api/generationApi.js';
import { MARKET_KINDS } from '../src/data/market.js';
import { DRAWING_KINDS } from '../src/game/drawingDesigns.js';
import { MARK_TOOLS } from '../src/game/shotMarkup.js';
import { TOP_IMAGE_STYLES } from '../src/appearance/topImageStyle.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['creator', 'draw', 'aiGen', 'hair', 'clothing', 'npcLook', 'model', 'fish3d', 'shot'];
const SCREENS = [
  'CreatorStudio.jsx', 'DrawingStudio.jsx', 'DrawCanvas.jsx', 'AiGenerationView.jsx', 'HairMarketUpload.jsx', 'HairPaintStudio.jsx',
  'ClothingPaintStudio.jsx', 'DrawnHairPreview.jsx', 'DrawnTopPreview.jsx', 'NpcLookPicker.jsx', 'ModelSlot.jsx', 'FurnitureGenerationTest.jsx',
  'Fish3D.jsx', 'FishModelView.jsx', 'ShotMarkup.jsx',
];
// 화면 글자를 만드는 작은 도움 파일 (작업실 · 그리기 화면에서만 씀)
const HELPERS = ['../src/components/creatorText.js'];
const codeLines = (source) => source.split(/\r?\n/).map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '')).filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=작업실 · 그리기 · AI 생성 화면 번역 키가 ko/en 짝을 이루고 영어에 한글이 새지 않음; fails_when=키를 한쪽에만 넣거나 영어 값에 한국어를 남김; why_new=7단계 영문화; seam=locales; no_claim=번역 품질
test('creator, drawing and AI generation translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 250, `expected broad creator/drawing coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=공용 데이터(판 안내 · 작업 상태 · 작품 종류 · 표시 도구)를 화면 키로 바꿔도 한국어 화면 글자가 예전과 똑같음; fails_when=키 값이 원래 데이터 글자와 달라짐; why_new=7단계 영문화; seam=locales ↔ 공용 데이터; no_claim=영어 번역 품질
test('Korean values mirror the shared data the screens used to read directly', () => {
  assert.equal(ko.drawGuideSide, GUIDE_TEXT);
  assert.equal(ko.drawGuideRide, RIDE_GUIDE_TEXT);
  assert.equal(ko.drawGuideFront, FRONT_GUIDE_TEXT);
  assert.equal(ko.drawFrontLabel, FRONT_LABEL);
  assert.equal(ko.drawBackLabel, BACK_LABEL);
  for (const [status, label] of Object.entries(JOB_LABEL)) {
    assert.equal(ko[`aiGenJob${status[0]}${status.slice(1).toLowerCase()}`], label, `job label ${status}`);
  }
  const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
  for (const [kind, info] of Object.entries(MARKET_KINDS)) {
    assert.equal(ko[`marketKind${cap(kind)}`], info.name);
    assert.equal(ko[`creatorHint${cap(kind)}`], info.hint);
  }
  for (const [kind, info] of Object.entries(DRAWING_KINDS)) {
    assert.equal(ko[`drawKind${cap(kind)}`], info.name);
    assert.equal(ko[`drawHint${cap(kind)}`], info.hint);
  }
  for (const [tool, label] of MARK_TOOLS) assert.equal(ko[`shotTool${cap(tool)}`], label);
  for (const style of TOP_IMAGE_STYLES) assert.equal(ko[`creatorPhotoStyle${cap(style.id)}`], style.label);
});

// Value: protects=화면 코드에 한국어 고정 문구가 다시 들어오지 않음 (주석은 괜찮음); fails_when=새 한국어 문구를 t() 없이 넣음; why_new=7단계 영문화; seam=컴포넌트 소스 (useUi · 포털 화면도 여기서 확인); no_claim=서버가 주는 내용 · 주민이 쓴 이름
test('creator, drawing and AI generation screens route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  for (const path of HELPERS) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${path} still has Korean outside comments`);
  }
  // useUi · 포털이라 SSR 로 못 그리는 화면: 키를 쓰는지 소스로 확인
  const picker = await readFile(new URL('../src/components/NpcLookPicker.jsx', import.meta.url), 'utf8');
  assert.match(picker, /t\('npcLookNickShown', \{ label: lookName\(info\.name, checked\.nick\) \}\)/);
  const shot = await readFile(new URL('../src/components/ShotMarkup.jsx', import.meta.url), 'utf8');
  assert.match(shot, /t\('shotHint'\)/);
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

// Value: protects=영어로 고르면 작업실 · 그리기 판 · AI 생성 · 3D 자리 고정 문구가 영어로 나오고 한국어는 예전 그대로; fails_when=화면 고정 문구가 한국어로 남거나 한국어 문구가 바뀜; why_new=7단계 영문화; seam=SSR render (useUi 없는 화면); no_claim=클릭 흐름 · 서버가 주는 내용 · generationUx 문구
test('creator, drawing and AI generation screens render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, creator, studio, canvas, ai, slot, hairUpload, hairPaint, clothingPaint, hairPreview, topPreview, furniture, fishView, character] = await Promise.all([
      '/src/i18n.js', '/src/components/CreatorStudio.jsx', '/src/components/DrawingStudio.jsx', '/src/components/DrawCanvas.jsx',
      '/src/components/AiGenerationView.jsx', '/src/components/ModelSlot.jsx', '/src/components/HairMarketUpload.jsx', '/src/components/HairPaintStudio.jsx',
      '/src/components/ClothingPaintStudio.jsx', '/src/components/DrawnHairPreview.jsx', '/src/components/DrawnTopPreview.jsx',
      '/src/components/FurnitureGenerationTest.jsx', '/src/components/FishModelView.jsx', '/src/game/character.js',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const look = character.normalizeLook({});
    const player = { id: 1, nickname: 'Mina', coins: 1200, member: true, look };
    const guest = { nickname: 'Guest', coins: 0, member: false, look };
    const h = React.createElement;
    const noop = () => {};
    const screens = () => ({
      creatorTop: renderToStaticMarkup(h(creator.default, { kind: 'top', player, engine: {}, onClose: noop, onDone: noop })),
      creatorCar: renderToStaticMarkup(h(creator.default, { kind: 'car', player, engine: {}, onClose: noop, onDone: noop })),
      studio: renderToStaticMarkup(h(studio.default, { kind: 'furniture', player: guest, engine: {}, onClose: noop })),
      board: renderToStaticMarkup(h(canvas.default, { vehicleGuide: true })),
      rideBoard: renderToStaticMarkup(h(canvas.default, { vehicleGuide: true, subject: 'ride', view: 'front', square: true })),
      freeBoard: renderToStaticMarkup(h(canvas.default, { vehicleGuide: false, label: 'Chair' })),
      uploading: renderToStaticMarkup(h(ai.AiProgress, { phase: 'uploading' })),
      failure: renderToStaticMarkup(h(ai.AiFailure, { retryable: false, onRedraw: noop, onDrawn: noop, onCustomize: noop })),
      slotIdle: renderToStaticMarkup(h(slot.default, {})),
      slotFailed: renderToStaticMarkup(h(slot.default, { status: 'failed' })),
      slotReady: renderToStaticMarkup(h(slot.default, { item: { kind: 'car', art: 'data:,' } })),
      hairUpload: renderToStaticMarkup(h(hairUpload.default, { client: {}, player, templates: [], blocked: false, act: noop })),
      hairPaint: renderToStaticMarkup(h(hairPaint.default, { look })),
      clothingPaint: renderToStaticMarkup(h(clothingPaint.default, { look })),
      previews: renderToStaticMarkup(h(React.Fragment, null, h(hairPreview.default, { art: 'data:,', look }), h(topPreview.default, { art: 'data:,', look }))),
      furniture: renderToStaticMarkup(h(furniture.default, { draft: null })),
      fish: renderToStaticMarkup(h(fishView.default, { url: '', name: 'Carp' })),
    });
    try {
      i18n.set('en');
      const english = screens();
      for (const [name, html] of Object.entries(english)) noHangul(html, `${name} leaked Korean`);
      assert.match(english.creatorTop, /✏️ Studio · Make top/);
      assert.match(english.creatorTop, /🖼️ Add photo or image/);
      assert.match(english.creatorTop, /Turn it into 3D first/);
      assert.match(english.creatorTop, /1,200<\/b> Nyang/);
      assert.match(english.creatorCar, /aria-label="Make car"/);
      assert.match(english.creatorCar, /🎒 Keep it/);
      assert.match(english.studio, /🎨 Draw Furniture/);
      assert.match(english.studio, /As a guest, saved drawings last only for this visit\./);
      assert.match(english.studio, /Save drawing/);
      assert.match(english.board, /↶ Undo/);
      assert.match(english.board, /Draw a big side view that fills the dotted area, with the front facing left\./);
      assert.match(english.board, /◀ Front/);
      assert.match(english.board, /aria-label="Car drawing board"/);
      assert.match(english.rideBoard, /Draw a big front view/);
      assert.match(english.freeBoard, /Draw anything you like inside the dotted box\./);
      assert.match(english.freeBoard, /aria-label="Chair drawing board"/);
      assert.match(english.uploading, /Sending your drawing…/);
      assert.match(english.failure, /Could not send it\. Please try again soon\./);
      assert.match(english.failure, /Make a ride from this drawing now \(free\)/);
      assert.match(english.slotIdle, /When your drawing is done,<br\/>press (&#x27;|')Make 3D(&#x27;|')/);
      assert.match(english.slotFailed, /Could not make 3D<small>Please try again soon/);
      assert.match(english.slotReady, /🧊 3D model spot/);
      assert.match(english.hairUpload, /Loading saved drawings…/);
      assert.match(english.hairPaint, /Mirror/);
      assert.match(english.clothingPaint, /aria-label="Paint on 3D top"/);
      assert.match(english.previews, /Painted hair 3D preview/);
      assert.match(english.furniture, /Furniture AI generation test/);
      assert.match(english.furniture, />Cabinet</);
      assert.match(english.fish, /Loading 3D model…/);

      i18n.set('ko');
      const korean = screens();
      assert.match(korean.creatorTop, /✏️ 작업실 · 윗옷 만들기/);
      assert.match(korean.creatorTop, /🖼️ 사진·이미지 넣기/);
      assert.match(korean.creatorTop, /먼저 3D로 바꿔 주세요/);
      assert.match(korean.creatorTop, /1,200<\/b> 냥/);
      assert.match(korean.creatorCar, /aria-label="자동차 만들기"/);
      assert.match(korean.studio, /🎨 가구 그리기/);
      assert.match(korean.studio, /손님이 보관한 그림은 이번 접속에서만 남아요\./);
      assert.match(korean.board, /↶ 뒤로 가기/);
      assert.match(korean.board, new RegExp(GUIDE_TEXT.replace(/[.]/g, '\\.')));
      assert.match(korean.board, /◀ 앞/);
      assert.match(korean.board, /aria-label="자동차 그리기 판"/);
      assert.match(korean.freeBoard, /점선 상자 안에 자유롭게 그려 주세요\./);
      assert.match(korean.uploading, /그림을 보내는 중…/);
      assert.match(korean.failure, /보내지 못했어요\. 잠시 뒤 다시 해 주세요\./);
      assert.match(korean.slotIdle, /그림을 다 그리면<br\/>(&#x27;|')3D로 바꾸기(&#x27;|')를 눌러요/);
      assert.match(korean.hairPaint, /좌우 대칭/);
      assert.match(korean.furniture, />수납장</);
      assert.match(korean.fish, /3D 모델을 불러오는 중…/);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});
