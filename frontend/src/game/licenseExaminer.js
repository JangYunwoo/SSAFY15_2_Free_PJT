// 운전면허시험장 출발선 옆 시험관 박문기 (말 걸면 "시험 볼래요?" [예] → 시험 시작 · licenseTestRun.js 가 onChoose 를 이어 줌)
//  전 무도 심판 · 현 운전면허 시험관. 흰 셔츠 · 짙은 바지 · 정수리가 벗어진 머리 + 희끗한 옆 · 뒷머리(말굽) · 빨간 목걸이 줄 끝 '심판' 명찰
import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { LINES, ROAD_W } from './licenseYard.js';

// 출발선 동쪽 잔디 (코스 밖) · 출발선 쪽(서쪽)을 봄
export const EXAMINER = Object.freeze({ x: LINES.start.x + ROAD_W / 2 + 2, z: LINES.start.z + 1.8, face: -Math.PI / 2 });

export const EXAMINER_DEF = Object.freeze({
  name: '박문기',
  sub: '전 무도 심판 · 현 운전면허 시험관',
  tag: '#1F4F9A',
  look: { ...npcLook({ shirt: '#f7f6f1', pants: '#3a3f4a', hair: '#e8b48e', skin: '#e8b48e', shoe: '#2b2b2f', hairStyle: 'buzz' }), top: 'shirt_white' },
  lines: [
    '어이, 거기! 무한도전 심판 하던 박문기예요. 요즘은 여기서 운전면허 시험관을 하고 있어요.',
    '운전면허 보러 왔어요?',
    '일시정지 표지판에서 멈추고, 빨간불에 멈추고, 주차 칸에 딱 넣고! 정지선 그냥 지나가면 실격이에요. 나는 다 보고 있어요.',
    '그리고 판마다 깜짝 상황이 나와요. 길 건너는 친구, 갑자기 튀어나오는 공, 갈림길 방향 지시! 실수하면 감점이니 침착하게~',
    '자, 시험 볼래요?',
  ],
});

// 목걸이 줄 + 명찰: 목 양옆에서 내려와 가슴 아래 명찰에서 모이는 V 자
function lanyard(av) {
  const g = new THREE.Group(), cord = toonMat({ color: '#a3242e' }), s = av.s;
  const top = av.chestY(1.0), bottom = av.chestY(0.3), z = av.frontZ() + 0.03 * s, half = 0.7 * s;
  const len = Math.hypot(half, top - bottom), tilt = Math.atan2(half, top - bottom);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.018, len, 0.01), cord);
    m.position.set(side * half / 2, (top + bottom) / 2, z);
    m.rotation.z = -side * tilt; // 위 끝이 바깥(목 옆)으로
    g.add(m);
  }
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.012), toonMat({ color: '#c9ccd2' }));
  clip.position.set(0, bottom, z + 0.004);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.01), toonMat({ map: signTexture('심판 박문기', { w: 96, h: 56, size: 15, bg: '#f3e2b8', fg: '#3a2a16' }) }));
  card.position.set(0, bottom - 0.055, z + 0.01);
  g.add(clip, card);
  av.torso.add(g);
}

// 정수리가 벗어진 머리: 머리카락(짧은 머리)을 숨기고, 머리 모양을 그대로 본뜬 희끗한 띠를 귀 위 옆머리 · 뒷머리에만 씌움
function baldHead(av) {
  const head = av.joints.head, shell = head.children.find((m) => m.userData.hairPaint);
  if (shell) for (const m of head.children) if (m.geometry === shell.geometry) m.visible = false;
  const skull = head.children.find((m) => m.geometry && m !== shell && m.userData.part === 'body');
  if (!skull) return;
  const src = skull.geometry, pos = src.attributes.position, idx = src.index, keep = [];
  // 머리 단위 구 좌표 (y: -1 턱 ~ 1 정수리 · z: +1 얼굴 앞)
  const inFringe = (y, z) => y < 0.38 && ((z < 0.05 && y > -0.12) || (z < -0.45 && y > -0.55));
  for (let i = 0; i < idx.count; i += 3) {
    const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (inFringe(y, z)) keep.push(a, b, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', pos.clone()); geo.setIndex(keep); geo.computeVertexNormals();
  const [rx, ry, rz] = av.P.head3, k = 1.045;
  av.add(head, geo, '#d9d5cd', 0, av.hc, 0, rx * k, ry * k, rz * k);
}

export const dressExaminer = (av) => { baldHead(av); lanyard(av); };

export function buildLicenseExaminer(world) {
  const { x, z, face } = EXAMINER;
  world.villagers.push(new Villager(world, EXAMINER_DEF, x, z, face, { dress: dressExaminer }));
  world.interactables.push({ x, z, r: 1.3, kind: 'dialog', label: `${EXAMINER_DEF.name} 시험관에게 말 걸기`, name: EXAMINER_DEF.name, sub: EXAMINER_DEF.sub, tag: EXAMINER_DEF.tag, lines: EXAMINER_DEF.lines,
    choices: ['예', '아니오'], examiner: true, onChoose: () => {} }); // onChoose: licenseTestRun.js
}
