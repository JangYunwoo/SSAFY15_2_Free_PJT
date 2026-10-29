// 운전면허시험장 출발선 옆 시험관 박문기 (말 걸기 · 시험은 옆 🚦 안내판에서)
//  흰 셔츠 · 짙은 바지 · 희끗한 짧은 머리 · 목걸이 줄 끝 '심판' 명찰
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
    '출발선 옆 🚦 안내판에서 접수하면 바로 시작이에요. 경사로에서 멈추고, 빨간불에 멈추고, 주차 칸에 딱 넣고!',
    '정지선 그냥 지나가면 실격이에요. 나는 다 보고 있어요.',
    '자, 긴장 풀고. 합격하면 첫 레이스가 기다리고 있어요!',
  ],
});

// 목걸이 줄 + 명찰 (가슴 앞)
function lanyard(av) {
  const g = new THREE.Group(), cord = toonMat({ color: '#1c1c22' }), s = av.s;
  const top = av.chestY(0.98), bottom = av.chestY(0.42), z = av.frontZ() + 0.02 * s, half = 0.55 * s;
  for (const side of [-1, 1]) {
    const len = Math.hypot(half, top - bottom);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, len, 0.008), cord);
    m.position.set(side * half / 2, (top + bottom) / 2, z);
    m.rotation.z = side * Math.atan2(half, top - bottom);
    g.add(m);
  }
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.01), toonMat({ map: signTexture('심판 박문기', { w: 96, h: 56, size: 15, bg: '#f3e2b8', fg: '#3a2a16' }) }));
  card.position.set(0, bottom - 0.04, z + 0.01);
  g.add(card);
  av.torso.add(g);
}

export function buildLicenseExaminer(world) {
  const { x, z, face } = EXAMINER;
  world.villagers.push(new Villager(world, DEF, x, z, face, { dress: lanyard }));
  world.interactables.push({ x, z, r: 1.3, kind: 'dialog', label: `${DEF.name}에게 말 걸기`, name: DEF.name, tag: DEF.tag, lines: DEF.lines });
}
