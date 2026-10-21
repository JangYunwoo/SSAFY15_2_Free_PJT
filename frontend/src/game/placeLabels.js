// 지도 위 장소 라벨 — 랜드마크 꼭대기에 뜨는 말풍선 (이름 · 근처 주민 수)
//  - 건물 근처에서만 이름을 표시하고, 떠날 때 작아지며 사라짐
//  - 화면에서 서로 겹치면 최신 배치처럼 위로 쌓아 이름을 유지
//  - 다른 주민 이름표(#nameTags)와 같은 층 맨 아래에 DOM으로 그림 (글씨가 또렷하게)
import * as THREE from 'three';
import { U } from './toon.js';

const NEAR = 6;           // 건물 가장자리에서 이 거리 안으로 오면 표시
const LEAVE = 7.5;        // 경계에서 깜빡이지 않게 떠나는 거리는 조금 넓게
export const PLACE_LABEL_EXIT_MS = 220; // CSS placeLabelOut과 같게
const LIFT = 0.7;         // 꼭대기에서 이만큼 위
const PAD = 6;            // 겹침 판정 여유 (px)
const HUD_SEL = '#hud .hud-tl, #hud .mapWrap, #clock, #chatBox, #prompt, #dialog, #toast';

const PIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c-3.9 0-7 3-7 6.9 0 4.6 5.6 10.5 6.3 11.2.4.4 1 .4 1.4 0 .7-.7 6.3-6.6 6.3-11.2 0-3.9-3.1-6.9-7-6.9Zm0 9.6a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4Z"/></svg>';
const PEOPLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.5-.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 19c0-3 2.9-5.5 6.5-5.5s6.5 2.5 6.5 5.5c0 .6-.4 1-1 1h-11c-.6 0-1-.4-1-1Zm14.6 1h3.4c.6 0 1-.4 1-1 0-2.6-2.3-4.7-5.2-4.9 1 1.2 1.6 2.6 1.6 4.2 0 .6-.3 1.2-.8 1.7Z"/></svg>';

const v3 = new THREE.Vector3();

export function isNearPlace(label, me, wasNear = false) {
  const dx = Math.max(0, Math.abs(label.x - me.x) - label.hw);
  const dz = Math.max(0, Math.abs(label.z - me.z) - label.hd);
  return Math.hypot(dx, dz) <= (wasNear ? LEAVE : NEAR);
}

export class PlaceLabels {
  constructor(world, layer) {
    this.root = document.createElement('div');
    this.root.className = 'place-labels';
    layer?.prepend(this.root); // 주민 이름표보다 아래
    this.list = [];
    const seen = new Set();
    for (const p of world.landmarkPins || []) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      const a = p.a || { x: p.x, z: p.z, y: 1.6, hw: 2, hd: 2 };
      const el = document.createElement('div');
      el.className = 'plabel';
      el.innerHTML = `<div class="plabel-pill"><i class="plabel-ico">${PIN_ICON}</i><b></b><span class="plabel-count">${PEOPLE_ICON}<em></em></span></div><i class="plabel-dot"></i>`;
      el.querySelector('b').textContent = p.name;
      const leader = document.createElement('i'); leader.className = 'plabel-leader'; el.appendChild(leader);
      el.style.display = 'none';
      el.setAttribute('aria-hidden', 'true');
      this.root.appendChild(el);
      this.list.push({ ...a, name: p.name, el, leader, count: el.querySelector('em'), n: -1, here: null, w: 0, h: 0, nearby: false, state: 'hidden', hideAt: 0 });
    }
  }

  // show: 섬 화면일 때만 · me: 내 위치 · others: 다른 주민 (근처 사람 수)
  update(camera, { show, me, others }) {
    this.root.classList.toggle('hidden', !show);
    if (!show || !me) {
      for (const L of this.list) { L.nearby = false; this.hide(L, true); }
      return;
    }
    camera.updateMatrixWorld();
    const W = innerWidth, H = innerHeight;
    const now = performance.now();
    const near = [];
    for (const L of this.list) {
      const d = Math.hypot(L.x - me.x, L.z - me.z);
      L.d = d;
      L.nearby = isNearPlace(L, me, L.nearby);
      if (!L.nearby) this.hide(L, false, now);
      if (!L.nearby && L.state === 'hidden') continue;
      // 휘는 지평선 셰이더와 같은 계산 (toon.js: mvPosition.y -= z² · uCurve)
      v3.set(L.x, L.y + LIFT, L.z).applyMatrix4(camera.matrixWorldInverse);
      if (v3.z > -0.5) { this.hide(L, true); continue; }
      v3.y -= v3.z * v3.z * U.uCurve.value;
      v3.applyMatrix4(camera.projectionMatrix);
      L.sx = (v3.x * 0.5 + 0.5) * W; L.sy = (-v3.y * 0.5 + 0.5) * H;
      if (L.sx < -80 || L.sx > W + 80 || L.sy < -40 || L.sy > H + 80) { this.hide(L, true); continue; }
      near.push(L);
    }
    near.sort((a, b) => a.d - b.d);
    const placed = this.hudBoxes();
    for (const L of near) {
      const inside = Math.abs(me.x - L.x) < L.hw + 1 && Math.abs(me.z - L.z) < L.hd + 1;
      this.setHere(L, inside);
      this.setCount(L, others ? others.countNear(L.x, L.z, L.hw + 2, L.hd + 2) : 0);
      if (!L.w) { L.el.style.display = ''; L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }
      const box = { x0: L.sx - L.w / 2 - PAD, x1: L.sx + L.w / 2 + PAD, y0: L.sy - L.h - PAD, y1: L.sy + PAD };
      if (box.x0 < 0 || box.x1 > W || box.y0 < 0 || box.y1 > H) { this.hide(L, true); continue; }
      let lift = 0;
      for (let attempt = 0; attempt < 12; attempt++) {
        const collisions = placed.filter((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1);
        if (!collisions.length) break;
        const shift = box.y1 - Math.min(...collisions.map((b) => b.y0)) + PAD;
        box.y0 -= shift; box.y1 -= shift; lift += shift;
      }
      if (box.y0 < 0 || placed.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) { this.hide(L, true); continue; }
      placed.push(box);
      if (L.nearby) this.show(L);
      L.el.style.transform = `translate(${L.sx}px, ${L.sy - lift}px) translate(-50%, -100%)`;
      L.leader.style.height = `${lift}px`;
      L.leader.style.display = lift ? '' : 'none';
    }
  }

  // 화면 HUD(왼쪽 메뉴 · 작은 지도 · 시계 · 도움말)에 가려지는 자리는 비워 둠 — 0.5초마다 다시 잼
  //  잴 때 레이아웃 계산이 일어나므로 이름표 위치(style)를 쓰기 전에 measureHud() 로 먼저 잼 (쓴 뒤 읽으면 강제 레이아웃)
  measureHud() {
    const now = performance.now();
    if (this.hud && now - this.hudT <= 500) return;
    this.hudT = now;
    this.hud = [...document.querySelectorAll(HUD_SEL)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height)
      .map((r) => ({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }));
  }
  hudBoxes() {
    if (!this.hud) this.measureHud();
    return [...this.hud];
  }

  setHere(L, here) {
    if (L.here === here) return;
    L.here = here;
    L.el.classList.toggle('here', here);
    L.w = 0; // 크기가 바뀌었으니 다시 잼
  }

  setCount(L, n) {
    if (L.n === n) return;
    L.n = n;
    L.count.textContent = String(n);
    L.el.classList.toggle('busy', n > 0);
    L.w = 0;
  }

  show(L) {
    if (L.state === 'visible') return;
    L.state = 'visible'; L.hideAt = 0;
    L.el.style.display = '';
    L.el.setAttribute('aria-hidden', 'false');
    L.el.classList.remove('is-leaving');
    L.el.classList.add('is-entering');
  }

  hide(L, immediate = false, now = performance.now()) {
    if (L.state === 'hidden' && L.el.style.display === 'none') return; // 이미 숨김: 매 프레임 같은 style·속성을 다시 쓰지 않음 (재려고 잠깐 보인 것은 다시 숨김)
    if (immediate || (L.state === 'leaving' && now >= L.hideAt)) {
      L.state = 'hidden'; L.hideAt = 0;
      L.el.style.display = 'none';
      L.el.classList.remove('is-entering', 'is-leaving');
    } else if (L.state === 'visible') {
      L.state = 'leaving'; L.hideAt = now + PLACE_LABEL_EXIT_MS;
      L.el.classList.remove('is-entering');
      L.el.classList.add('is-leaving');
    }
    L.el.setAttribute('aria-hidden', 'true');
  }

  dispose() { this.root.remove(); }
}
