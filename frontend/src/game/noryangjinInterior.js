import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Interior } from './interior.js';
import { MarketNavigation, MARKET_NAVIGATION as nav, MARKET_BUYER_COUNTER, MARKET_AUCTION_CRATES } from './marketNavigation.js';
import { signTexture } from './textures.js';
import { MARKET_CAMERAS, marketCameraPose } from './marketCamera.js';
import { Avatar, npcLook } from './character.js';
import { makeSeaFishModel } from './seaFishModel.js';
import { marketDisplaySpeciesForTub } from './seaFishCatalog.js';
import { MARKET_WALKER_ROUTES, MARKET_STATIONARY_NPCS, advanceMarketWalker } from './marketNpcRoutes.js';

let modelPromise;
const MARKET_OUTER_WALL_HEIGHT = 5.4;
// 확장 구역도 로비 GLB의 MAT-ochre / MAT-grout 선형 색상 값을 그대로 쓴다.
const MARKET_FLOOR_COLOR = new THREE.Color().setRGB(0.6, 0.32, 0.1, THREE.LinearSRGBColorSpace);
const MARKET_GROUT_COLOR = new THREE.Color().setRGB(0.42, 0.25, 0.11, THREE.LinearSRGBColorSpace);
function fixtureBox(group, name, color, x, y, z, w, h, d, metalness = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({
    color, roughness: metalness ? 0.4 : 0.76, metalness,
  }));
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = h >= 0.1;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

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
    this.marketExtension = this.makeMarketExtension();
    this.marketExtension.visible = false;
    this.scene.add(this.marketExtension);
    this.perimeterWalls = this.makePerimeterWalls();
    this.perimeterWalls.visible = false;
    this.scene.add(this.perimeterWalls);
    this.auctionFloor = this.makeAuctionFloor();
    this.auctionFloor.visible = false;
    this.scene.add(this.auctionFloor);
    this.filletStations = this.makeFilletStations();
    this.filletStations.visible = false;
    this.scene.add(this.filletStations);

    // 실내 모델을 기다리는 동안에도 출구와 로딩 안내를 볼 수 있게 한다.
    this.waitingFloor = new THREE.Mesh(new THREE.PlaneGeometry(32, 30), new THREE.MeshStandardMaterial({ color: '#c9ad7c' }));
    this.waitingFloor.rotation.x = -Math.PI / 2;
    this.waitingFloor.position.y = -0.02;
    this.scene.add(this.waitingFloor);
    this.statusSign = this.addSign('수산시장 불러오는 중…', 0, 2.6, 11.5, 5.5);
    this.ready = loadMarket().then((model) => {
      if (this.disposed) return false;
      this.scene.add(model.clone(true));
      this.marketExtension.visible = true;
      this.perimeterWalls.visible = true;
      this.auctionFloor.visible = true;
      this.filletStations.visible = true;
      this.buyer.root.visible = true;
      this.buyerCounter.visible = true;
      this.buyerSign.visible = true;
      this.marketWalkers.forEach(({ avatar }) => { avatar.root.visible = true; });
      this.marketObservers.forEach(({ avatar }) => { avatar.root.visible = true; });
      this.filletWorkers.forEach((avatar) => { avatar.root.visible = true; });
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

    // 중앙의 경매·검수 공간을 지나 왼쪽 아래 돌출 매입 구역으로 들어간다.
    this.buyer = new Avatar(npcLook({ type: 'bear', fur: '#9b7656', shirt: '#3f8cb5', pants: '#284a67', accent: '#e5c9a7' }), { height: 1.7 });
    this.buyer.root.position.set(-22.95, 0, 9);
    this.buyer.root.rotation.y = Math.PI / 2;
    this.buyer.root.visible = false;
    this.scene.add(this.buyer.root);
    this.buyerCounter = this.makeBuyerCounter();
    this.buyerCounter.visible = false;
    this.scene.add(this.buyerCounter);
    this.buyerSign = this.addSign('생선 매입', -20.38, 0.64, 9, 1.5);
    this.buyerSign.rotation.y = Math.PI / 2;
    this.buyerSign.visible = false;
    const walkerLooks = [
      { type: 'human', shirt: '#789aab', pants: '#3d4d5c', hair: '#473027' },
      { type: 'cat', fur: '#cfb8a0', shirt: '#e0a672', pants: '#34485b' },
      { type: 'human', shirt: '#b5b49d', pants: '#425878', hair: '#2e292a', hairStyle: 'bob' },
      { type: 'bear', fur: '#ac8061', shirt: '#79a6a1', pants: '#405369' },
    ];
    this.marketWalkers = MARKET_WALKER_ROUTES.map((route, index) => {
      const avatar = new Avatar(npcLook(walkerLooks[index]), { height: 1.7 });
      avatar.root.position.set(route.points[0][0], 0, route.points[0][1]);
      avatar.root.visible = false;
      this.scene.add(avatar.root);
      return { avatar, route, target: 1, direction: 1, wait: index * 0.5 };
    });
    const observerLooks = [
      { type: 'human', shirt: '#e2b69e', pants: '#40526b', hair: '#4e332b', hairStyle: 'bob' },
      { type: 'dog', fur: '#c99d72', shirt: '#92b8c4', pants: '#495365' },
    ];
    this.marketObservers = MARKET_STATIONARY_NPCS.map((spot, index) => {
      const avatar = new Avatar(npcLook(observerLooks[index]), { height: 1.7 });
      avatar.root.position.set(spot.x, 0, spot.z);
      avatar.root.rotation.y = spot.yaw;
      avatar.root.visible = false;
      this.scene.add(avatar.root);
      return { avatar, spot };
    });
    this.filletWorkers = [-8, 3].map((x, index) => {
      const avatar = new Avatar(npcLook({ type: 'human', shirt: index ? '#f0efe5' : '#dbeef0',
        pants: '#304e62', hair: index ? '#44302b' : '#252d31', hairStyle: index ? 'bob' : 'short' }), { height: 1.7 });
      avatar.root.position.set(x, 0, -12.15);
      avatar.root.rotation.y = 0;
      avatar.root.visible = false;
      this.scene.add(avatar.root);
      return avatar;
    });
    this.spots.push({ kind: 'fish-buyer', x: -18.95, y: 0, z: 9, r: 1.5,
      label: '수산시장 매입상에게 생선 팔기', name: '수산시장 매입상' });
  }

  makeMarketExtension() {
    const group = new THREE.Group();
    group.name = '왼쪽 매입 구역';
    const wing = nav.floor.regions[1];
    const [minX, minZ] = wing.min_xz, [maxX, maxZ] = wing.max_xz;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const width = maxX - minX, depth = maxZ - minZ;
    fixtureBox(group, '돌출 구역 기초', '#524d42', cx, -0.2, cz, width + 0.25, 0.35, depth + 0.22);
    fixtureBox(group, '돌출 구역 바닥', MARKET_FLOOR_COLOR, cx, -0.025, cz, width, 0.07, depth).material.roughness = 0.28;
    for (let x = Math.ceil(minX / 2) * 2; x < maxX; x += 2) {
      fixtureBox(group, '바닥 줄눈', MARKET_GROUT_COLOR, x, 0.012, cz, 0.013, 0.006, depth).material.roughness = 0.6;
    }
    for (let z = Math.ceil(minZ / 2) * 2; z < maxZ; z += 2) {
      fixtureBox(group, '바닥 줄눈', MARKET_GROUT_COLOR, cx, 0.012, z, width, 0.006, 0.013).material.roughness = 0.6;
    }
    for (const wall of nav.colliders.filter(({ name }) =>
      name === 'left-main-wall' || /^wing-(back|left|front)-wall$/.test(name) || name.startsWith('buyer-partition-'))) {
      const [x, , z] = wall.center, [w, , d] = wall.size;
      const partition = wall.name.startsWith('buyer-partition-');
      const wallId = partition ? 'buyer-divider' : wall.name === 'left-main-wall' ? 'left'
        : wall.name === 'wing-left-wall' ? 'wing-left'
          : wall.name === 'wing-back-wall' ? 'wing-back' : 'front';
      const body = fixtureBox(group, wall.name, '#d4d4c3',
        x, MARKET_OUTER_WALL_HEIGHT / 2, z, w, MARKET_OUTER_WALL_HEIGHT, d);
      body.userData.marketWallId = wallId;
      const base = fixtureBox(group, `${wall.name}-base`, '#2e4458', x, 0.17, z,
        w + 0.015, 0.34, d + 0.015);
      base.userData.marketWallId = wallId;
      const cap = fixtureBox(group, `${wall.name}-cap`, '#8facae', x, MARKET_OUTER_WALL_HEIGHT - 0.06, z,
        w + 0.035, 0.12, d + 0.035, 0.18);
      cap.userData.marketWallId = wallId;
    }
    // 판매 진열장이 아니라 매입을 기다리는 빈 어상자만 벽 쪽에 둔다.
    for (const [x, z] of [[-23, 4.25], [-21.7, 4.25]]) {
      fixtureBox(group, '빈 어상자', '#e7ebdf', x, 0.24, z, 0.93, 0.45, 0.72);
      fixtureBox(group, '어상자 안쪽', '#849ca0', x, 0.465, z, 0.78, 0.015, 0.57);
    }
    // 벽을 따라 매입 장비를 두고, 입구에서 검수대까지 이어지는 중앙 통로는 비운다.
    this.makeBuyerRoomFixtures(group);
    return group;
  }

  makeBuyerRoomFixtures(group) {
    // 뒤쪽 어상자 위에는 금속 보관 선반과 접힌 포장재를 둔다.
    for (const x of [-24.45, -21.15]) {
      fixtureBox(group, '어상자 선반 기둥', '#496477', x, 1.35, 3.35, 0.09, 2.35, 0.09, 0.55);
    }
    for (const y of [1.05, 2.45]) {
      fixtureBox(group, '어상자 선반', '#8ea7ab', -22.8, y, 3.35, 3.4, 0.12, 0.7, 0.65);
    }
    for (const [x, y] of [[-23.8, 1.24], [-22.8, 1.24], [-21.8, 1.24], [-23.3, 2.62], [-22.2, 2.62]]) {
      fixtureBox(group, '포장용 어상자', '#e4e8de', x, y, 3.36, 0.82, 0.3, 0.55);
      fixtureBox(group, '어상자 손잡이', '#8da8a9', x, y + 0.16, 3.36, 0.7, 0.035, 0.44);
    }

    // 매입된 생선을 잠시 담아 두는 얼음통. 판매 진열대처럼 늘어놓지는 않는다.
    const binX = -23.55, binZ = 12.6;
    fixtureBox(group, '매입 얼음통', '#315f79', binX, 0.43, binZ, 1.8, 0.86, 1.18);
    fixtureBox(group, '얼음통 내부', '#b8d5d4', binX, 0.86, binZ, 1.57, 0.025, 0.94, 0.2);
    for (const side of [-1, 1]) {
      fixtureBox(group, '얼음통 테두리', '#a9b9b6', binX, 0.91, binZ + side * 0.54, 1.8, 0.1, 0.1, 0.5);
      fixtureBox(group, '얼음통 테두리', '#a9b9b6', binX + side * 0.84, 0.91, binZ, 0.12, 0.1, 1.18, 0.5);
    }
    for (const [dx, dz, size] of [[-0.48, -0.22, 0.23], [0.03, 0.2, 0.2], [0.5, -0.08, 0.18]]) {
      fixtureBox(group, '얼음 조각', '#e7f3ec', binX + dx, 0.91, binZ + dz, size, 0.08, size, 0.12);
    }

    // 경매장에서 넘어온 어상자를 잠시 올려두는 낮은 운반 카트.
    const cartX = -23.65, cartZ = 6.3;
    for (const x of [cartX - 0.59, cartX + 0.59]) for (const z of [cartZ - 0.34, cartZ + 0.34]) {
      fixtureBox(group, '운반 카트 바퀴', '#273947', x, 0.13, z, 0.17, 0.24, 0.17);
      fixtureBox(group, '운반 카트 다리', '#687f88', x, 0.48, z, 0.065, 0.57, 0.065, 0.65);
    }
    fixtureBox(group, '운반 카트 하단', '#7a949a', cartX, 0.36, cartZ, 1.38, 0.08, 0.84, 0.55);
    fixtureBox(group, '운반 카트 상판', '#b9c9c7', cartX, 0.79, cartZ, 1.48, 0.1, 0.94, 0.65);
    fixtureBox(group, '운반 중인 어상자', '#e5e9df', cartX, 1.03, cartZ, 0.94, 0.4, 0.62);
    fixtureBox(group, '어상자 안쪽', '#8fa8aa', cartX, 1.24, cartZ, 0.8, 0.02, 0.49);

    // 검수대 뒤쪽 벽에 걸린 매입 현황판과 색상 표식.
    fixtureBox(group, '매입 현황판 테두리', '#365369', -25.07, 2.5, 9.2, 0.13, 1.45, 2.4);
    fixtureBox(group, '매입 현황판 면', '#213d49', -24.995, 2.5, 9.2, 0.025, 1.27, 2.2);
    for (const [y, color, w] of [[2.9, '#d8e7dc', 0.75], [2.52, '#75b6b3', 1.2], [2.14, '#d8e7dc', 0.96]]) {
      fixtureBox(group, '현황판 표시', color, -24.975, y, 9.2, 0.03, 0.09, w);
    }
    // 지붕 없는 공간에 매다는 조명 대신 벽에 붙인 방수 작업등을 쓴다.
    for (const z of [6.2, 12.1]) {
      fixtureBox(group, '벽부 작업등 브래킷', '#496477', -25.06, 3.45, z, 0.18, 0.28, 1.45, 0.45);
      const lamp = fixtureBox(group, '벽부 작업등 확산판', '#f5efcf', -24.955, 3.45, z, 0.035, 0.16, 1.18);
      lamp.material.emissive = new THREE.Color('#b5a97b');
      lamp.material.emissiveIntensity = 0.55;
    }
  }

  makePerimeterWalls() {
    const group = new THREE.Group();
    group.name = '시장 높은 외벽';
    for (const { name, center: [x, y, z], size: [w, h, d] } of nav.colliders.filter(({ name }) =>
      name === 'cutaway-side-wall' || name === 'cutaway-front-wall')) {
      const wallId = name === 'cutaway-side-wall' ? 'right' : 'front';
      const originalTop = y + h / 2;
      const upperHeight = MARKET_OUTER_WALL_HEIGHT - originalTop;
      const upper = fixtureBox(group, `${name}-upper`, '#d4d4c3', x,
        originalTop + upperHeight / 2, z, w, upperHeight, d);
      upper.userData.marketWallId = wallId;
      const cap = fixtureBox(group, `${name}-cap`, '#8facae', x, MARKET_OUTER_WALL_HEIGHT - 0.06, z,
        w + 0.035, 0.12, d + 0.035, 0.18);
      cap.userData.marketWallId = wallId;
    }
    return group;
  }

  makeAuctionFloor() {
    const group = new THREE.Group();
    group.name = '경매 검수 수조';
    const displayScale = { MINNOW: 0.55, ANCHOVY: 0.65, JACK_MACKEREL: 0.9,
      MACKEREL: 1, ROCKFISH: 0.95, SEA_BREAM: 1.05 };
    MARKET_AUCTION_CRATES.forEach(({ center: [x, , z], size: [w, , d] }, tubIndex) => {
      const species = marketDisplaySpeciesForTub(tubIndex);
      const baseHeight = 0.55, rimHeight = 1.5, glassHeight = rimHeight - baseHeight;
      fixtureBox(group, '수조 본체', '#315f79', x, baseHeight / 2, z, w, baseHeight, d);
      const glassPanel = (name, px, pz, pw, pd) => {
        const glass = fixtureBox(group, name, '#a8d5d9', px, baseHeight + glassHeight / 2, pz,
          pw, glassHeight, pd, 0.1);
        glass.material.transparent = true;
        glass.material.opacity = 0.3;
        glass.material.depthWrite = false;
        glass.material.roughness = 0.16;
        glass.castShadow = false;
      };
      for (const side of [-1, 1]) {
        glassPanel('수조 긴 유리벽', x, z + side * (d / 2 - 0.055), w - 0.13, 0.08);
        glassPanel('수조 짧은 유리벽', x + side * (w / 2 - 0.055), z, 0.08, d - 0.13);
        fixtureBox(group, '수조 긴 테두리', '#a9b9b6', x, rimHeight, z + side * (d / 2 - 0.055), w, 0.1, 0.11, 0.45);
        fixtureBox(group, '수조 짧은 테두리', '#a9b9b6', x + side * (w / 2 - 0.055), rimHeight, z, 0.11, 0.1, d, 0.45);
      }
      const waterBody = fixtureBox(group, '수조 물', '#2b8ca3', x, 0.94, z, w - 0.25, 0.78, d - 0.25);
      waterBody.material.transparent = true;
      waterBody.material.opacity = 0.24;
      waterBody.material.depthWrite = false;
      waterBody.castShadow = false;
      const water = fixtureBox(group, '수조 수면', '#73b9bf', x, 1.34, z, w - 0.24, 0.015, d - 0.24);
      water.material.transparent = true;
      water.material.opacity = 0.33;
      water.material.depthWrite = false;
      for (const [index, offset] of [-1.05, 0, 1.05].entries()) {
        const fish = makeSeaFishModel(species.code);
        fish.name = `${species.name} 검수 중`;
        fish.position.set(x + offset, 1.08, z + [-0.38, 0.37, -0.2][index]);
        fish.scale.setScalar(displayScale[species.code] ?? 0.8);
        fish.rotation.y = (index - 1) * 0.25;
        group.add(fish);
      }
    });
    return group;
  }

  makeFilletStations() {
    const group = new THREE.Group();
    group.name = '후면 회 손질대';
    for (const x of [-8, 3]) {
      const z = -10.85;
      fixtureBox(group, '회 손질대 하부', '#2e6578', x, 0.43, z, 2.45, 0.86, 0.95);
      fixtureBox(group, '스테인리스 손질대 상판', '#b9c8c8', x, 0.91, z, 2.62, 0.1, 1.1, 0.6);
      fixtureBox(group, '나무 도마', '#c9aa71', x - 0.34, 1, z, 1.06, 0.075, 0.67);
      fixtureBox(group, '손질용 생선', '#8babb2', x - 0.48, 1.07, z, 0.58, 0.09, 0.19);
      fixtureBox(group, '회 접시', '#e8eeea', x + 0.73, 0.99, z, 0.64, 0.04, 0.62);
      for (let i = 0; i < 3; i++) {
        fixtureBox(group, '썰어 둔 회', '#e9c1b6', x + 0.58 + i * 0.14, 1.03, z, 0.09, 0.025, 0.35);
      }
      fixtureBox(group, '손질 칼날', '#d8e0dc', x - 0.13, 1.05, z - 0.25, 0.42, 0.025, 0.06, 0.7);
      fixtureBox(group, '손질 칼자루', '#3b515a', x + 0.18, 1.06, z - 0.25, 0.22, 0.05, 0.085);
    }
    return group;
  }

  makeBuyerCounter() {
    const group = new THREE.Group();
    const [x, , z] = MARKET_BUYER_COUNTER.center;
    fixtureBox(group, '검수대 다리', '#2e6578', x, 0.42, z, 1.28, 0.84, 2.18);
    fixtureBox(group, '스테인리스 검수 상판', '#bac9ca', x, 0.9, z, 1.48, 0.12, 2.38, 0.65);
    fixtureBox(group, '빈 계량 접시', '#e7efea', x, 0.98, z - 0.44, 0.65, 0.055, 0.68);
    fixtureBox(group, '저울 받침', '#355260', x, 0.985, z + 0.52, 0.54, 0.07, 0.36);
    fixtureBox(group, '저울 표시창', '#e8f2df', x, 1.19, z + 0.52, 0.48, 0.32, 0.12);
    return group;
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
    const { floor: { min_xz: [minX], max_xz: [maxX, hz] }, colliders } = nav, slab = colliders.find((c) => c.name === 'mezzanine-slab');
    const { center: [cx, cy, cz], size: [w, h, d] } = slab;
    // 지붕이 없고 앞쪽 중앙에 출입구가 있으므로 위·앞 여유를 둔다. 2층 바닥판은 카메라가 통과하지 못하게 한다.
    return { halfX: Math.max(-minX, maxX), halfZ: hz, wallH: 7.4, front: 10,
      blocks: [{ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, z0: cz - d / 2, z1: cz + d / 2 }] };
  }
  // 카메라가 외벽 밖으로 나가면 해당 벽만 반투명으로 처리한다.
  cameraWalls() {
    const perimeter = (id, axis, at, out) => ({ id, axis, at, out,
      pick: (mesh) => mesh.userData.marketWallId === id });
    return [
      { id: 'back', axis: 'z', at: -nav.floor.max_xz[1] - 0.25, out: -1,
        pick: (mesh) => /^GEO-STRUCTURE-/.test(mesh.name) },
      perimeter('left', 'x', -15.85, -1),
      perimeter('right', 'x', 15.85, 1),
      perimeter('front', 'z', 14.85, 1),
      perimeter('wing-left', 'x', nav.floor.regions[1].min_xz[0], -1),
      perimeter('wing-back', 'z', 2.5, -1),
      { id: 'buyer-divider', axis: 'x', at: -15.85, inner: true,
        pick: (mesh) => mesh.userData.marketWallId === 'buyer-divider' },
    ];
  }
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

  update(dt, t, keys, busy, mirror, stick) {
    const nearest = super.update(dt, t, keys, busy, mirror, stick);
    this.buyer?.animate(dt, t, { fidget: true, yaw: Math.PI / 2 });
    if (this.loadState === 'ready') {
      for (const walker of this.marketWalkers) advanceMarketWalker(walker, dt, t, this.navigation);
      this.marketObservers.forEach(({ avatar, spot }) => avatar.animate(dt, t, { fidget: true, yaw: spot.yaw }));
      this.filletWorkers.forEach((avatar, index) => {
        avatar.animate(dt, t, { yaw: 0 });
        const slice = Math.sin(t * 5 + index * 1.7);
        avatar.joints.armR.rotation.x = -0.52 + slice * 0.22;
        avatar.joints.elbowR.rotation.x = -0.8 + slice * 0.18;
        avatar.joints.armL.rotation.x = -0.5;
        avatar.joints.elbowL.rotation.x = -0.65;
      });
    }
    return nearest;
  }

  dispose() {
    this.disposed = true;
    this.buyer?.dispose();
    this.marketWalkers?.forEach(({ avatar }) => avatar.dispose());
    this.marketObservers?.forEach(({ avatar }) => avatar.dispose());
    this.filletWorkers?.forEach((avatar) => avatar.dispose());
    for (const group of [this.marketExtension, this.perimeterWalls, this.auctionFloor, this.filletStations, this.buyerCounter]) group?.traverse((o) => {
      if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); }
    });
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
