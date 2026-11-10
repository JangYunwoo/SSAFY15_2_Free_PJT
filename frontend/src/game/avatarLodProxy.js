import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { normalizeLook } from './character.js';
import { charMat } from './toon.js';

// 멀리 있는 캐릭터 실루엣 (메시 1개 · 그리기 1번): 아바타(키 1.7)와 같은 2등신 눈사람 모양
//  큰 공 머리 (위는 머리카락 색 · 아래는 얼굴색) + 종 모양 몸통 (윗옷 색) + 짧은 다리 (바지 색)
//  위아래로 돌려 만든 모양이라 어느 쪽에서 봐도 같아서 돌릴 필요가 없음
//  치수: character.js PROP.human 을 Avatar(height 1.7) 로 잰 값 (머리 중심 1.21 · 머리카락 포함 반지름 ≈0.47 · 몸통 0.31~0.91 · 엉덩이 0.35)
const HEAD = { y: 1.22, r: 0.46, hairFrom: 1.3 };
const BODY = { y0: 0.3, y1: 0.92, r0: 0.26, r1: 0.17 };
const LEG = { y1: 0.36, r: 0.17 };
// 부위마다 색 번호 (0 머리카락 · 1 얼굴 · 2 윗옷 · 3 바지). 부위별로 칠한 뒤 합쳐서 경계에서 색이 섞이지 않게
const PARTS = [
  [new THREE.SphereGeometry(HEAD.r, 10, 8).scale(1.04, 0.96, 0.94).translate(0, HEAD.y, 0), (y) => (y > HEAD.hairFrom ? 0 : 1)],
  [new THREE.CylinderGeometry(BODY.r1, BODY.r0, BODY.y1 - BODY.y0, 10, 1).scale(1, 1, 0.84).translate(0, (BODY.y0 + BODY.y1) / 2, 0), () => 2],
  [new THREE.CylinderGeometry(LEG.r * 0.92, LEG.r, LEG.y1, 10, 1).scale(1, 1, 0.8).translate(0, LEG.y1 / 2, 0), () => 3],
];

// 캐릭터와 같은 툰 재질 (조명을 받아 밤에는 같이 어두워짐 · 예전 basic 재질은 밤에 혼자 환하게 빛났음)
const MATERIAL = charMat({ vertexColors: true });
const GEOMETRIES = new Map();

const color = (value, fallback) => new THREE.Color(typeof value === 'string' ? value : fallback);

function geometryFor(lookIn) {
  const look = normalizeLook(lookIn);
  const skin = look.type === 'human' ? look.skin : look.fur;
  const colors = [look.hair || skin, skin, look.topColors?.[0] || look.shirt, look.bottomColors?.[0] || look.pants || look.fur]
    .map((value, i) => color(value, ['#6b4226', '#ffdcbf', '#ffffff', '#4a6fa5'][i]));
  const key = colors.map((item) => item.getHexString()).join('|');
  if (GEOMETRIES.has(key)) return GEOMETRIES.get(key);

  const geometry = mergeGeometries(PARTS.map(([part, pick]) => {
    const g = part.clone(), position = g.attributes.position, vertexColors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) { const item = colors[pick(position.getY(i))]; vertexColors.set([item.r, item.g, item.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(vertexColors, 3));
    return g;
  }));
  GEOMETRIES.set(key, geometry);
  return geometry;
}

export function createAvatarLodProxy(look) {
  const proxy = new THREE.Mesh(geometryFor(look), MATERIAL);
  proxy.castShadow = false;
  proxy.receiveShadow = false;
  proxy.userData.shadowSet = true;
  proxy.visible = false;
  return proxy;
}
