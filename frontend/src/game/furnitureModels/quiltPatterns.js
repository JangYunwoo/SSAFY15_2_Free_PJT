// 통나무 침대 이불 무늬 (256 × 256 한 장 · 이어 붙이면 이음매 없음): 3D 모형 (bedroom.js) 과 가구 그림 (scripts/furniture-png/bedroom.js) 이 같이 씀
//  stripe 굵은 줄 · pinstripe 가는 줄 · dot 물방울 · gingham 깅엄 체크 · solid 단색 (누빔 선만)
//  색: base 바탕 · shade 그늘 (단색 누빔 선) · a 무늬 1 · b 무늬 2
export const QUILT_PATTERNS = ['stripe', 'pinstripe', 'dot', 'gingham', 'solid'];

export function drawQuiltPattern(x, pattern, base, shade, a, b) {
  const w = 256;
  x.fillStyle = base; x.fillRect(0, 0, w, w);
  if (pattern === 'stripe') {
    // 넓은 띠 a · 띠 양옆 가는 줄 b (64 마다)
    for (let i = 0; i < 4; i++) {
      const x0 = i * 64 + 14;
      x.fillStyle = a; x.fillRect(x0, 0, 22, w);
      x.fillStyle = b; x.fillRect(x0 - 7, 0, 3, w); x.fillRect(x0 + 26, 0, 3, w);
    }
  } else if (pattern === 'pinstripe') {
    // 가는 줄 a (16 마다) · 네 줄마다 조금 굵은 b
    for (let i = 0; i < 16; i++) { x.fillStyle = i % 4 === 0 ? b : a; x.fillRect(i * 16 + 6, 0, i % 4 === 0 ? 4 : 2, w); }
  } else if (pattern === 'dot') {
    // 엇갈린 큰 점 a · 사이 작은 점 b (가장자리에 걸치는 점은 반대편에도 찍음)
    const dotAt = (px, py, r, c) => {
      x.fillStyle = c;
      for (const sx of [-w, 0, w]) for (const sy of [-w, 0, w]) { x.beginPath(); x.arc(px + sx, py + sy, r, 0, Math.PI * 2); x.fill(); }
    };
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
      const px = k * 64 + (r % 2 ? 32 : 0) + 16, py = r * 64 + 16;
      dotAt(px, py, 11, a); dotAt(px + 32, py + 32, 5, b);
    }
  } else if (pattern === 'gingham') {
    // 가로 · 세로 띠 반투명 a → 겹친 칸은 b 로 진하게
    x.globalAlpha = 0.55; x.fillStyle = a;
    for (let i = 0; i < 4; i++) { x.fillRect(i * 64, 0, 32, w); x.fillRect(0, i * 64, w, 32); }
    x.globalAlpha = 0.85; x.fillStyle = b;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) x.fillRect(i * 64, j * 64, 32, 32);
  } else if (pattern === 'solid') {
    // 누빔: 엇갈린 마름모 바늘땀 (그늘색 · 옅게)
    x.strokeStyle = shade; x.globalAlpha = 0.45; x.lineWidth = 2; x.setLineDash([6, 5]);
    for (let i = -4; i < 8; i++) {
      x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64 + w, w); x.stroke();
      x.beginPath(); x.moveTo(i * 64 + w, 0); x.lineTo(i * 64, w); x.stroke();
    }
    x.setLineDash([]);
  }
  x.globalAlpha = 1;
}
