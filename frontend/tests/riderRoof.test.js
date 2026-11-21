import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { bodyClassOf, markBodyClass, roofedBody, ROOFED_CLASSES } from '../src/game/riderRoof.js';
import { makeChassisBody } from '../src/game/vehicleChassis.js';
import { buildCarBody } from '../src/vehicle/drawing3d/carBody.js';
import { DONGLE, DONGLE_BUILD_MS, drawnBuildMinMs, drawnBodyOptions, pacedStep } from '../src/vehicle/drawing3d/dongleCar.js';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('뚜껑 있는 차종(경차 · 세단 · SUV · 동글 세단)만 탄 사람을 숨긴다', () => {
  for (const cls of ['KEI', 'SEDAN', 'SUV']) assert.equal(roofedBody(makeChassisBody(cls, '#ff0000')), true, cls);
  for (const cls of ['OPEN', 'SPORTS']) assert.equal(roofedBody(makeChassisBody(cls, '#ff0000')), false, cls);
  assert.deepEqual([...ROOFED_CLASSES].sort(), ['DONGLE', 'KEI', 'SEDAN', 'SUV']);
});

test('차고에서 그린 동글 세단 몸통은 감싼 그룹 안에서도 뚜껑 있는 차로 찾는다', () => {
  const { body } = buildCarBody(DONGLE, { regions: [{ id: 0, color: '#e57373', soft: '#e57373' }] }, { body: 0, secondary: null });
  const wrap = new THREE.Group(); wrap.add(body.clone());   // mountBody 처럼 감싸고 복제해도
  assert.equal(bodyClassOf(wrap), DONGLE);
  assert.equal(roofedBody(wrap), true);
});

test('차종 표시가 없는 몸통(기본 카트 · 그린 탈것 모양 · 없음)은 지금처럼 보인다', () => {
  assert.equal(roofedBody(new THREE.Group()), false);
  assert.equal(roofedBody(null), false);
  assert.equal(roofedBody(undefined), false);
});

test('GLB 차(AI 생성)는 붙일 때 서버 차종을 표시해 판단한다', () => {
  const glb = new THREE.Group();
  assert.equal(roofedBody(glb), false);
  markBodyClass(glb, 'SEDAN');
  assert.equal(roofedBody(glb), true);
  markBodyClass(glb, 'OPEN');
  assert.equal(roofedBody(glb), false);
});

test('내 화면 · 다른 주민 화면 모두 뚜껑 있는 차면 설정과 상관없이 숨긴다', () => {
  const engine = src('game/engine.js'), others = src('game/others.js');
  assert.match(engine, /player\.visible = riderShown\(\) && !roofedBody\(car\.body\);/);
  assert.match(engine, /player\.visible = riderShown\(\) && !roofedBody\(others\.list\.get\(ride\.driver\)\?\.car\?\.body\);/);
  assert.match(engine, /localRiderHidden: !!localCar && \(!riderShown\(\) \|\| roofedBody\(car\.body\)\)/);
  assert.match(others, /const riderHidden = r\.riderHidden \|\| roofedBody\(r\.car\.body\);/);
  assert.match(others, /r\.av\.setRiderHidden\(!!r\.on \|\| \(!!drivingCar && riderHidden\)\);/);
  assert.match(others, /const carTag = !!drivingCar && riderHidden &&/);
  assert.match(src('game/myVehicle.js'), /car\.setBody\(markBodyClass\(body, chassis\.bodyClass\)\)/);
  assert.match(src('game/remoteCars.js'), /this\.swapBody\(markBodyClass\(body, chassisOf\(this\.tpl\)\.bodyClass\)\)/);
});

test('동글 세단만 진행 화면을 2.5초 동안 단계별로 보여 준다', () => {
  assert.equal(DONGLE_BUILD_MS, 2500);
  assert.equal(drawnBuildMinMs(drawnBodyOptions({ target: 'car' })), 2500);
  assert.equal(drawnBuildMinMs(drawnBodyOptions({ target: 'ride', category: 'character' })), 0);
  assert.equal(drawnBuildMinMs(undefined), 0);
  assert.equal(pacedStep(0, 2500, 5), 0);
  assert.equal(pacedStep(600, 2500, 5), 1);
  assert.equal(pacedStep(2400, 2500, 5), 4);
  assert.equal(pacedStep(9999, 2500, 5), 4);
  const build = src('components/DrawnVehicleBuild.jsx');
  assert.match(build, /const body = drawnBodyOptions\(request\), minMs = drawnBuildMinMs\(body\)/);
  assert.match(build, /setTimeout\(done, left\)/);
  assert.match(build, /clearInterval\(ticker\)/);
});
