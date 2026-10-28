import { advanceMarketWalker, MARKET_WALKER_ROUTES, MARKET_STATIONARY_NPCS, MARKET_VISITOR_ROUTES } from './marketNpcRoutes.js';

export const MARKET_CROWD_ROUTES = Object.freeze([
  { ...MARKET_WALKER_ROUTES[0], dwell: 18, gap: 3.1, initialRemaining: 5.3 },
  { ...MARKET_WALKER_ROUTES[1], dwell: 22, gap: 4.2, initialDelay: 3.4 },
  { ...MARKET_WALKER_ROUTES[2], dwell: 29, gap: 2.7, initialRemaining: 11.2 },
  { ...MARKET_WALKER_ROUTES[3], dwell: 33, gap: 4.4, initialRemaining: 20.8 },
  { ...MARKET_STATIONARY_NPCS[0], kind: 'stationary', dwell: 27, gap: 6.2, initialRemaining: 15.7 },
  { ...MARKET_STATIONARY_NPCS[1], kind: 'stationary', dwell: 31, gap: 7.3, initialDelay: 7.9 },
  { ...MARKET_VISITOR_ROUTES[0], initialRemaining: 8.6 },
  { ...MARKET_VISITOR_ROUTES[1], initialDelay: 12.5 },
  { ...MARKET_VISITOR_ROUTES[2], initialRemaining: 24.3 },
  { ...MARKET_VISITOR_ROUTES[3], initialDelay: 17.9 },
  { ...MARKET_VISITOR_ROUTES[4], initialRemaining: 28.9 },
]);

export const MARKET_VISITOR_LOOKS = Object.freeze([
  { type: 'human', shirt: '#d89b77', pants: '#354b63', hair: '#2f2927' },
  { type: 'dog', fur: '#d1a979', shirt: '#a4b4c0', pants: '#46516c' },
  { type: 'human', shirt: '#9fa68a', pants: '#52617a', hair: '#593b31', hairStyle: 'bob' },
  { type: 'cat', fur: '#c6b19b', shirt: '#b9a2c5', pants: '#536878' },
  { type: 'human', shirt: '#b9c9a2', pants: '#5a4a60', hair: '#3d3229' },
]);

export const MARKET_CROWD_LOOKS = Object.freeze([
  { type: 'human', shirt: '#789aab', pants: '#3d4d5c', hair: '#473027' },
  { type: 'cat', fur: '#cfb8a0', shirt: '#e0a672', pants: '#34485b' },
  { type: 'human', shirt: '#b5b49d', pants: '#425878', hair: '#2e292a', hairStyle: 'bob' },
  { type: 'bear', fur: '#ac8061', shirt: '#79a6a1', pants: '#405369' },
  { type: 'human', shirt: '#e2b69e', pants: '#40526b', hair: '#4e332b', hairStyle: 'bob' },
  { type: 'dog', fur: '#c99d72', shirt: '#92b8c4', pants: '#495365' },
  ...MARKET_VISITOR_LOOKS,
  { type: 'human', shirt: '#bd8c82', pants: '#344e5d', hair: '#25202b', hairStyle: 'bob' },
  { type: 'cat', fur: '#e4c5a0', shirt: '#718ca5', pants: '#574c65' },
  { type: 'human', shirt: '#9cbbca', pants: '#665444', hair: '#7a5a3c' },
  { type: 'dog', fur: '#a87859', shirt: '#d1ba8a', pants: '#3c5264' },
  { type: 'human', shirt: '#c3a6bc', pants: '#3e5467', hair: '#272c30', hairStyle: 'bob' },
  { type: 'bear', fur: '#c7a481', shirt: '#9bb18f', pants: '#4e4658' },
  { type: 'human', shirt: '#d3b078', pants: '#435c73', hair: '#41302a' },
  { type: 'cat', fur: '#9a9b9d', shirt: '#c58e85', pants: '#465269' },
  { type: 'human', shirt: '#91a6a2', pants: '#5d4b64', hair: '#593e32', hairStyle: 'bob' },
]);

// 상인·회 뜨는 직원 3명을 제외한 11개 자리에 외형이 다른 20명을 교대로 배치한다.
export class MarketNpcVisitors {
  constructor({ scene, navigation, createAvatar, routes = MARKET_CROWD_ROUTES, pooled = false, visible = false }) {
    this.scene = scene;
    this.navigation = navigation;
    this.createAvatar = createAvatar;
    this.pooled = pooled;
    this.visible = visible;
    this.available = [];
    this.avatars = new Set();
    this.used = new Set();
    this.stats = { created: 0, reused: 0, retired: 0 };
    this.transitionCooldown = 0;
    this.slots = routes.map((route, index) => ({ route, index, walker: null, lastAvatar: null, remaining: 0, gap: route.initialDelay || 0, cycles: 0 }));
    if (pooled) {
      for (let index = 0; index < MARKET_CROWD_LOOKS.length; index++) {
        const avatar = this.createAvatar(routes[index % routes.length], index);
        this.available.push(avatar);
        this.avatars.add(avatar);
        this.stats.created++;
      }
    }
    for (const slot of this.slots) {
      if (slot.gap > 0) continue;
      this.enter(slot.index);
      slot.remaining = slot.route.initialRemaining ?? slot.route.dwell;
    }
  }

  enter(index) {
    const slot = this.slots[index];
    if (!slot || slot.walker) return false;
    let avatar;
    if (this.pooled) {
      // 같은 자리의 직전 손님은 건너뛰고, 쉬고 있는 손님을 순서대로 꺼낸다.
      const availableIndex = this.available.findIndex((candidate) => candidate !== slot.lastAvatar);
      if (availableIndex < 0) return false;
      [avatar] = this.available.splice(availableIndex, 1);
      if (this.used.has(avatar)) this.stats.reused++;
      else this.used.add(avatar);
    } else {
      avatar = this.createAvatar(slot.route, index);
      this.avatars.add(avatar);
      this.stats.created++;
    }
    const [x, z] = slot.route.kind === 'stationary'
      ? [slot.route.x, slot.route.z] : slot.route.points[0];
    avatar.root.position.set(x, 0, z);
    avatar.root.rotation.y = slot.route.kind === 'stationary' ? slot.route.yaw : 0;
    avatar.root.visible = this.visible;
    this.scene.add(avatar.root);
    slot.walker = { avatar, route: slot.route, target: 1, direction: 1, wait: 0 };
    slot.remaining = slot.route.dwell + ((slot.cycles + index) % 4) * 0.47;
    slot.gap = 0;
    return true;
  }

  leave(index) {
    const slot = this.slots[index];
    if (!slot?.walker) return false;
    const { avatar } = slot.walker;
    avatar.root.visible = false;
    avatar.root.removeFromParent();
    if (this.pooled) this.available.push(avatar);
    else {
      avatar.dispose();
      this.avatars.delete(avatar);
    }
    slot.lastAvatar = avatar;
    slot.walker = null;
    slot.cycles++;
    slot.gap = slot.route.gap + (slot.cycles % 3) * 0.31;
    this.stats.retired++;
    return true;
  }

  // 성능 실험에서도 동일한 퇴장/재입장 경로를 호출한다.
  recycle(index) {
    if (!this.leave(index)) return false;
    return this.enter(index);
  }

  setVisible(visible) {
    this.visible = visible;
    for (const { walker } of this.slots) if (walker) walker.avatar.root.visible = visible;
  }

  update(dt, t) {
    for (const slot of this.slots) {
      if (slot.walker) {
        if (slot.route.kind === 'stationary') {
          slot.walker.avatar.animate(dt, t, { fidget: true, yaw: slot.route.yaw });
        } else advanceMarketWalker(slot.walker, dt, t, this.navigation);
        slot.remaining -= dt;
      } else slot.gap -= dt;
    }
    // 같은 프레임에 여러 명이 나타나거나 사라지지 않게 출입 간격을 둔다.
    this.transitionCooldown = Math.max(0, this.transitionCooldown - dt);
    if (this.transitionCooldown > 0) return;
    const due = this.slots.find(({ walker, remaining, gap }) => walker ? remaining <= 0 : gap <= 0);
    if (!due) return;
    if (due.walker) this.leave(due.index);
    else this.enter(due.index);
    this.transitionCooldown = 0.85;
  }

  activeCount() { return this.slots.filter((slot) => slot.walker).length; }

  dispose() {
    for (const avatar of this.avatars) avatar.dispose();
    for (const slot of this.slots) slot.walker = null;
    this.avatars.clear();
    this.available.length = 0;
    this.used.clear();
  }
}
