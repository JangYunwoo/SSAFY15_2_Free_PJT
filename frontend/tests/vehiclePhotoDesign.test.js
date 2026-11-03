// 10단계: 사진 → 동글서울풍 디자인 — worker 가 만든 후보(shared fixture)를 편집기가 그대로 열고 고칠 수 있는가
import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedJson, template } from './vehicleTestUtil.js';
import { validateCustomization } from '../src/vehicle/schema.js';
import { editorReducer, initEditor } from '../src/vehicle/editorState.js';
import { decalFit } from '../src/vehicle/decalFit.js';
import { chassisTemplateFor } from '../src/vehicle/chassisSides.js';
import { compositeBoth } from '../src/vehicle/compositor.js';
import { chassisHintText, splitCandidates } from '../src/vehicle/photoDesign.js';

const fixture = sharedJson('fixtures/photo-design-candidates.v1.json');
const STYLES = ['toy', 'racing', 'future'];

test('every photo gives the three Seoul Island designs plus the colour analysis, all valid Customization v1', () => {
  for (const { file, candidates } of fixture.cases) {
    assert.deepEqual(candidates.filter((c) => STYLES.includes(c.metrics.style)).map((c) => c.candidateId), STYLES, file);
    assert.equal(candidates[0].candidateId, 'dominant', file);
    assert.ok(candidates.length <= sharedJson('contract.v1.json').analysisJob.maxCandidates);
    for (const c of candidates) {
      const v = validateCustomization(c.customization);
      assert.ok(v.ok, `${file} ${c.candidateId} ${JSON.stringify(v.errors?.[0])}`);
      assert.equal(c.customization.source, 'image');
      assert.ok(c.customization.decals.every((d) => d.ref.kind === 'stock'), 'stock stickers only (no photo pixels)');
    }
  }
});

test('each design opens in the editor, can be edited and undone, and its stickers fit the hinted chassis', async () => {
  const base = await template();
  for (const { candidates } of fixture.cases) {
    for (const c of candidates.filter((x) => STYLES.includes(x.metrics.style))) {
      let s = initEditor(c.customization, { saved: null }); // 저장 전 사본 (서버 정본 아님)
      s = editorReducer(s, { type: 'bodyColor', color: '#123456' });
      assert.equal(s.doc.source, 'mixed', 'editing a photo design marks it mixed');
      if (s.doc.decals.length) s = editorReducer(s, { type: 'updateDecal', index: 0, patch: { scale: 0.12 } });
      s = editorReducer(s, { type: 'undo' });
      assert.ok(s.doc.bodyColor === '#123456' || s.doc.decals.length === 0);
      const cls = c.metrics.bodyClass;
      assert.ok(decalFit(c.customization, cls).ok, `${c.candidateId} does not fit ${cls}`);
      // 편집기 미리보기 합성이 그 차종 템플릿으로 된다
      const sides = compositeBoth(chassisTemplateFor(cls, base), c.customization);
      assert.equal(sides.left.length, 1024 * 512 * 4);
    }
  }
});

test('the chassis hint is shown with its confidence; a low-confidence guess explains the default chassis', () => {
  const m = fixture.cases[0].candidates[0].metrics;
  assert.ok(['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'].includes(m.bodyClass));
  assert.match(chassisHintText({ bodyClass: 'OPEN', bodyClassGuess: 'KEI', bodyClassConfidence: 0.3, bodyClassReason: 'low-confidence' }), /확신이 낮아요.*기본 차종/);
  assert.match(chassisHintText({ bodyClass: 'SUV', bodyClassGuess: 'SUV', bodyClassConfidence: 0.82 }), /SUV 같아요 \(확신 82%\)/);
  assert.match(chassisHintText({ bodyClass: 'OPEN', bodyClassGuess: 'OPEN', bodyClassConfidence: 0, bodyClassReason: 'no-silhouette' }), /읽지 못해/);
  assert.equal(chassisHintText({}), '');
});
