import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const ctx = new Proxy({}, { get: (o, k) => o[k] ?? (() => ({ addColorStop() {}, width: 1 })) });
globalThis.document ??= { createElement: () => ({ style: {}, getContext: () => ctx }) };
const { Avatar, defaultLook, HAT_FIT } = await import('../src/game/character.js');
const { CUSTOM_ITEMS } = await import('../src/data/customization.js');
const { ITEMS } = await import('../src/data/catalog.js');
const look = (patch) => ({ ...defaultLook(), type: 'human', hairStyle: 'short', ...patch });

test('챙 모자의 착용선은 머리 중심 위 2~3.2칸에 내려앉고 머리 크기와 함께 변한다', () => {
  const hats = ['cap_green', 'cap_chimchak_patch', 'straw', 'boater_straw_red', 'cap_newsboy_mustard'];
  for (const type of ['human', 'cat']) for (const height of [1.2, 1.7, 2.1]) for (const hat of hats) {
    const av = new Avatar(look({ type, hat }), { height });
    const item = CUSTOM_ITEMS[hat] || ITEMS[hat];
    assert.ok(item && av.hatRoot, hat);
    av.root.updateMatrixWorld(true);
    const p = new THREE.Vector3(0, (HAT_FIT[item.style].cut + (type === 'human' ? 0 : 0.6)) * av.s, 0);
    av.hatRoot.localToWorld(p);
    av.joints.head.worldToLocal(p);
    const wearingLine = p.y / av.s - av.hc;
    assert.ok(wearingLine >= 2 && wearingLine <= 3.2, `${type}/${height}/${hat}: ${wearingLine}`);
  }
});

test('뉴스보이 캡과 일반 베레모는 서로 다른 착용 위치에 맞춘 머리 메시를 쓴다', () => {
  const beret = Object.values(CUSTOM_ITEMS).find(it => it.style === 'beret' && !it.brim);
  assert.ok(beret);
  const hair = hat => new Avatar(look({ hat })).meshes.find(m => m.userData.hairPaint).geometry;
  const plain = hair(beret.id), news = hair('cap_newsboy_mustard');
  assert.notEqual(news, plain, '모자 종류의 착용 위치가 캐시에 섞이면 안 됨');
  assert.equal(hair(beret.id), plain, '재착용해도 원래 메시 사용');
  assert.equal(hair('cap_newsboy_mustard'), news);
});

test('볼캡 챙은 앞쪽에만 붙고 끝이 자연스럽게 휘며 윗면이 위를 향한다', () => {
  const av = new Avatar(look({ hat: 'cap_green' }));
  const visor = av.meshes.find(m => m.userData.capVisor);
  assert.ok(visor);
  const p = visor.geometry.attributes.position, n = visor.geometry.attributes.normal;
  let back = -Infinity, front = Infinity, up = 0;
  for (let i = 0; i < p.count; i++) {
    assert.ok(p.getZ(i) >= 4.15 && p.getZ(i) <= 7.3, '원반이 머리 속이나 뒤로 뻗지 않음');
    assert.ok(Number.isFinite(n.getY(i)));
    if (Math.abs(p.getX(i)) < 0.1 && n.getY(i) > 0.5) {
      if (p.getZ(i) < 5.5) back = Math.max(back, p.getY(i));
      if (p.getZ(i) > 7) front = Math.min(front, p.getY(i));
      up++;
    }
  }
  assert.ok(up > 0 && Number.isFinite(back) && Number.isFinite(front));
  assert.ok(back - front > 0.2, '챙 끝은 뿌리보다 아래로 휨');
  assert.equal(visor.geometry, new Avatar(look({ hat: 'cap_chimchak_patch' })).meshes.find(m => m.userData.capVisor).geometry, '곡면은 한 번 만들어 공유');
});

test('볼캡 뒤쪽 머리는 실제 크라운 삼각형 표면에서 떨어져 있어 겹쳐 보이지 않는다', () => {
  const ray = new THREE.Raycaster(), v = new THREE.Vector3(), q = new THREE.Vector3(), origin = new THREE.Vector3();
  for (const hairStyle of ['short', 'long', 'curly']) {
    const av = new Avatar(look({ hat: 'cap_green', hairStyle }));
    av.root.updateMatrixWorld(true);
    const crown = av.hatRoot.children.find(m => m.geometry?.type === 'SphereGeometry');
    const inv = av.hatRoot.matrixWorld.clone().invert();
    let checked = 0;
    for (const m of av.joints.head.children) {
      if (!m.isMesh || m.userData.part !== 'body') continue;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        q.copy(v).applyMatrix4(inv).divideScalar(av.s);
        if (q.z > -2.8 || q.y < 2.6 || q.y > 6.8) continue;
        const d = Math.hypot(q.x, q.z + 0.2);
        origin.set(q.x * 20 / d, q.y, (q.z + 0.2) * 20 / d - 0.2).multiplyScalar(av.s);
        av.hatRoot.localToWorld(origin);
        ray.set(origin, v.clone().sub(origin).normalize());
        const hit = ray.intersectObject(crown, false)[0];
        if (!hit) continue;
        const gap = (v.distanceTo(origin) - hit.distance) / av.s;
        assert.ok(gap >= 0.1, `${hairStyle}: 뒤쪽 표면 간격 ${gap}`);
        checked++;
      }
    }
    assert.ok(checked > 30, `${hairStyle}: 실제 뒤통수 꼭짓점 검사`);
  }
});
