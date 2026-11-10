// ============================================================
//  논현 홈데코 '내 방 미리보기' (가구점 놓아 보기처럼): 게임 화면이 내 집을 본뜬 방으로 바뀌고, 고른 벽지 · 바닥 · 문 · 계단 · 창문을 바로 칠해 봄 — 저장하지 않음
//  방 = 진짜 내 집(Interior 'home') 그대로: 같은 크기 · 놓인 가구 · 입구 문 · 2층집 계단 — 고를 때마다 방을 새로 지음 (한 프레임에 한 번만)
//  카메라: 방 안 둘레를 도는 시점 (화면을 끌면 돎) · 고르는 부분 쪽으로 돌아섬 (벽지 · 바닥 · 창문 = 뒷벽 · 문 = 입구 벽 · 계단 = 뒤 오른쪽)
// ============================================================
import * as THREE from 'three';
import { Interior } from './interior.js';
import { patternOf } from './homeDecor.js';

// 부분마다 보는 쪽: yaw 0 = 입구 쪽에서 뒷벽을 봄 · π = 뒤에서 입구 벽(문)을 봄 / camY · lookY: 카메라 · 바라보는 곳 높이 (m)
//  reach: 카메라가 선 곳 (1 = 등 뒤 벽 앞 · 0 = 방 가운데 · 문 · 계단은 가까이 가서 크게)
const VIEW = {
  wallpaper: { yaw: 0, camY: 2.4, lookY: 1.1, reach: 1 },
  floor: { yaw: 0, camY: 3.0, lookY: -0.6, reach: 1 },
  door: { yaw: Math.PI, camY: 1.9, lookY: 1.2, reach: -0.15 },
  stairs: { yaw: -0.6, camY: 2.2, lookY: 1.2, reach: 0.4 },
  window: { yaw: 0, camY: 2.1, lookY: 1.9, reach: 0.6 },
};
const CEIL_H = 3.4; // 벽 높이 (interior.js WALL_H)
const keyOf = (look) => JSON.stringify(look);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // -π..π

export class DecorTryRoom {
  // home: { spaceId, name, items, homeLevel, exteriorStyle } · look: { wallpaper, floor, door, stairs, window } 각각 { color, pattern }
  constructor(avatarLook, home, look, part) {
    this.avatarLook = avatarLook; this.home = home;
    this.inset = { left: 0, bottom: 0 }; this.aspect = 1;
    this.room = null; this.built = null;
    this.show(look, part);
    Object.assign(this, { yaw: this.target.yaw, camY: this.target.camY, lookY: this.target.lookY, reach: this.target.reach });
    this.build();
  }
  // 고른 모습 · 보는 부분 (부분이 바뀌면 그쪽으로 돌아섬 · 끌어서 돌려 둔 방향은 같은 부분이면 그대로)
  show(look, part) {
    this.look = look;
    if (part !== this.part) {
      this.part = part;
      const v = VIEW[part === 'stairs' && (this.room?.floors || 2) < 2 ? 'wallpaper' : part] || VIEW.wallpaper;
      this.target = { ...v };
    }
  }
  // 화면을 끌면 방 안을 빙 돌아봄 (위아래는 바라보는 높이)
  drag(dx, dy) {
    this.target.yaw -= dx * 0.006;
    this.target.lookY = THREE.MathUtils.clamp(this.target.lookY + dy * 0.008, -1, 2.4);
  }
  // inset: 화면 왼쪽 · 아래를 가린 상점 판의 몫 (0..1) → 방을 남은 곳 가운데로
  aim(inset) { this.inset = inset; this.resize(this.aspect); }

  build() {
    const old = this.room, l = this.look;
    this.room = new Interior('home', { look: this.avatarLook, house: this.home.items || [], propertyId: 'decor-room', canEdit: false,
      homeLevel: this.home.homeLevel || 1, exteriorStyle: this.home.exteriorStyle, propertyName: this.home.name,
      wallpaper: l.wallpaper.color || null, floorColor: l.floor.color || null,
      decor: { wallpaper: patternOf('wallpaper', l.wallpaper.pattern), floor: patternOf('floor', l.floor.pattern),
        door: patternOf('door', l.door.pattern), stairs: patternOf('stairs', l.stairs.pattern), window: patternOf('window', l.window?.pattern) } });
    this.room.player.visible = false; // 벽 · 바닥을 가리지 않게 (내 방만)
    // 천장: 방 안에서 보니 벽 위가 비어 보이지 않게 (진짜 집은 위에서 내려다봐서 없음) · 가운데 둥근 등
    const r = this.room, ceil = new THREE.Mesh(new THREE.PlaneGeometry(r.halfX * 2 + 0.8, r.halfZ * 2 + 0.8), new THREE.MeshBasicMaterial({ color: '#f4efe6' }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = CEIL_H; r.scene.add(ceil);
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.45, 32), new THREE.MeshBasicMaterial({ color: '#fffbe8' }));
    lamp.rotation.x = Math.PI / 2; lamp.position.y = CEIL_H - 0.01; r.scene.add(lamp);
    this.built = keyOf(l);
    this.resize(this.aspect);
    if (old) dispose(old);
    // 처음 지을 때는 집 층 수를 몰라 계단 시점을 정하지 못했음 → 1층집이면 뒷벽
    if (this.part === 'stairs' && this.room.floors < 2) this.target = { ...VIEW.wallpaper };
  }

  update(dt) {
    if (keyOf(this.look) !== this.built) this.build();
    const k = 1 - Math.exp(-dt * 6), t = this.target;
    this.yaw += angle(t.yaw - this.yaw) * k;
    for (const key of ['camY', 'lookY', 'reach']) this[key] += (t[key] - this[key]) * k;
    // 방 안 둘레(벽에서 0.6 m 안쪽) ~ 가운데 쯤에 서서 반대편 벽 쪽을 봄
    const r = this.room, s = Math.sin(this.yaw), c = Math.cos(this.yaw), cam = r.camera;
    cam.position.set(s * (r.halfX - 0.6) * this.reach, this.camY, c * (r.halfZ - 0.6) * this.reach);
    cam.lookAt(-s * r.halfX, this.lookY, -c * r.halfZ);
  }
  resize(aspect) {
    this.aspect = aspect;
    if (!this.room) return;
    const cam = this.room.camera, { left, bottom } = this.inset;
    cam.aspect = aspect;
    cam.fov = aspect * (1 - left) < 1 ? 70 : 58; // 남은 곳이 좁으면 더 넓게
    // 판이 가린 만큼 화면 가운데를 옮김 (오른쪽 · 위로)
    if (left || bottom) cam.setViewOffset(aspect * 100, 100, -left * aspect * 50, bottom * 50, aspect * 100, 100);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }
  dispose() { if (this.room) dispose(this.room); this.room = null; }
}

// 고를 때마다 새로 짓는 방: 모양 · 재질 · 그림까지 버림 (다른 곳과 같이 쓰는 재질은 다음에 그릴 때 three 가 다시 올림)
function dispose(room) {
  room.scene.traverse((o) => {
    for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); }
  });
  room.dispose();
}
