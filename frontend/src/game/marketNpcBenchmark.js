import * as THREE from 'three';
import { Avatar, npcLook } from './character.js';
import { MarketNavigation } from './marketNavigation.js';
import { MarketNpcVisitors, MARKET_CROWD_LOOKS } from './marketNpcVisitors.js';

const FIXED_LOOKS = [
  npcLook({ type: 'bear', fur: '#9b7656', shirt: '#3f8cb5', pants: '#284a67', accent: '#e5c9a7' }),
  npcLook({ type: 'human', shirt: '#dbeef0', pants: '#304e62', hair: '#252d31', hairStyle: 'short' }),
  npcLook({ type: 'human', shirt: '#f0efe5', pants: '#304e62', hair: '#44302b', hairStyle: 'bob' }),
];

function percentile(values, fraction) {
  const ordered = [...values].sort((a, b) => a - b);
  return Number(ordered[Math.floor((ordered.length - 1) * fraction)].toFixed(2));
}

// 고정 직원 3명 + 개별 출입 NPC 11명, 동일한 3D 장면에서 등장 프레임을 재현한다.
export async function runMarketNpcBenchmark(pooled, { frames = 240, churnEvery = 12 } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dce9ed');
  scene.add(new THREE.HemisphereLight('#ffffff', '#8899aa', 2));
  const camera = new THREE.OrthographicCamera(-25, 25, 14, -14, 0.1, 100);
  camera.position.set(0, 24, 20);
  camera.lookAt(0, 0, 0);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'low-power' });
  renderer.setSize(960, 540);
  renderer.domElement.style.cssText = 'position:fixed;inset:0;width:960px;height:540px;pointer-events:none';
  document.body.append(renderer.domElement);
  const fixed = FIXED_LOOKS.map((look, index) => {
    const avatar = new Avatar(look, { height: 1.7 });
    avatar.root.position.set(-13 + index * 3.2, 0, -9);
    scene.add(avatar.root);
    return avatar;
  });
  const visitors = new MarketNpcVisitors({
    scene, navigation: new MarketNavigation(), pooled, visible: true,
    createAvatar: (_route, index) => new Avatar(npcLook(MARKET_CROWD_LOOKS[index]), { height: 1.7 }),
  });
  // 실제 지도에서는 네 명이 늦게 입장하지만, 비교 실험은 두 방식 모두 14명으로 맞춘다.
  for (const slot of visitors.slots) visitors.enter(slot.index);
  const frameMs = [], churnMs = [], rafMs = [];
  let previousRaf;
  try {
    // WebGL/재질 캐시와 JIT를 예열한 뒤 기록한다.
    for (let frame = -30; frame < frames; frame++) {
      const raf = await new Promise(requestAnimationFrame);
      if (frame >= 0 && previousRaf != null) rafMs.push(raf - previousRaf);
      previousRaf = raf;
      const started = performance.now();
      if (frame % churnEvery === 0) {
        const begin = performance.now();
        for (let index = 0; index < visitors.slots.length; index++) visitors.recycle(index);
        if (frame >= 0) churnMs.push(performance.now() - begin);
      }
      visitors.update(1 / 60, raf / 1000);
      for (const avatar of fixed) avatar.animate(1 / 60, raf / 1000, { fidget: true, yaw: 0 });
      renderer.render(scene, camera);
      if (frame >= 0) frameMs.push(performance.now() - started);
    }
    return {
      mode: pooled ? 'pooled' : 'plain', fixedNpcCount: fixed.length, visitorCount: visitors.activeCount(),
      frames, churnEvery, stats: { ...visitors.stats },
      frameMs: { p50: percentile(frameMs, 0.5), p95: percentile(frameMs, 0.95), max: percentile(frameMs, 1) },
      churnMs: { p50: percentile(churnMs, 0.5), p95: percentile(churnMs, 0.95), max: percentile(churnMs, 1) },
      rafMs: { p50: percentile(rafMs, 0.5), p95: percentile(rafMs, 0.95), max: percentile(rafMs, 1) },
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      renderCalls: renderer.info.render.calls,
      geometries: renderer.info.memory.geometries,
    };
  } finally {
    visitors.dispose();
    fixed.forEach((avatar) => avatar.dispose());
    renderer.dispose();
    renderer.domElement.remove();
  }
}
