import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { celestialDirection, cloudCountForPeriod, cloudPresence, cloudZenithOpacity, CLOUD_SHELL_RADIUS, seaHorizonDip, sunDirection, SUNRISE, SUNSET, DayNight } from '../src/game/daynight.js';
import { isWorldSkyObject } from '../src/game/worldHorizon.js';
import { U } from '../src/game/toon.js';

function mockCanvas() {
  const gradient = { addColorStop() {} };
  const context = new Proxy({}, {
    get(target, key) {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key in target) return target[key];
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { width: 0, height: 0, getContext: () => context };
}

function mockWorld() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#fff', 0, 200);
  const footShadow = new THREE.Object3D();
  footShadow.userData.blobShadow = true;
  scene.add(footShadow);
  return {
    scene,
    footShadow,
    hemi: { color: new THREE.Color(), groundColor: new THREE.Color(), intensity: 0 },
    sun: { color: new THREE.Color(), intensity: 0 },
    amb: { color: new THREE.Color(), intensity: 0 },
    sunOffset: new THREE.Vector3(),
  };
}

test('해와 달이 각자 뜨는 시간에 하늘을 가로질러 이동한다', () => {
  assert.equal(SUNRISE, 7 + 43 / 60);
  assert.equal(SUNSET, 17 + 17 / 60);
  const sunRise = celestialDirection(SUNRISE, 'sun');
  const sunNoon = celestialDirection((SUNRISE + SUNSET) / 2, 'sun');
  const sunSet = celestialDirection(SUNSET, 'sun');
  assert.ok(sunRise.x > 0 && sunSet.x < 0);
  assert.ok(Math.abs(sunRise.z) < 1e-9 && Math.abs(sunSet.z) < 1e-9, '정동에서 떠 정서로 진다');
  assert.ok(sunNoon.z > 0, '한낮에는 남쪽 하늘에 있다');
  assert.ok(sunNoon.y > sunRise.y && sunNoon.y > sunSet.y);
  assert.equal(celestialDirection(23, 'sun'), null);
  const moonRise = celestialDirection(SUNSET, 'moon');
  const moonMidnight = celestialDirection(0.5, 'moon');
  const moonSet = celestialDirection(SUNRISE, 'moon');
  assert.ok(moonRise.x > 0 && moonSet.x < 0);
  assert.ok(moonMidnight.z > 0);
  assert.ok(moonMidnight.y > moonRise.y && moonMidnight.y > moonSet.y);
  assert.equal(celestialDirection(12, 'moon'), null);
});

test('새벽빛은 동쪽, 저녁빛은 서쪽에서 온다', () => {
  const dawn = sunDirection(7.8, 0.9, 0.1);
  const dusk = sunDirection(17.1, 1, 0);
  assert.ok(dawn.x > 0 && dawn.z > 0);
  assert.ok(dusk.x < 0 && dusk.z > 0);
  for (const hour of [8, 12, 16, 17]) {
    const disc = celestialDirection(hour, 'sun');
    const light = sunDirection(hour, 0, 0);
    const a = new THREE.Vector2(disc.x, disc.z).normalize();
    const b = new THREE.Vector2(light.x, light.z).normalize();
    assert.ok(a.distanceTo(b) < 1e-8, `${hour}시 해와 그림자의 방위가 같다`);
  }
});

test('곡면 바다의 실제 수평선에서 해와 달이 반씩 보인다', () => {
  const originalDocument = globalThis.document, originalCurve = U.uCurve.value;
  globalThis.document = { createElement: () => mockCanvas() };
  U.uCurve.value = 0.0016;
  let dayNight;
  try {
    const world = mockWorld();
    world.water = { position: { y: -0.55 } };
    dayNight = new DayNight(world);
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 400);
    camera.position.set(0, 2, 0);
    camera.lookAt(0, 2, -120);
    const expectedSlope = -2 * Math.sqrt((camera.position.y - world.water.position.y) * U.uCurve.value);
    for (const [hour, disc] of [[SUNRISE, dayNight.sunDisc], [SUNSET, dayNight.sunDisc], [SUNSET, dayNight.moonDisc], [SUNRISE, dayNight.moonDisc]]) {
      dayNight.update(hour, 0, camera);
      const relative = disc.position.clone().sub(camera.position);
      assert.ok(disc.visible);
      assert.ok(Math.abs(disc.userData.horizon.value - 0.5) < 1e-8);
      assert.ok(Math.abs(relative.y / Math.hypot(relative.x, relative.z) - expectedSlope) < 1e-8);
    }
    assert.equal(seaHorizonDip(2, -0.55, 0), 0, '평평한 장면은 원래 수평선을 쓴다');
  } finally {
    dayNight?.dispose();
    U.uCurve.value = originalCurve;
    globalThis.document = originalDocument;
  }
});

test('구름은 먼 월드 구면을 따라 이동하고 카메라를 따라가지 않는다', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => mockCanvas() };
  let dayNight;
  try {
    const world = mockWorld();
    dayNight = new DayNight(world);
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 1100);
    const starPoints = dayNight.starDome.children;
    assert.equal(starPoints.reduce((count, points) => count + points.geometry.attributes.position.count, 0), 95);
    assert.ok(starPoints.every((points) => points.isPoints && !points.material.sizeAttenuation),
      '별은 구면 텍스처의 극점에서 늘어나지 않는 화면 고정 크기 점으로 그린다');
    assert.ok(starPoints.every(isWorldSkyObject), '별도 지형 거리 숨김의 대상이 아니다');
    const starPositions = starPoints.flatMap((points) => Array.from({ length: points.geometry.attributes.position.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(points.geometry.attributes.position, i)));
    assert.ok(starPositions.every((position) => Math.abs(position.length() - 315) < 0.001), '별은 돔 위에 놓인다');
    assert.ok(starPositions.some((position) => position.y / position.length() > Math.sin(THREE.MathUtils.degToRad(75))),
      '머리 위에도 둥근 별이 보인다');
    camera.position.set(10, 3, 20);
    camera.lookAt(10, 3, -100);
    dayNight.update(12, 0, camera);
    assert.ok(world.scene.children.includes(dayNight.skyDome));
    assert.ok(world.scene.children.includes(dayNight.cloudField));
    assert.ok(dayNight.skyDome.position.equals(camera.position));
    assert.ok(dayNight.cloudField.position.equals(new THREE.Vector3()), '구름 필드는 카메라에 붙지 않는다');
    assert.equal(dayNight.starDome.visible, false, '낮에는 밝기 때문에 별을 그리지 않는다');
    assert.equal(dayNight.cloudSprites.length, 40);
    assert.equal(dayNight.cloudSprites.filter((sprite) => sprite.visible).length, cloudCountForPeriod(0));
    assert.ok(dayNight.cloudSprites.some((sprite) => sprite.userData.layout.polar > 1.3), '지평선 가까운 구름도 있다');
    const cloud = dayNight.cloudSprites.find((sprite) => sprite.visible);
    assert.equal(isWorldSkyObject(cloud), true, '먼 구름은 80단위 지형 숨김의 대상이 아니다');
    const vertex = (mesh) => {
      mesh.updateMatrixWorld(true);
      return new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 0).applyMatrix4(mesh.matrixWorld);
    };
    const start = vertex(cloud);
    assert.equal(cloud.isMesh, true);
    assert.equal(cloud.position.length(), 0, '구름 구면의 중심은 월드 원점에 고정된다');
    for (let i = 0; i < cloud.geometry.attributes.position.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(cloud.geometry.attributes.position, i);
      assert.ok(Math.abs(point.length() - CLOUD_SHELL_RADIUS) < 0.001, '구름 이미지 전체가 휘어진 구면에 놓인다');
    }
    const startRotation = cloud.rotation.y;
    camera.lookAt(100, 20, 20);
    dayNight.update(12, 0, camera);
    assert.ok(vertex(cloud).distanceTo(start) < 1e-5, '시점만 돌려도 구름은 월드의 같은 자리에 남는다');
    assert.equal(cloud.rotation.y, startRotation, '시점 회전에 구름 면의 방향이 따라가지 않는다');
    dayNight.update(12, 5, camera);
    assert.equal(dayNight.cloudField.rotation.y, 0, '구름 하늘 전체를 회전시키지 않는다');
    assert.ok(Math.abs(cloud.rotation.y - 5 * 0.6 / CLOUD_SHELL_RADIUS) < 1e-8, '구름은 하늘 구면을 따라 천천히 회전한다');
    assert.ok(Math.abs(vertex(cloud).length() - CLOUD_SHELL_RADIUS) < 0.001, '회전 중에도 구름은 같은 구면에 남는다');
    dayNight.update(23, 6, camera);
    assert.equal(dayNight.starDome.visible, true);
    assert.ok(starPoints.every((points) => points.material.opacity === 1));
    assert.equal(cloud.visible, true, '밤에도 같은 구름이 남는다');
    assert.ok(cloud.material.color.b > cloud.material.color.r, '밤빛이 구름에 적용된다');
    assert.ok(Math.abs(dayNight.starDome.rotation.y) < 0.02, '별은 천천히 움직인다');
    dayNight.update(23, 7, camera);
    const beforeMove = vertex(cloud);
    const beforeDistance = beforeMove.distanceTo(camera.position);
    camera.position.set(120, 8, 7);
    dayNight.update(23, 7, camera);
    assert.ok(dayNight.skyDome.position.equals(camera.position), '이동해도 하늘은 멀리 유지된다');
    assert.ok(dayNight.cloudField.position.equals(new THREE.Vector3()));
    assert.ok(vertex(cloud).distanceTo(beforeMove) < 1e-5, '카메라가 이동해도 구름은 같은 월드 좌표에 남는다');
    assert.ok(Math.abs(beforeDistance - beforeMove.distanceTo(camera.position)) > 1, '시점 이동으로 실제 거리가 달라져 원근감이 생긴다');
  } finally {
    dayNight?.dispose();
    globalThis.document = originalDocument;
  }
});

test('구름은 높은 하늘까지 배치하되 관찰자 머리 위에서만 서서히 사라진다', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => mockCanvas() };
  let dayNight;
  try {
    dayNight = new DayNight(mockWorld());
    assert.ok(dayNight.cloudSprites.some((cloud) => cloud.userData.layout.polar < Math.PI / 2 - 0.55),
      '빨간 선 근처의 높은 하늘에도 구름이 배치된다');
    assert.equal(cloudZenithOpacity(THREE.MathUtils.degToRad(60)), 1);
    assert.ok(cloudZenithOpacity(THREE.MathUtils.degToRad(65)) > 0);
    assert.equal(cloudZenithOpacity(THREE.MathUtils.degToRad(69)), 0);
    const cloud = dayNight.cloudSprites[0];
    const center = cloud.userData.center;
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 1100);
    camera.position.set(center.x, 2, center.z);
    dayNight.update(12, 0, camera);
    assert.equal(cloud.visible, false, '구름 바로 아래에서 수직 위를 올려다보면 숨긴다');
    camera.position.set(0, 2, 0);
    dayNight.update(12, 0, camera);
    assert.equal(cloud.visible, true, '같은 구름도 낮은 각도에서 다시 보인다');
  } finally {
    dayNight?.dispose();
    globalThis.document = originalDocument;
  }
});

test('새 구름 이미지 네 장이 로드되면 열다섯 가지 구름 텍스처를 갱신한다', () => {
  const originalDocument = globalThis.document, originalImage = globalThis.Image;
  globalThis.document = { createElement: () => mockCanvas() };
  globalThis.Image = class { width = 1774; height = 887; };
  let dayNight;
  try {
    dayNight = new DayNight(mockWorld());
    assert.equal(dayNight.cloudAtlases.length, 4);
    assert.equal(dayNight.cloudTextures.length, 15);
    dayNight.cloudAtlases.forEach((atlas, index) =>
      assert.match(atlas.src, new RegExp(`textures/sky-cloud-atlas-v${index + 1}\\.png$`)));
    const versions = dayNight.cloudTextures.map((texture) => texture.version);
    dayNight.cloudAtlases.forEach((atlas) => atlas.onload());
    dayNight.cloudTextures.forEach((texture, index) => {
      assert.equal(texture.version, versions[index] + 1);
    });
  } finally {
    dayNight?.dispose();
    globalThis.document = originalDocument;
    globalThis.Image = originalImage;
  }
});

test('구름 수는 8~40개에서 달라지고 2분에 걸쳐 천천히 전환된다', () => {
  const counts = Array.from({ length: 100 }, (_, period) => cloudCountForPeriod(period));
  assert.ok(counts.every((count) => count >= 8 && count <= 40));
  assert.ok(new Set(counts).size > 20);
  assert.ok(counts.reduce((sum, count) => sum + count, 0) / counts.length < 24,
    '구름이 적은 하늘이 더 자주 나온다');
  const period = counts.findIndex((count, index) => index > 0 && count !== counts[index - 1]);
  const index = Math.min(counts[period], counts[period - 1]);
  const start = period * 240;
  assert.ok(Math.abs(cloudPresence(index, start - 0.001) - cloudPresence(index, start)) < 0.001,
    '날씨 주기가 바뀔 때 구름이 갑자기 나타나지 않는다');
  assert.ok(Math.abs(cloudPresence(index, start + 60) - 0.5) < 0.001);
  assert.equal(cloudPresence(index, start + 120), counts[period] > counts[period - 1] ? 1 : 0);
});

test('해와 달은 화면 비율과 무관한 정사각형 스프라이트이고 카메라 이동을 따라간다', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => mockCanvas() };
  try {
    const world = mockWorld();
    const dayNight = new DayNight(world);
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 400);
    camera.position.set(10, 5, -3);
    camera.lookAt(10, 5, -120);
    dayNight.update(12.5, 0, camera);
    assert.equal(dayNight.sunDisc.visible, true);
    assert.equal(dayNight.moonDisc.visible, false);
    assert.equal(world.sun.castShadow, true);
    assert.equal(world.footShadow.visible, true);
    assert.equal(dayNight.sunDisc.scale.x, dayNight.sunDisc.scale.y);
    assert.equal(dayNight.moonDisc.scale.x, dayNight.moonDisc.scale.y);
    assert.equal(dayNight.moonDisc.material.map.image.width, 256);
    const shader = { uniforms: {}, fragmentShader: '#include <map_pars_fragment>\n#include <map_fragment>' };
    dayNight.moonDisc.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uSkyHorizon, dayNight.moonDisc.userData.horizon);
    assert.match(shader.fragmentShader, /vMapUv\.y < uSkyHorizon/);
    const visibleDiameter = (disc, pixels) => (disc.scale.x * pixels / 128) /
      (2 * 120 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    assert.ok(visibleDiameter(dayNight.sunDisc, 46) > 0.1);
    assert.equal(dayNight.sunDisc.scale.x, dayNight.moonDisc.scale.x);
    assert.ok(visibleDiameter(dayNight.moonDisc, 46) > 0.1);
    const firstRelative = dayNight.sunDisc.position.clone().sub(camera.position);
    camera.aspect = 1 / 2;
    camera.updateProjectionMatrix();
    camera.position.set(-20, 5, 30);
    dayNight.update(12.5, 1, camera);
    assert.ok(dayNight.sunDisc.position.clone().sub(camera.position).distanceTo(firstRelative) < 1e-8);
    dayNight.update(17.1, 1.5, camera);
    assert.equal(dayNight.sunDisc.visible, true, '석양 동안 해가 남아 있다');
    dayNight.update(SUNSET - 0.01, 1.7, camera);
    assert.equal(dayNight.sunDisc.material.opacity, 1, '지평선 위에서는 페이드하지 않는다');
    dayNight.update(SUNSET, 1.8, camera);
    assert.equal(dayNight.sample(6).night, 1, '겨울 오전 6시는 밤이다');
    assert.equal(dayNight.sample(18).night, 1, '겨울 오후 6시에는 밤하늘이 된다');
    assert.equal(dayNight.sunDisc.visible, true, '원판의 위쪽 절반이 지평선에 걸린다');
    assert.ok(Math.abs(dayNight.sunDisc.userData.horizon.value - 0.5) < 1e-8);
    assert.equal(world.sun.castShadow, false, '일몰 뒤에는 실시간 그림자가 없다');
    assert.equal(world.footShadow.visible, false, '발밑 장식 그림자도 숨긴다');
    dayNight.update(SUNSET + 0.35, 1.9, camera);
    assert.equal(dayNight.sunDisc.visible, false, '완전히 지면 렌더링하지 않는다');
    assert.equal(dayNight.sunDisc.material.opacity, 0);
    dayNight.update(0.5, 2, camera);
    assert.equal(dayNight.sunDisc.visible, false);
    assert.equal(dayNight.moonDisc.visible, true);
    assert.equal(dayNight.moonDisc.material.opacity, 1);
    dayNight.update(SUNRISE - 0.01, 2.2, camera);
    assert.equal(dayNight.moonDisc.material.opacity, 1, '월몰 직전까지 달은 불투명하다');
    dayNight.update(SUNRISE, 2.3, camera);
    assert.equal(dayNight.moonDisc.visible, true, '달도 절반씩 지평선으로 내려간다');
    dayNight.update(SUNRISE + 0.5, 2.4, camera);
    assert.equal(dayNight.moonDisc.visible, false);
    assert.equal(dayNight.moonDisc.material.opacity, 0);
    dayNight.update(SUNRISE - 0.1, 2.5, camera);
    assert.equal(dayNight.sunDisc.visible, true, '일출 전 지평선 아래에서 해가 올라온다');
    assert.ok(dayNight.sunDisc.userData.horizon.value > 0.5);
    assert.equal(dayNight.sunDisc.material.opacity, 1);
    dayNight.dispose();
    assert.equal(world.scene.children.includes(dayNight.sunDisc), false);
    assert.equal(world.scene.children.includes(dayNight.moonDisc), false);
  } finally {
    globalThis.document = originalDocument;
  }
});

test('눈이 내리면 낮의 햇빛과 태양 원판이 3%까지 흐려지고 하늘이 어두워진다', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => mockCanvas() };
  let dayNight;
  try {
    const world = mockWorld();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 2, 0);
    dayNight = new DayNight(world);
    dayNight.update(12, 0, camera, 0);
    const clearSun = world.sun.intensity;
    const clearFog = world.scene.fog.color.clone();
    const clearSky = dayNight.lastKey;
    assert.equal(dayNight.sunDisc.material.opacity, 1);

    dayNight.update(12, 0, camera, 0.5);
    assert.ok(Math.abs(world.sun.intensity / clearSun - 0.515) < 1e-8);
    assert.ok(Math.abs(dayNight.sunDisc.material.opacity - 0.515) < 1e-8);
    assert.notEqual(dayNight.lastKey, clearSky);

    dayNight.update(12, 0, camera, 1);
    assert.ok(Math.abs(world.sun.intensity / clearSun - 0.03) < 1e-8);
    assert.ok(Math.abs(dayNight.sunDisc.material.opacity - 0.03) < 1e-8);
    assert.ok(world.scene.fog.color.r < clearFog.r);

    dayNight.update(12, 0, camera, 0);
    assert.equal(world.sun.intensity, clearSun);
    assert.ok(world.scene.fog.color.equals(clearFog));
    assert.equal(dayNight.lastKey, clearSky);

    dayNight.update(23, 0, camera, 1);
    assert.ok(Math.abs(world.sun.intensity / dayNight.sample(23).li - 0.03) < 1e-8,
      '눈이 계속 내리면 야간 방향광도 갑자기 원래 밝기로 돌아오지 않는다');
    assert.equal(dayNight.moonDisc.material.opacity, 1);

    for (const hour of [SUNSET - 0.001, SUNSET, SUNSET + 0.001]) {
      dayNight.update(hour, 0, camera, 1);
      assert.ok(Math.abs(world.sun.intensity / dayNight.sample(hour).li - 0.03) < 1e-8,
        `일몰 경계 ${hour}시에서 눈의 광량 배율이 유지된다`);
    }
    dayNight.update(SUNSET + 0.001, 0, camera, 0);
    assert.equal(world.sun.intensity, dayNight.sample(SUNSET + 0.001).li,
      '눈이 그치면 시간대에 맞는 기존 광량으로 복원된다');
  } finally {
    dayNight?.dispose();
    globalThis.document = originalDocument;
  }
});
