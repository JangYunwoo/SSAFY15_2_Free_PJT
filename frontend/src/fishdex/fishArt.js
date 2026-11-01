// 물고기 그림 · 포획 카드 (1101 #9) — 우리 게임 UI 결(크림 배경 · 둥근 카드 · 주황 포인트)에 맞춘 2D 물고기.
//  체형은 fishSilhouette.js 그대로, 그 위에 배 쪽 밝은 색 · 등 쪽 진한 색 · 테두리 · 눈 하이라이트를 얹는다.
//  React 없이 SVG 문자열을 만든다 (필드 낚시 HUD 는 DOM 문자열, 도감 · 가방은 같은 값을 React 로 그림).
import { fishSilhouette } from './fishSilhouette.js';
import { GRADE_COLOR, GRADE_LABEL, SIZE_LABEL } from './fishDexView.js';

const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#7a8b99');
const mix = (a, b, k) => {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [p(hex(a)), p(hex(b))];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
};

/** 물고기 한 마리의 색 · 모양 (도감 · 가방 · 포획 카드 공통) */
export function fishArt(fish) {
  const base = hex(fish?.color);
  return {
    shape: fishSilhouette(fish?.shape),
    base,
    back: mix(base, '#1f2a36', 0.28),   // 등 쪽
    belly: mix(base, '#fffaea', 0.55),  // 배 쪽 (크림)
    line: mix(base, '#3a2a1a', 0.45),   // 테두리
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** SVG 문자열 (viewBox 0 0 120 60 · 머리 = 오른쪽). id 는 그라데이션 이름이 겹치지 않게 */
export function fishSvg(fish, id = 'fish') {
  const a = fishArt(fish), s = a.shape, g = `${esc(id)}-body`;
  return `<svg class="fish-art" viewBox="0 0 120 60" role="img" aria-label="${esc(fish?.name || '물고기')} 그림">`
    + `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a.back}"/>`
    + `<stop offset=".55" stop-color="${a.base}"/><stop offset="1" stop-color="${a.belly}"/></linearGradient></defs>`
    + `<path d="${s.tail}" fill="${a.back}" stroke="${a.line}" stroke-width="1.2" stroke-linejoin="round"/>`
    + (s.fin ? `<path d="${s.fin}" fill="${a.back}" stroke="${a.line}" stroke-width="1.2" stroke-linejoin="round"/>` : '')
    + `<path d="${s.body}" fill="url(#${g})" stroke="${a.line}" stroke-width="1.4" stroke-linejoin="round"/>`
    + `<circle cx="${s.eye[0]}" cy="${s.eye[1]}" r="${s.eye[2] * 1.2}" fill="#fff"/>`
    + `<circle cx="${s.eye[0] + 0.4}" cy="${s.eye[1]}" r="${s.eye[2] * 0.62}" fill="#241b12"/>`
    + `<circle cx="${s.eye[0] + 0.9}" cy="${s.eye[1] - s.eye[2] * 0.35}" r="${s.eye[2] * 0.22}" fill="#fff"/>`
    + (s.whiskers ? `<path d="${s.whiskers}" stroke="${a.line}" stroke-width="1" fill="none"/>` : '')
    + '</svg>';
}

/** 필드 낚시 포획 카드 (HUD 위 · 몇 초 뒤 사라짐): 그림 · 등급 · 이름 · 길이 · 판매가 · 몇 번째 */
export function catchCardHtml(caught, total = 0) {
  if (!caught) return '';
  const grade = caught.grade && GRADE_COLOR[caught.grade] ? caught.grade : null;
  const size = SIZE_LABEL[caught.sizeClass] || '';
  const price = Number.isFinite(caught.salePrice) ? `${caught.salePrice.toLocaleString()}냥` : '';
  return `<div class="fish-catch-card${grade === 'S' || grade === 'S+' ? ' rare' : ''}">`
    + (grade ? `<span class="fish-catch-grade" style="background:${GRADE_COLOR[grade]}">${esc(grade)} · ${esc(GRADE_LABEL[grade])}</span>` : '')
    + `<div class="fish-catch-pic">${fishSvg(caught, `catch-${total}`)}</div>`
    + `<strong>${esc(caught.name)}</strong>`
    + `<small>${esc(caught.lengthCm)}cm${size ? ` · ${esc(size)}` : ''}${price ? ` · ${esc(price)}` : ''}</small>`
    + (total > 0 ? `<em>이번 낚시 ${total + 1}마리째</em>` : '')
    + '</div>';
}
