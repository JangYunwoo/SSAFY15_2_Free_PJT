// ============================================================
//  손가락 펜 (순수 로직 · DOM 없음) — 서킷 그리기 창의 "✋ 손으로 그리기"
//  - 검지만 펴면 펜을 내림(그림) · 손을 펴거나 주먹을 쥐면 펜을 올림(커서만 움직임)
//  - 펜 상태는 confirm 번 연속 같은 모양일 때만 바꿈 (한두 프레임 튀어도 선이 끊기지 않게)
//  - 카메라 화면 가운데 상자(PEN_BOX)를 그림판 전체로 늘려 씀 → 팔을 끝까지 뻗지 않아도 됨
//  - lm: MediaPipe 손 랜드마크 21개 ({x,y} 0~1, 카메라 원본 = 좌우 반전 전)
// ============================================================

export const PEN_BOX = Object.freeze({ x0: 0.18, x1: 0.82, y0: 0.15, y1: 0.8 });
const TIPS = [8, 12, 16, 20], PIPS = [6, 10, 14, 18];

const d = (lm, a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
const extended = (lm, i) => d(lm, TIPS[i], 0) > d(lm, PIPS[i], 0) * 1.1;

// 검지만 폄 (엄지는 상관없음)
export function isPointing(lm) {
  return extended(lm, 0) && !extended(lm, 1) && !extended(lm, 2) && !extended(lm, 3);
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
// 검지 끝 → 그림판 좌표 0~1 (거울처럼 좌우 반전: 내 오른쪽 = 화면 오른쪽)
export function tipPoint(lm, box = PEN_BOX) {
  return { x: clamp01((1 - lm[8].x - box.x0) / (box.x1 - box.x0)), y: clamp01((lm[8].y - box.y0) / (box.y1 - box.y0)) };
}

export class HandPen {
  constructor({ smooth = 0.5, confirm = 3, lostMs = 350, box = PEN_BOX } = {}) {
    this.k = smooth; this.confirm = confirm; this.lostMs = lostMs; this.box = box;
    this.reset();
  }
  reset() { this.down = false; this.pos = null; this.cand = false; this.candN = 0; this.seen = -Infinity; }

  // 새 감지 결과 하나 (손이 없으면 lm = null) → { type: 'start'|'move'|'end'|'hover', x, y } 또는 null
  //  now: 감지 시각(ms). 같은 감지를 두 번 넣지 않게 호출하는 쪽이 감지 시각으로 걸러서 넣음
  update(lm, now) {
    if (!lm) {
      if (this.down && now - this.seen > this.lostMs) { this.down = false; this.candN = 0; return { type: 'end', ...this.pos }; }
      return null;
    }
    this.seen = now;
    const p = tipPoint(lm, this.box);
    this.pos = this.pos ? { x: this.pos.x + (p.x - this.pos.x) * this.k, y: this.pos.y + (p.y - this.pos.y) * this.k } : p;
    const want = isPointing(lm);
    if (want === this.cand) this.candN++; else { this.cand = want; this.candN = 1; }
    if (this.candN >= this.confirm && want !== this.down) {
      this.down = want;
      return { type: want ? 'start' : 'end', ...this.pos };
    }
    return { type: this.down ? 'move' : 'hover', ...this.pos };
  }
}
