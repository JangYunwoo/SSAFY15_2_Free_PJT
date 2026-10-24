import { loadOutline } from '../world/tracks';

const SVG = 'http://www.w3.org/2000/svg';
/** 배경 선에 쓰는 점 수 (부드럽게 보일 만큼만). */
const MAX_POINTS = 360;

/**
 * 레이싱 센터 홈 배경: 고른 맵의 서킷 윤곽선 + 그 위를 도는 점 하나 (2D SVG, 렌더러 없음).
 * 같은 맵이면 다시 그리지 않아 화면을 다시 그려도 점이 끊기지 않는다.
 */
export class CircuitBackdrop {
  readonly el: HTMLDivElement;
  private trackId = '';
  private token = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'rc-bg';
    this.el.setAttribute('aria-hidden', 'true');
  }

  show(trackId: string | null, label: string): void {
    this.el.hidden = !trackId;
    if (!trackId || trackId === this.trackId) return;
    this.trackId = trackId;
    const token = ++this.token;
    loadOutline(trackId)
      .then((points) => { if (token === this.token) this.draw(points, label); })
      .catch(() => { if (token === this.token) this.el.replaceChildren(); });
  }

  private draw(points: [number, number][], label: string): void {
    const step = Math.max(1, Math.ceil(points.length / MAX_POINTS));
    const pts = points.filter((_, i) => i % step === 0);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    const span = Math.max(maxX - minX, maxZ - minZ, 1);
    const k = 900 / span;
    const ox = 500 - ((minX + maxX) / 2) * k;
    const oy = 500 - ((minZ + maxZ) / 2) * k;
    const d = `M${pts.map(([x, z]) => `${(x * k + ox).toFixed(1)},${(z * k + oy).toFixed(1)}`).join('L')}Z`;
    // 한 바퀴 시간: 길이에 비례 (짧은 카트 코스도 너무 빠르지 않게)
    let len = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const dur = Math.min(26, Math.max(12, len / 250));
    const [sx, sz] = pts[0];
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 1000 1000');
    svg.innerHTML = `<path class="rc-bg-glow" d="${d}"/><path class="rc-bg-road" d="${d}"/><path id="rc-bg-line" class="rc-bg-line" d="${d}"/>
      <circle class="rc-bg-start" cx="${(sx * k + ox).toFixed(1)}" cy="${(sz * k + oy).toFixed(1)}" r="9"/>
      <circle class="rc-bg-car" r="11"><animateMotion dur="${dur.toFixed(1)}s" repeatCount="indefinite" rotate="auto"><mpath href="#rc-bg-line"/></animateMotion></circle>`;
    const name = document.createElement('div');
    name.className = 'rc-bg-name';
    name.textContent = label;
    this.el.replaceChildren(svg, name);
  }
}
