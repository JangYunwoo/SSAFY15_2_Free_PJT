import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { FISH_SHAPES, fishFront, fishSilhouette } from '../src/fishdex/fishSilhouette.js';
import { fishArt, fishSilhouetteSvg, fishSvg } from '../src/fishdex/fishArt.js';
import { catchParts, catchText, NEW_SPECIES_TEXT } from '../src/game/worldSeaFishing.js';
import { cardTitle, filterSpecies, hintText, rate, sortSpecies } from '../src/fishdex/fishDexView.js';

const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/fishing/fish-catalog.v2.json', import.meta.url), 'utf8'));

const list = [
  { code: 'A1', obtained: true, name: '참돔', rank: 10, grade: 'S', water: 'SEA', zones: ['SOUTH_COAST'], lastCaughtAt: '2026-10-30T00:00:00Z' },
  { code: 'B1', obtained: false, rank: 1, grade: 'S+', water: 'SEA', zones: ['JEJU_REEF'], minAccess: 'OFFSHORE_BOAT' },
  { code: 'C1', obtained: true, name: '고등어', rank: 27, grade: 'B', water: 'SEA', zones: ['SOUTH_COAST', 'EAST_COAST'], lastCaughtAt: '2026-10-31T00:00:00Z' },
  { code: 'D1', obtained: false, rank: 30, grade: 'C', water: 'FRESH', zones: ['HAN_RIVER'], minAccess: 'SHORE' },
];

test('every public catalog species has a 2D silhouette shape drawn in-repo', () => {
  for (const s of catalog.species) {
    assert.ok(FISH_SHAPES.includes(s.shape), `${s.code} shape ${s.shape}`);
    const p = fishSilhouette(s.shape);
    assert.match(p.body, /^M[\d.]+ [\d.]+ [CA]/);
    assert.ok(!/NaN/.test(p.body + p.tail + p.fin), `${s.code} path has no NaN`);
  }
  assert.equal(fishSilhouette('unknown-shape').body, fishSilhouette('stream').body);
});

test('filters by grade, zone, water and owned state', () => {
  const sea = [...list, { code: 'E1', obtained: false, rank: 40, grade: 'A', water: 'FRESH', kind: 'CRUSTACEAN', zones: ['HAN_RIVER'] },
    { code: 'F1', obtained: false, rank: 41, grade: 'B', water: 'SEA', kind: 'CEPHALOPOD', zones: ['EAST_COAST'] }];
  assert.deepEqual(filterSpecies(sea, { kind: 'CRUSTACEAN' }).map((s) => s.code), ['E1'], 'freshwater crab is a crustacean');
  assert.deepEqual(filterSpecies(sea, { kind: 'CEPHALOPOD', water: 'SEA' }).map((s) => s.code), ['F1']);
  assert.deepEqual(filterSpecies(sea, { kind: 'FISH' }).map((s) => s.code), ['A1', 'B1', 'C1', 'D1'], 'old cards without kind are fish');
  assert.deepEqual(filterSpecies(sea, { water: 'FRESH' }).map((s) => s.code), ['D1', 'E1']);
  assert.deepEqual(filterSpecies(list, { grade: 'S' }).map((s) => s.code), ['A1']);
  assert.deepEqual(filterSpecies(list, { zone: 'SOUTH_COAST' }).map((s) => s.code), ['A1', 'C1']);
  assert.deepEqual(filterSpecies(list, { water: 'FRESH' }).map((s) => s.code), ['D1']);
  assert.deepEqual(filterSpecies(list, { owned: 'no' }).map((s) => s.code), ['B1', 'D1']);
  assert.equal(filterSpecies(list, {}).length, 4);
});

test('sorts by price rank, rarity, name and recent catch with unobtained last where names are hidden', () => {
  assert.deepEqual(sortSpecies(list, 'price').map((s) => s.code), ['B1', 'A1', 'C1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'rarity').map((s) => s.code), ['B1', 'A1', 'C1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'name').map((s) => s.code), ['C1', 'A1', 'B1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'recent').map((s) => s.code), ['C1', 'A1', 'B1', 'D1']);
});

test('collection rate rounds down and hints never reveal the name', () => {
  assert.deepEqual(rate(34, 35), { obtained: 34, total: 35, pct: 97 });
  assert.equal(rate(35, 35).pct, 100);
  assert.equal(rate(0, 0).pct, 0);
  assert.equal(cardTitle(list[1]), '???');
  assert.equal(hintText(list[1], { JEJU_REEF: { name: '제주 암초' } }), '제주 암초 · 먼바다 낚싯배');
  assert.equal(hintText({ zones: ['HAN_RIVER'], water: 'FRESH', minAccess: 'COASTAL_BOAT' }, { HAN_RIVER: { name: '한강' } }), '한강 · 소형 보트');
});

// Value: protects=도감 2D 그림이 모든 어종 · 새 어종에서 옆모습 · 앞모습 둘 다 그려지고 등급 반짝이가 UI 등급색을 따름; fails_when=어떤 shape 가 NaN · 빈 그림이 되거나 모르는 shape 가 깨지거나 등급 강조가 섞임; why_new=2D 그림 다시 그림; seam=PhoneFishDex · BagPanel · 포획 카드가 fishSvg 를 부름; no_claim=보기 좋음(스크린샷으로 확인)
test('every shape draws a side and a front view tinted by the species color, unknown shapes fall back', () => {
  for (const shape of [...FISH_SHAPES, 'brand-new-shape', undefined]) {
    const front = fishFront(shape);
    assert.ok(!/NaN|undefined/.test(JSON.stringify(front) + JSON.stringify(fishSilhouette(shape))), `${shape} paths are finite`);
    const side = fishSvg({ shape, color: '#3a8f5c', name: '테스트' }, `t-${shape}`);
    const head = fishSvg({ shape, color: '#3a8f5c', name: '테스트' }, `t-${shape}`, 'front');
    assert.match(side, /viewBox="0 0 120 60"[^>]*aria-label="테스트 옆모습 그림"/);
    assert.match(head, /viewBox="0 0 60 60"[^>]*aria-label="테스트 앞모습 그림"/);
    assert.ok((side + head).includes(fishArt({ color: '#3a8f5c' }).base), 'species color (island-softened) fills the body');
    assert.ok(head.includes(`clip-path="url(#t-${shape}-front)"`), `${shape} front clip id`);
  }
  assert.equal(fishFront('brand-new-shape').body, fishFront('stream').body);
  assert.equal(fishArt({ color: 'nope' }).base, fishArt({ color: '#7a8b99' }).base, 'bad color falls back to a neutral grey');
  assert.match(fishSvg({ shape: 'deep' }, 'a"b<'), /^<svg class="fish-art side"/, 'id is sanitised');
});

test('grade sparkles use the UI grade colors: S+ three, S two, A one, B and C none', () => {
  const count = (grade) => (fishSvg({ shape: 'tuna', color: '#2f4f7a', grade }).match(/fish-sparkle/g) || []).length;
  assert.deepEqual(['S+', 'S', 'A', 'B', 'C', undefined].map(count), [3, 2, 1, 0, 0, 0]);
  assert.match(fishSvg({ grade: 'S+' }, 'g', 'front'), /fill="#d99a00"/);
});

test('fish picture shows an unknown silhouette without the name and a colored fish once caught', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const mod = await vite.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const unknown = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: false, color: '#d67768', name: '참돔' } }));
    assert.match(unknown, /아직 낚지 않은 물고기 실루엣/);
    assert.doesNotMatch(unknown, /참돔|#d67768/, 'no name or color before it is caught');
    assert.equal(unknown, renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: false } })));
    const known = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: true, name: '참돔', color: '#d67768' } }));
    assert.match(known, /참돔 옆모습 그림/);
    assert.ok(known.includes(fishArt({ color: '#d67768' }).base), 'caught fish shows its (island-softened) color');
    const front = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: true, name: '참돔', color: '#d67768' }, view: 'front' }));
    assert.match(front, /참돔 앞모습 그림/);
    const views = renderToStaticMarkup(React.createElement(mod.FishViews, { species: { code: 'SEA_BREAM', shape: 'deep', obtained: true, name: '참돔', color: '#d67768', grade: 'S' } }));
    assert.match(views, /aria-selected="true"[^>]*>옆모습</);
    assert.match(views, />앞모습</);
    assert.match(views, /fishdex-stage grade-S/);
    assert.match(fishSilhouetteSvg('flat', 'front'), /viewBox="0 0 60 60"/);
  } finally { await vite.close(); }
});

// Value: protects=도감은 2D 만, 3D 는 낚는 순간 필드에서; fails_when=도감이 다시 3D 뷰어를 불러오거나 필드 포획이 3D 물고기를 띄우지 않음; why_new=도감 3D 제거; seam=PhoneFishDex · worldSeaFishing; no_claim=WebGL 렌더
test('the dex shows 2D art only and the catch moment holds the 3D fish', () => {
  const dex = readFileSync(new URL('../src/components/PhoneFishDex.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(dex.slice(dex.indexOf('function FishDex(')), /FishModelView|GLTFLoader|fishModels|Fish3D/);
  const field = readFileSync(new URL('../src/game/worldSeaFishing.js', import.meta.url), 'utf8');
  assert.match(field, /this\.showHeldFish\(result\.fish\); this\.startShowcase\(result\.fish, result\.text\)/);
  assert.match(field, /buildCaughtFish\(caught\)/);
});

test('the catch message shows grade and a new collection entry', () => {
  assert.equal(catchText({ name: '송사리', lengthCm: 4 }, 1), '송사리 4cm 낚았다! · 지금까지 1마리');
  assert.equal(catchText({ name: '참돔', lengthCm: 40, grade: 'S', salePrice: 70, collection: { newSpecies: true } }, 3),
    '[S] 참돔 40cm 낚았다! · 지금까지 3마리 · 판매가 70냥 · 📖 도감 새 등록!');
});

// Value: protects=새 어종 알림이 눈에 띄고 결과 안내가 공백이 아닌 칸(요소) · CSS gap 으로 나뉨, 담당자 메모가 도감에 안 보임; fails_when=새 어종 문구가 사라지거나 결과를 한 줄 문자열로 다시 합치거나 note 를 그림; why_new=11-07 터미널 3 낚시 결과 안내 개편; seam=catchParts · message · PhoneFishDex; no_claim=실제 화면 배치 픽셀
test('catch result is split into fields with a visible new-species banner', () => {
  const parts = catchParts({ name: '참돔', lengthCm: 40, grade: 'S', salePrice: 70, collection: { newSpecies: true } }, 3);
  assert.equal(parts.newSpecies, true);
  assert.deepEqual(parts.headline, ['[S]', '참돔', '40cm']);
  assert.deepEqual(parts.stats, ['지금까지 3마리', '판매가 70냥', '📖 도감 새 등록']);
  assert.equal(NEW_SPECIES_TEXT, '새로운 물고기예요! 도감에 등록됐어요.');
  const plain = catchParts({ name: '송사리', lengthCm: 4 }, 1);
  assert.equal(plain.newSpecies, false);
  assert.deepEqual(plain.headline, ['송사리', '4cm']);
  for (const item of [...parts.headline, ...parts.stats]) assert.doesNotMatch(item, /^\s|\s{2,}|\s$/, 'no whitespace padding');
  const field = readFileSync(new URL('../src/game/worldSeaFishing.js', import.meta.url), 'utf8');
  assert.match(field, /text: catchParts\(caught, this\.caught \+ 1\)/);
  assert.match(field, /sea-fishing-new/);
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.sea-fishing-result \{[^}]*gap:/);
  assert.match(css, /\.sea-fishing-line \{[^}]*gap:/);
  const dex = readFileSync(new URL('../src/components/PhoneFishDex.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(dex, /m\.note/, 'internal notes never render');
  assert.match(dex, /fishDexLegacy/);
});

// Value: protects=도감 200종마다 옆모습 그림 · 입체 앞모습 그림이 있고, 낚은 것만 그림을 쓰며 못 낚은 것은 그림 주소(어종 code)를 드러내지 않음; fails_when=카탈로그에 어종을 더하고 frontend/public/fish/<code>.webp · fish/front/<code>.webp 를 안 넣음 · 실루엣이 그림 주소를 보여 줌 · 앞모습이 납작한 코드 그림으로 돌아감; why_new=수산생물 200종 · 3D 모델로 찍은 앞모습; seam=fishPhotoUrl · FishPicture · scripts/render-fish-art.mjs; no_claim=그림이 보기 좋음
test('every catalog species has a side picture and a 3D front picture used only once caught', async () => {
  const { existsSync, readFileSync: read } = await import('node:fs');
  const { fishPhotoUrl } = await import('../src/fishdex/fishPhoto.js');
  for (const s of catalog.species) {
    assert.ok(existsSync(new URL(`../public/fish/${s.code}.webp`, import.meta.url)), `${s.code} has a side picture`);
    const front = new URL(`../public/fish/front/${s.code}.webp`, import.meta.url);
    assert.ok(existsSync(front), `${s.code} has a 3D front picture`);
    assert.equal(read(front).toString('ascii', 8, 12), 'WEBP', `${s.code} front is a webp`);
  }
  // 새 117종 옆모습은 3D 모델을 찍은 그림 (손그림 83종은 그대로)
  const rendered = JSON.parse(read(new URL('../public/fish/rendered-side.json', import.meta.url), 'utf8'));
  assert.equal(rendered.length, 117);
  assert.ok(!rendered.includes('SEA_BREAM') && rendered.includes('SNOW_CRAB'));
  assert.equal(fishPhotoUrl('SEA_BREAM'), '/fish/SEA_BREAM.webp?v=natural-1');
  assert.equal(fishPhotoUrl('SEA_BREAM', 'front'), '/fish/front/SEA_BREAM.webp?v=natural-1');
  assert.equal(fishPhotoUrl('../x'), null);
  assert.equal(fishPhotoUrl(undefined), null);
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const mod = await vite.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const fish = { code: 'SEA_BREAM', shape: 'deep', name: '참돔', color: '#d67768' };
    const side = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { ...fish, obtained: true } }));
    assert.match(side, /<img src="\/fish\/SEA_BREAM\.webp\?v=natural-1" alt="참돔 옆모습 그림"/);
    const front = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { ...fish, obtained: true }, view: 'front' }));
    assert.match(front, /<img src="\/fish\/front\/SEA_BREAM\.webp\?v=natural-1" alt="참돔 앞모습 그림"/);
    const unknownFront = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { ...fish, obtained: false }, view: 'front' }));
    assert.doesNotMatch(unknownFront, /SEA_BREAM|<img/);
    const unknown = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { ...fish, obtained: false } }));
    assert.doesNotMatch(unknown, /SEA_BREAM|<img/);
  } finally { await vite.close(); }
});

// Value: protects=새우 · 게 · 오징어 · 문어도 2D 코드 그림(가방 · 포획 카드 · 못 낚은 실루엣)이 물고기 아닌 제 모양으로 그려지고 도감 상세에서 종류 이름을 표시함; fails_when=갑각류 · 두족류가 물고기 모양으로 빠지거나 경로가 NaN · 종류 이름이 사라짐; why_new=수산생물 200종; seam=fishSilhouette(shape) · PhoneFishDex 필터; no_claim=그림이 보기 좋음
test('crustaceans and cephalopods draw their own 2D bodies and the dex keeps their kind labels', async () => {
  for (const shape of ['shrimp', 'crab', 'squid', 'octopus']) {
    assert.ok(FISH_SHAPES.includes(shape));
    const side = fishSilhouette(shape), front = fishFront(shape);
    assert.notEqual(side.body, fishSilhouette('stream').body, `${shape} is not drawn as a fish`);
    assert.ok(side.fins.length >= 4, `${shape} has legs or arms`);
    assert.ok(!/NaN|undefined/.test(JSON.stringify(side) + JSON.stringify(front)), `${shape} paths are finite`);
    assert.match(fishSilhouetteSvg(shape), /아직 낚지 않은 물고기 실루엣/);
  }
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { i18n } = await vite.ssrLoadModule('/src/i18n.js');
    i18n.set('ko');
    const dex = readFileSync(new URL('../src/components/PhoneFishDex.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(dex, /<select[^>]*aria-label=\{t\('fishDexKind'\)\}/);
    assert.equal(i18n.t('fishDexKind_CRUSTACEAN'), '갑각류');
    assert.equal(i18n.t('fishDexKind_CEPHALOPOD'), '두족류');
    i18n.set('en');
    assert.equal(i18n.t('fishDexKind_CEPHALOPOD'), 'Cephalopods');
    i18n.set('ko');
  } finally { await vite.close(); }
});


test('region and water buttons expose their active filter and combine with uncaught species', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const { FishZoneFilters, FishWaterFilters } = await vite.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const zones = { OFFSHORE: { name: '먼바다', obtained: 2, total: 10 }, JEJU_REEF: { name: '제주 암초', obtained: 3, total: 3 } };
    const html = renderToStaticMarkup(React.createElement(FishZoneFilters, { zones, value: 'JEJU_REEF', onChange() {} }));
    assert.match(html, /<button[^>]*aria-pressed="true"[^>]*>제주 암초/);
    assert.match(html, /<button[^>]*aria-pressed="false"[^>]*>먼바다/);
    assert.doesNotMatch(html, /role="listitem"/);
    const water = renderToStaticMarkup(React.createElement(FishWaterFilters, { value: 'FRESH', onChange() {} }));
    assert.match(water, /aria-pressed="true"[^>]*>민물/);
    assert.match(water, /aria-pressed="false"[^>]*>바다/);
    assert.match(water, /aria-pressed="false"[^>]*>바다 · 민물/);
    assert.deepEqual(filterSpecies(list, { water: 'FRESH', zone: 'HAN_RIVER' }).map(s => s.code), ['D1']);
    assert.deepEqual(filterSpecies(list, { water: 'FRESH', zone: 'JEJU_REEF' }), []);
    assert.equal(filterSpecies(list, { water: '', zone: '' }).length, list.length);
  } finally { await vite.close(); }
});


test('caught filter uses historical discovery, including sold catches, and combines with habitat', () => {
  const records = [{ code: 'sold', obtained: true, count: 2, bestCm: 55, water: 'SEA', zones: ['SOUTH_COAST'] },
    { code: 'unknown', obtained: false, water: 'SEA', zones: ['SOUTH_COAST'] }];
  assert.deepEqual(filterSpecies(records, { owned: 'yes', zone: 'SOUTH_COAST' }).map(s => s.code), ['sold']);
  assert.deepEqual(filterSpecies(records, { owned: 'no', water: 'SEA' }).map(s => s.code), ['unknown']);
  assert.equal(filterSpecies(records, { owned: 'yes', water: 'FRESH' }).length, 0);
});

test('encyclopedia exposes caught and uncaught buttons and removes grade, kind and sorting controls', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { FishCatchFilters } = await server.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const html = renderToStaticMarkup(React.createElement(FishCatchFilters, { value: 'no', onChange() {} }));
    assert.equal((html.match(/<button/g) || []).length, 3);
    assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
    assert.match(html, /잡지 않은 물고기/);
    const source = readFileSync(new URL('../src/components/PhoneFishDex.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /<select/);
    assert.match(source, /FishZoneFilters.*value={filter.zone}/);
    assert.match(source, /FishWaterFilters.*value={filter.water}/);
  } finally { await server.close(); }
});
