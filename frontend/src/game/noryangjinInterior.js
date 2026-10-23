import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Interior } from './interior.js';
import { MarketNavigation, MARKET_NAVIGATION as nav } from './marketNavigation.js';
import { signTexture } from './textures.js';
import { MARKET_CAMERAS, marketCameraPose } from './marketCamera.js';

let modelPromise;
function loadMarket() {
  if (!modelPromise) {
    modelPromise = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/noryangjin_market_interior.glb`).then(({ scene }) => {
      scene.traverse((o) => {
        if (!o.isMesh) return;
        // 여러 입장에서 공유하는 GLB 형상은 퇴장할 때 폐기하지 않는다.
        o.geometry.userData.shared = true;
        o.castShadow = ![o.material].flat().some((m) => m.transparent);
        o.receiveShadow = true;
      });
      return scene;
    }).catch((error) => { modelPromise = null; throw error; });
  }
  return modelPromise;
}

export class NoryangjinInterior extends Interior {
  constructor(options) { super('noryangjin', options); }

  buildRoom() {
    this.scene.background = new THREE.Color('#dce9ed');
    this.camera.far = 300;
    this.navigation = new MarketNavigation();
    this.spawn = nav.spawn;
    this.cameraMode = 'wide'; // C 전체 보기 모양 ('wide' | 'adaptive') — 따라가기는 view.overview = false
    this.loadState = 'loading';
    this.disposed = false;

    // 실내 모델을 기다리는 동안에도 출구와 로딩 안내를 볼 수 있게 한다.
    this.waitingFloor = new THREE.Mesh(new THREE.PlaneGeometry(32, 30), new THREE.MeshStandardMaterial({ color: '#c9ad7c' }));
    this.waitingFloor.rotation.x = -Math.PI / 2;
    this.waitingFloor.position.y = -0.02;
    this.scene.add(this.waitingFloor);
    this.statusSign = this.addSign('수산시장 불러오는 중…', 0, 2.6, 11.5, 5.5);
    this.ready = loadMarket().then((model) => {
      if (this.disposed) return false;
      this.scene.add(model.clone(true));
      this.view?.resetWalls(); // 모델의 벽까지 다시 모음
      this.waitingFloor.visible = false;
      this.statusSign.visible = false;
      this.loadState = 'ready';
      return true;
    }).catch((error) => {
      if (this.disposed) return false;
      this.loadState = 'error';
      const texture = this.statusSign.material.map;
      this.statusSign.material.map = signTexture('시장을 불러오지 못했어요\n밖으로 나갔다 다시 들어와 주세요', { w: 512, h: 128, size: 24, bg: '#e9f3f6', fg: '#20475e' });
      texture.dispose();
      this.statusSign.material.needsUpdate = true;
      console.warn('노량진 수산시장 내부 로딩 실패', error);
      return false;
    });

    this.spots.push(...nav.interaction_points.map(({ id, name, position: [x, y, z], radius }) => ({
      kind: 'dialog', x, y, z, r: Math.max(radius, 1), label: `${name} 안내 듣기`, name, tag: '#427db2',
      lines: [`${name}에 오신 걸 환영해요!\n수조 속 활어와 진열대의 해산물을 구경해 보세요.`,
        id % 2 ? '오른쪽 계단으로 올라가면 2층에서\n시장 전체를 내려다볼 수 있어요.' : '낚시를 해 보고 싶다면 입구의 낚시 안내소에 들러 보세요.\n한강 낚시 부두까지 가는 길을 알려 드려요.'],
    })));
    this.addSign('한강 낚시 안내  ·  E', -3.2, 1.6, 12.1, 3.5);
    this.spots.push({ kind: 'fishing-guide', name: '한강 낚시 안내소', x: -3.2, y: 0, z: 12.5, r: 1.4, label: '한강 낚시 안내 받기',
      lines: ['시장 밖 북쪽 한강 부두에서 낚시를 즐길 수 있어요.\n노란 별 앞에서 E를 누르면 시작해요!', '시장 밖으로 나가 낚시 부두까지 길 안내를 받을까요?'] });
    this.spots.push({ kind: 'dialog', name: '2층 전망 통로', x: 4, y: nav.balcony.height, z: -12.5, r: 1.5,
      label: '2층 시장 안내 읽기', lines: ['여기는 2층 전망 통로예요.\n아래로 펼쳐진 활어 판매장을 구경해 보세요.', '1층으로 내려갈 때도 오른쪽 계단을 이용해 주세요.\n출구는 1층 입구에 있어요.'] });
  }

  addSign(text, x, y, z, width) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), new THREE.MeshBasicMaterial({
      map: signTexture(text, { w: 512, h: 128, size: 26, bg: '#e9f3f6', fg: '#20475e' }), side: THREE.DoubleSide,
    }));
    mesh.position.set(x, y, z); this.scene.add(mesh);
    return mesh;
  }

  buildEntrance() {
    const [x, , z] = nav.exit.center;
    this.spots.push({ kind: 'exit', x, y: 0, z, r: 1.5, label: '수산시장 밖으로 나가기' });
  }

  canWalk(x, z) { return this.loadState === 'ready' && this.navigation.canWalk(x, z, this.player.position.y); }

  // 카메라: '가까이' = 따라가기 (다른 건물 안과 같음) · '전체'·'층별' = C 전체 보기 (cameraPose)
  get followCamera() { return true; }
  cameraRoom() {
    const { floor: { max_xz: [hx, hz] }, colliders } = nav, slab = colliders.find((c) => c.name === 'mezzanine-slab');
    const { center: [cx, cy, cz], size: [w, h, d] } = slab;
    // 지붕이 없고 앞이 열린 단면 모델이라 위·앞은 넉넉히 · 2층 바닥판은 카메라가 뚫지 못하게 (1층 발코니 아래에서 바닥판 아래로 당겨짐)
    return { halfX: hx, halfZ: hz, wallH: 7.4, front: 10,
      blocks: [{ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, z0: cz - d / 2, z1: cz + d / 2 }] };
  }
  // 뒷벽 밖으로 카메라가 나가면 구조물(뒷벽·기둥·낮은 옆벽이 재질별로 합쳐진 메시)을 반투명
  cameraWalls() { return [{ id: 'back', axis: 'z', at: -nav.floor.max_xz[1] - 0.25, out: -1, pick: (m) => /^GEO-STRUCTURE-/.test(m.name) }]; }
  setCameraMode(mode) {
    if (!MARKET_CAMERAS.some((entry) => entry.id === mode)) return false;
    if (mode !== 'close') this.cameraMode = mode;
    this.view.overview = mode !== 'close';
    return true;
  }
  // 지금 시점 버튼 (HUD): 따라가기면 'close', 전체 보기면 마지막으로 고른 '전체'·'층별'
  marketMode() { return this.view.overview ? this.cameraMode : 'close'; }
  cameraPose(p) { return marketCameraPose(this.cameraMode, p, this.camera.aspect); }
  movePlayer(dx, dz) {
    if (this.loadState === 'ready') this.navigation.move(this.player.position, dx, dz);
  }

  dispose() {
    this.disposed = true;
    // 캐시된 GLB 재질은 유지하고 이 입장에 생성한 바닥·안내판 자원만 정리한다.
    for (const mesh of [this.waitingFloor, this.statusSign, ...this.scene.children.filter((o) => o.isMesh && o !== this.waitingFloor && o !== this.statusSign)]) {
      mesh.geometry?.dispose();
      mesh.material?.map?.dispose();
      mesh.material?.dispose();
    }
    this.avatar?.dispose();
    this.view?.dispose();
    this.scene.clear();
  }
}
