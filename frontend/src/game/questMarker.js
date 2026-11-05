import * as THREE from 'three';
import { PERSON } from './seoulMap.js';
import { U } from './toon.js';

export const QUEST_MARKER_SIZE = Object.freeze({ width: 0.7, height: 0.875, headGap: 0.08 });

// 일반 퀘스트 표식은 건물에 가린다. 꼭 찾아야 하는 스토리 주민만 깊이 검사를 생략한다.
export function createQuestMarker({ throughWalls = false } = {}) {
  const materials = Object.fromEntries(['!', '?'].map((text) => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.scale(4, 4);
    // 둥근 획을 직접 그려 운영체제 글꼴에 관계없이 부드러운 모양을 유지한다.
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const draw = () => {
      ctx.beginPath();
      if (text === '!') { ctx.moveTo(64, 28); ctx.lineTo(64, 91); }
      else {
        ctx.moveTo(36, 49);
        ctx.bezierCurveTo(36, 16, 95, 15, 95, 49);
        ctx.bezierCurveTo(95, 72, 64, 73, 64, 95);
      }
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(64, 127); ctx.lineTo(64, 128); ctx.stroke();
    };
    // 어두운 외곽선 뒤에 노란 획을 얹어 밝은 잔디·하늘에서도 구분한다.
    ctx.lineWidth = 44; ctx.strokeStyle = '#624421'; draw();
    ctx.lineWidth = 34; ctx.strokeStyle = text === '?' ? '#ffe94a' : '#fff15a'; draw();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map, depthTest: !throughWalls, depthWrite: false, toneMapped: false });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uCurve = U.uCurve;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uCurve;')
        .replace('gl_Position = projectionMatrix * mvPosition;', `
          mvPosition.y -= mvPosition.z * mvPosition.z * uCurve;
          gl_Position = projectionMatrix * mvPosition;`);
    };
    material.customProgramCacheKey = () => 'quest-marker-world-curve';
    return [text, material];
  }));
  const sprite = new THREE.Sprite(materials['!']);
  sprite.scale.set(QUEST_MARKER_SIZE.width, QUEST_MARKER_SIZE.height, 1); sprite.visible = false;
  sprite.name = 'npc-quest-marker';
  if (throughWalls) sprite.renderOrder = 10;
  return {
    sprite,
    update(symbol, x, y, z) {
      sprite.visible = !!materials[symbol];
      if (sprite.visible) { sprite.material = materials[symbol]; sprite.position.set(x, y, z); }
    },
    dispose() { sprite.removeFromParent(); Object.values(materials).forEach((m) => { m.map.dispose(); m.dispose(); }); },
  };
}

export function questMarkerHeight(villager) {
  const avatar = villager.av;
  const headTop = (avatar?.root.position.y || 0) + (avatar?.height || 1.5) * (avatar?.root.scale.y ?? PERSON);
  return headTop + QUEST_MARKER_SIZE.height / 2 + QUEST_MARKER_SIZE.headGap;
}

export function questMarkerSymbol(states) {
  return states.includes('ready') ? '?' : states.includes('open') ? '!' : null;
}
