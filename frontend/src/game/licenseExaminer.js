// 운전면허시험장 출발선 옆 시험관 박문기 (말 걸면 "시험 볼래요?" [예] → 시험 시작 · licenseTestRun.js 가 onChoose 를 이어 줌)
//  흰 셔츠 · 짙은 바지 · 희끗한 짧은 머리 · 빨간 목걸이 줄 끝 '심판' 명찰
import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { LINES, ROAD_W } from './licenseYard.js';

// 출발선 동쪽 잔디 (코스 밖) · 출발선 쪽(서쪽)을 봄
export const EXAMINER = Object.freeze({ x: LINES.start.x + ROAD_W / 2 + 2, z: LINES.start.z + 1.8, face: -Math.PI / 2 });

const DEF = Object.freeze({
  name: '시험관 박문기',
  tag: '#1F4F9A',
  look: npcLook({ shirt: '#f7f6f1', pants: '#3a3f4a', hair: '#cfc9bf', skin: '#e8b48e', shoe: '#2b2b2f', hairStyle: 'buzz' }),
  lines: [
    '어이, 거기! 운전면허 보러 왔어요?',
    '경사로에서 멈추고, 빨간불에 멈추고, 주차 칸에 딱 넣고! 정지선 그냥 지나가면 실격이에요. 나는 다 보고 있어요.',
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

export function buildLicenseExaminer(world) {
  const { x, z, face } = EXAMINER;
  world.villagers.push(new Villager(world, DEF, x, z, face, { dress: lanyard }));
  world.interactables.push({ x, z, r: 1.3, kind: 'dialog', label: `${DEF.name}에게 말 걸기`, name: DEF.name, tag: DEF.tag, lines: DEF.lines,
    choices: ['예', '아니오'], examiner: true, onChoose: () => {} }); // onChoose: licenseTestRun.js
}
