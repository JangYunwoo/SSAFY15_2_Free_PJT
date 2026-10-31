// ============================================================
//  남산서울타워 전망대: 엘리베이터로 올라가 전망대 창 띠 바로 바깥에서 한 바퀴 돌며 서울 명소를 하나씩 비춰 줌
//  (engine.js 가 world 모드에서 tour 가 있으면 updateWorld 대신 이걸 돌림 · 밤에 보면 야경)
//  2026-10-30: 북악 팔각정 망원경에서 옮김 — 팔각정은 한강 · 강남이 밤 안개 · 휘는 지평선 너머라 야경이 비어 보였음
//   전망 중에는 engine 이 VIEW 만큼 안개를 밀고 · 지평선 휨을 줄이고 · 나무/가로등 숨김 반경을 넓힘 (끝나면 원래대로)
// ============================================================
import * as THREE from 'three';
import { LANDMARKS } from './seoulMap.js';

const L = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));
export const DECK_LEVEL = 6.8;           // 전망대 창 띠 높이 (배율 전 · landmarks.js namsan 이 이 높이로 기둥을 줄임)
export const DECK_Y = DECK_LEVEL * 0.98 + 0.3; // 전망대 창 띠 높이 (남산 언덕 위 · landmarks.js namsan 타워 배율 T 0.98)
export const DECK_R = 1.7;               // 타워 가운데에서 카메라까지 (창 띠 반지름 약 1.06 바깥)
export const VIEW = { fog: 1.9, curve: 0.15, range: 1.8 }; // 전망 중 안개 거리 배율 · 지평선 휨 배율 · 숨김 반경 배율
// 북쪽부터 시계 방향: 광화문 · 경복궁 → 롯데월드타워 → 강남역 빌딩숲 → 세빛섬 → 노들섬 · 한강 → 63빌딩
export const STOPS = [
  { at: 'gyeongbok', name: '광화문 · 경복궁', desc: '북쪽으로 광화문광장과 경복궁이 보여요. 밤엔 궁이 금빛으로 빛나요', h: 0.5 },
  { at: 'lotte', name: '롯데월드타워', desc: '123층, 서울에서 가장 높은 빌딩이에요. 옆엔 석촌호수가 있어요', h: 12 },
  { at: 'gangnamstn', name: '강남', desc: '한강 건너 강남역 빌딩숲이에요. 창마다 불이 켜지면 별밭 같아요', h: 3 },
  { at: 'sebitseom', name: '한강 · 세빛섬', desc: '바로 아래 한강 위에 뜬 세빛섬이에요. 밤엔 무지갯빛으로 물들어요', h: 0.5 },
  { at: 'nodeul', name: '노들섬', desc: '한강 한가운데 노들섬이에요. 여러 다리가 강북과 강남을 이어요', h: 0 },
  { at: 'b63', name: '63빌딩', desc: '여의도 한강가에서 금빛으로 반짝이는 빌딩이에요', h: 6 },
];
const MOVE = 3.0, HOLD = 2.6; // 다음 명소로 도는 시간 / 머무는 시간 (초)

const ease = (k) => k * k * (3 - 2 * k);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Tour {
  // home: 타워 가운데 { x, z, y(언덕 높이) } · back: 끝나고 돌아갈 원래 카메라 { pos, look }
  constructor(camera, home, back) {
    this.camera = camera;
    const deckY = (home.y || 0) + DECK_Y;
    // 장면: 각도(타워 가운데 기준 카메라 방향)와 보는 점 · 처음과 끝은 원래 카메라에서 위아래로 날아감
    this.frames = [{ pos: camera.position.clone(), look: back.look.clone() }];
    const deck = (ang, look, cap) => ({ ang, pos: new THREE.Vector3(home.x + Math.sin(ang) * DECK_R, deckY, home.z + Math.cos(ang) * DECK_R), look, cap });
    const first = STOPS.map((s) => L[s.at]).find(Boolean);
    const a0 = first ? Math.atan2(first.x - home.x, first.z - home.z) : Math.PI;
    this.frames.push(deck(a0, new THREE.Vector3(home.x + Math.sin(a0) * 40, 0, home.z + Math.cos(a0) * 40), { name: '남산서울타워 전망대', desc: '서울 한가운데, 남산 꼭대기에서 서울을 한 바퀴 둘러봐요' }));
    let prev = a0;
    for (const s of STOPS) {
      const t = L[s.at]; if (!t) continue;
      const ang = prev + wrap(Math.atan2(t.x - home.x, t.z - home.z) - prev); // 가까운 쪽으로 돌기
      this.frames.push(deck(ang, new THREE.Vector3(t.x, s.h, t.z), s));
      prev = ang;
    }
    this.frames.push({ pos: back.pos.clone(), look: back.look.clone() });
    this.home = home;
    this.i = 0; this.t = 0; this.focus = back.look.clone();
    this.el = document.createElement('div');
    this.el.className = 'panel small tour-cap hidden';
    document.body.appendChild(this.el);
    this.skipEl = document.createElement('div');
    this.skipEl.className = 'tour-skip';
    this.skipEl.textContent = 'E · Esc 그만 보기';
    document.body.appendChild(this.skipEl);
  }

  skip() { this.i = this.frames.length - 2; this.t = MOVE * 0.6; }

  // 끝나면 true
  update(dt) {
    this.t += dt;
    const last = this.i >= this.frames.length - 2;
    if (this.t > MOVE + (last ? 0 : HOLD)) { this.i++; this.t = 0; if (this.i >= this.frames.length - 1) return true; }
    const a = this.frames[this.i], b = this.frames[this.i + 1];
    const k = ease(Math.min(1, this.t / MOVE));
    if (a.ang !== undefined && b.ang !== undefined) {
      // 전망대 위: 타워 둘레를 따라 돌기 (곧게 가면 전망대 몸통을 뚫고 지나감)
      const ang = a.ang + (b.ang - a.ang) * k;
      this.camera.position.set(this.home.x + Math.sin(ang) * DECK_R, a.pos.y, this.home.z + Math.cos(ang) * DECK_R);
    } else this.camera.position.copy(a.pos).lerp(b.pos, k); // 엘리베이터: 땅 ↔ 전망대
    this.focus.copy(a.look).lerp(b.look, k);
    this.camera.lookAt(this.focus);
    // 자막: 그 명소 쪽으로 거의 돌았을 때 띄움
    const cap = k > 0.55 ? b.cap : null;
    if (cap) { this.el.innerHTML = `<b>${cap.name}</b><span>${cap.desc}</span>`; this.el.classList.remove('hidden'); }
    else this.el.classList.add('hidden');
    return false;
  }

  dispose() { this.el.remove(); this.skipEl.remove(); }
}
