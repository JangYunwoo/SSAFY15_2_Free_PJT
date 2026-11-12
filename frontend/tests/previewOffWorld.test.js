import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderOffWorld, U, WORLD_CURVE, WORLD_ONLY } from '../src/game/toon.js';

// 차고 미리보기에서 그림 → 3D 탈것이 아래 테두리(그릇 모양)만 보이던 문제 (2026-10-29):
//  자동차 매장(건물 안)의 "가림 뚫기"(stOn)가 툰 재질 공유 셰이더 값으로 켜져 있어
//  원점 근처 미리보기 몸의 높이 0.35 위를 버렸다. 미리보기는 섬 · 건물 안 효과를 끄고 그려야 한다
test('panel previews render with world-only shader effects off, then restore them', () => {
  U.uCurve.value = WORLD_CURVE; U.stOn.value = 1; U.uDusk.value = 0.4; U.uNight.value = 0.2; U.uLampOn.value = 1;
  const before = WORLD_ONLY.map((k) => U[k].value);
  const seen = [];
  const renderer = { render: () => seen.push(Object.fromEntries(WORLD_ONLY.map((k) => [k, U[k].value]))) };
  renderOffWorld(renderer, {}, {});
  assert.equal(seen.length, 1);
  for (const k of WORLD_ONLY) assert.equal(seen[0][k], 0, `${k} is off while the preview draws`);
  assert.deepEqual(WORLD_ONLY.map((k) => U[k].value), before, 'island / interior values come back');
  // 그리다 실패해도 섬 값은 되돌린다
  assert.throws(() => renderOffWorld({ render: () => { throw new Error('lost context'); } }, {}, {}));
  assert.deepEqual(WORLD_ONLY.map((k) => U[k].value), before);
  U.uCurve.value = 0; U.stOn.value = 0; U.uDusk.value = 0; U.uNight.value = 0; U.uLampOn.value = 0;
});

test('vehicle previews draw through renderOffWorld (not the raw renderer)', () => {
  for (const f of ['DrawnVehiclePreview.jsx', 'VehiclePreview.jsx', 'ChassisPreview.jsx']) {
    const src = readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');
    assert.match(src, /renderOffWorld\(renderer, scene, camera\)/, f);
    assert.doesNotMatch(src, /renderer\.render\(/, f);
  }
});

// 봇이 많이 들어온 날 주민 목록 프로필 얼굴이 반쯤 잘리고 체크무늬로 찍히던 문제 (2026-11-11):
//  얼굴 찍기가 renderer.render 로 바로 그려 거리 숨김(uRenderRadius) · 가림 뚫기(stOn)가 원점의 아바타에 걸렸다
test('profile face / finale body shots draw through renderOffWorld', () => {
  const src = readFileSync(new URL('../src/game/avatarFace.js', import.meta.url), 'utf8');
  assert.equal(src.match(/renderOffWorld\(renderer, scene, camera\)/g)?.length, 2, 'shoot · shootBody');
  assert.doesNotMatch(src, /renderer\.render\(/);
});
