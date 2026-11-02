import * as THREE from 'three';
import { PERSON } from './seoulMap.js';

export const QUEST_MARKER_SIZE = Object.freeze({ width: 0.56, height: 0.7, headGap: 0.08 });

// 카메라 방향을 따라가는 표식. 깊이 검사를 유지해 건물 뒤에서는 가린다.
export function createQuestMarker() {
  const materials = Object.fromEntries(['!', '?'].map((text) => {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    // 낮의 잔디와 밤의 어두운 배경 모두에서 읽히는 밝은 배지와 짙은 테두리.
    ctx.shadowColor = 'rgba(39, 31, 24, 0.35)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
    ctx.beginPath(); ctx.roundRect(9, 5, 110, 146, 28);
    ctx.fillStyle = text === '?' ? '#fff1c2' : '#fff9e8'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#785025'; ctx.stroke();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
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
    ctx.lineWidth = 29; ctx.strokeStyle = '#ffffff'; draw();
    ctx.lineWidth = 25; ctx.strokeStyle = '#51351d'; draw();
    ctx.lineWidth = 19; ctx.strokeStyle = '#ffdf30'; draw();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return [text, new THREE.SpriteMaterial({ map, depthTest: true, depthWrite: false, toneMapped: false })];
  }));
  const sprite = new THREE.Sprite(materials['!']);
  sprite.scale.set(QUEST_MARKER_SIZE.width, QUEST_MARKER_SIZE.height, 1); sprite.visible = false;
  sprite.name = 'npc-quest-marker';
  return {
    sprite,
    update(symbol, x, y, z) {
      sprite.visible = !!materials[symbol];
      if (sprite.visible) { sprite.material = materials[symbol]; sprite.position.set(x, y, z); }
    },
    dispose() { sprite.removeFromParent(); Object.values(materials).forEach((m) => { m.map.dispose(); m.dispose(); }); },
  };
}

export function questMarkerHeight(villager, time) {
  const avatar = villager.av;
  const headTop = (avatar?.root.position.y || 0) + (avatar?.height || 1.5) * (avatar?.root.scale.y ?? PERSON);
  return headTop + QUEST_MARKER_SIZE.height / 2 + QUEST_MARKER_SIZE.headGap + Math.sin(time * 3) * 0.025;
}

export function questMarkerSymbol(states) {
  return states.includes('ready') ? '?' : states.includes('open') ? '!' : null;
}
