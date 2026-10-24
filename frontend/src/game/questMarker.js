import * as THREE from 'three';
import { PERSON } from './seoulMap.js';

// 카메라 방향을 따라가는 표식. 깊이 검사를 유지해 건물 뒤에서는 가린다.
export function createQuestMarker() {
  const materials = Object.fromEntries(['!', '?'].map((text) => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 160;
    const ctx = canvas.getContext('2d');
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
    ctx.lineWidth = 27; ctx.strokeStyle = '#705018'; draw();
    ctx.lineWidth = 19; ctx.strokeStyle = '#ffdf30'; draw();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return [text, new THREE.SpriteMaterial({ map, depthWrite: false })];
  }));
  const sprite = new THREE.Sprite(materials['!']);
  sprite.scale.set(0.36, 0.45, 1); sprite.visible = false;
  return {
    sprite,
    update(symbol, x, y, z) {
      sprite.visible = !!symbol;
      if (symbol) { sprite.material = materials[symbol]; sprite.position.set(x, y, z); }
    },
    dispose() { sprite.removeFromParent(); Object.values(materials).forEach((m) => { m.map.dispose(); m.dispose(); }); },
  };
}

export function questMarkerHeight(villager, time) {
  const avatar = villager.av;
  const headTop = (avatar?.root.position.y || 0) + (avatar?.height || 1.5) * (avatar?.root.scale.y ?? PERSON);
  return headTop + 0.26 + Math.sin(time * 3) * 0.025;
}

export function questMarkerSymbol(states) {
  return states.includes('ready') ? '?' : states.includes('open') ? '!' : null;
}
