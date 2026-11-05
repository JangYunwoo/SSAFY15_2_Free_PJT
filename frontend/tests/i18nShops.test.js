import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['shop', 'market', 'wardrobe', 'furniture', 'realty', 'property', 'repair'];
const SCREENS = [
  'ShopPanel.jsx', 'FarmShop.jsx', 'HomeDecorShop.jsx', 'CustomizationShop.jsx', 'FishMarket.jsx', 'MarketTabs.jsx', 'MarketBooth.jsx',
  'MarketDialog.jsx', 'ServerMarket.jsx', 'VehicleMarket.jsx', 'VehicleModelShop.jsx', 'Wardrobe.jsx', 'FittingRoom.jsx', 'FurnitureTryRoom.jsx',
  'FurnitureCategoryTabs.jsx', 'FurniturePreview.jsx', 'RealtyShop.jsx', 'PropertyPanel.jsx', 'RepairShop.jsx', 'ItemIcon.jsx',
];
// 화면 글자를 만드는 작은 도움 파일 (상점 · 장터 · 정비소에서만 씀)
const HELPERS = ['../src/api/fishingApi.js', '../src/api/marketView.js', '../src/vehicle/repairShop.js'];
const codeLines = (source) => source.split(/\r?\n/).map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '')).filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=상점 · 장터 · 옷장 · 부동산 화면 번역 키가 ko/en 짝을 이루고 영어에 한글이 새지 않음; fails_when=키를 한쪽에만 넣거나 영어 값에 한국어를 남김; why_new=5단계 영문화; seam=locales; no_claim=번역 품질
test('shop, market, wardrobe and realty translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 700, `expected broad shop/market coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=화면 코드에 한국어 고정 문구가 다시 들어오지 않음 (주석은 괜찮음); fails_when=새 한국어 문구를 t() 없이 넣음; why_new=5단계 영문화; seam=컴포넌트 소스; no_claim=서버가 주는 내용
test('shop, market, wardrobe and realty screens route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    if (name !== 'ItemIcon.jsx') assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  for (const path of HELPERS) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${path} still has Korean outside comments`);
  }
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

// Value: protects=영어로 고르면 생선 매입 · 부스 · 옷장 · 피팅룸 · 씨앗 · 가구 탭 · 집 모양 고정 문구가 영어로 나오고 한국어는 예전 그대로; fails_when=화면 고정 문구가 한국어로 남거나 한국어 문구가 바뀜; why_new=5단계 영문화; seam=SSR render (useUi 없는 화면); no_claim=클릭 흐름 · 서버가 주는 내용
test('shop, market and wardrobe screens render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, fish, booth, dialog, models, wardrobe, fitting, cats, farm, realty, custom, catalog, homeSites, character] = await Promise.all([
      '/src/i18n.js', '/src/components/FishMarket.jsx', '/src/components/MarketBooth.jsx', '/src/components/MarketDialog.jsx', '/src/components/VehicleModelShop.jsx',
      '/src/components/Wardrobe.jsx', '/src/components/FittingRoom.jsx', '/src/components/FurnitureCategoryTabs.jsx', '/src/components/FarmShop.jsx',
      '/src/components/RealtyShop.jsx', '/src/components/CustomizationShop.jsx', '/src/data/catalog.js', '/src/game/homeSites.js', '/src/game/character.js',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const engine = { previewLook() {}, fittingRoom() {}, wardrobeZoom() {}, closeShop() {} };
    const look = character.normalizeLook({});
    const player = { id: 1, coins: 0, member: false, look, inventory: {}, house: [], customReady: false, customBusy: false };
    const h = React.createElement;
    const screens = () => ({
      fish: renderToStaticMarkup(h(fish.default, { engine, player, onTutorial() {} })),
      booth: renderToStaticMarkup(h(booth.default, { engine, player, booth: 'fruit', merchant: 'Bori' })),
      dialog: renderToStaticMarkup(h(dialog.default, { title: 'Bag', onClose() {} }, 'x')),
      models: renderToStaticMarkup(h(models.default, { engine: null, coins: 0 })),
      wardrobe: renderToStaticMarkup(h(wardrobe.default, { engine, player })),
      fitting: renderToStaticMarkup(h(fitting.default, { engine, player })),
      cats: renderToStaticMarkup(h(cats.default, { items: catalog.itemsOf('furniture'), value: 'all', onChange() {} })),
      seeds: renderToStaticMarkup(h(farm.Seeds, { data: { timeScale: 1, inventory: {} }, busy: false, run() {}, setItem() {}, coins() {} })),
      styles: renderToStaticMarkup(h(realty.StyleChips, { look: { style: 'gable', roof: 'pink', wall: 'cream' }, onPick() {} })),
      colors: renderToStaticMarkup(h(realty.ColorChips, { label: i18n.t('realtyRoof'), colors: homeSites.ROOF_COLORS, value: 'pink', onPick() {} })),
      custom: renderToStaticMarkup(h(custom.default, { engine, player, kind: 'boutique' })),
    });
    try {
      i18n.set('en');
      const english = screens();
      for (const [name, html] of Object.entries(english)) noHangul(html, `${name} leaked Korean`);
      assert.doesNotMatch(english.fish, />Tutorial</);
      assert.match(english.fish, /Loading today(&#x27;|')s catch…/);
      assert.match(english.booth, /Opening the booth…/);
      assert.match(english.dialog, /aria-label="Close Bag"[^>]*>Close</);
      assert.match(english.models, /Opening the shop…/);
      assert.match(english.wardrobe, />Skin tone</);
      assert.match(english.wardrobe, /🔖 Save outfit/);
      assert.match(english.wardrobe, /✓ Done/);
      assert.match(english.fitting, /Take off all/);
      assert.match(english.fitting, />Top</);
      assert.match(english.cats, /🛋️ Sofas &amp; chairs/);
      assert.match(english.seeds, /Lettuce seeds/);
      assert.match(english.seeds, /Fertilizer sales are paused for now\./);
      assert.match(english.styles, /Gable House/);
      assert.match(english.colors, /Any color/);
      assert.match(english.custom, /Your customization info needs to load before you can buy\./);

      i18n.set('ko');
      const korean = screens();
      assert.doesNotMatch(korean.fish, />튜토리얼</);
      assert.match(korean.fish, /오늘의 조과를 불러오는 중…/);
      assert.match(korean.booth, /부스를 여는 중이에요…/);
      assert.match(korean.dialog, /aria-label="Bag 닫기"[^>]*>닫기</);
      assert.match(korean.models, /상점을 여는 중…/);
      assert.match(korean.wardrobe, />피부톤</);
      assert.match(korean.wardrobe, /🔖 코디 저장/);
      assert.match(korean.fitting, /전체 벗기/);
      assert.match(korean.fitting, />상의</);
      assert.match(korean.cats, /🛋️ 소파·의자/);
      assert.match(korean.seeds, /상추 씨앗/);
      assert.match(korean.seeds, /비료 판매가 일시 중단되었어요\./);
      assert.match(korean.styles, /박공집/);
      assert.match(korean.colors, /아무 색/);
      assert.match(korean.custom, /꾸미기 정보를 불러와야 구매할 수 있어요\./);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});
