import test from 'node:test';
import assert from 'node:assert/strict';
import { PropertyDemo, DEMO_FURNITURE, DOOR_CLEARANCE, FLOOR_LIMITS, SERVER_CENTER_LIMITS, clampPlacementCenter,
  findFreePlacement, movePlacement, placementBounds, placementError } from './propertyDemo.js';

test('서버 기본 가구와 서버 좌표 제한도 배치 판정에 사용한다', () => {
  assert.equal(placementError('plant_pot', 0, 0, 0), null);
  assert.equal(clampPlacementCenter('chair_wood', 5, 0, 0, SERVER_CENTER_LIMITS).x, 4.1);
  assert.equal(placementError('chair_wood', 4.2, 0, 0, [], SERVER_CENTER_LIMITS), '집 밖에는 놓을 수 없어요');
});

function serverFixture(coins = 2000) {
  const state = { player: { id: 1, coins, inventory: {}, house: [] }, owned: ['sunny'], layouts: { sunny: [] } };
  const calls = [];
  const save = {
    data: { playerId: 1, coins, inventory: {}, house: [] }, online: true, playerId: 1,
    fromServer(player) { Object.assign(this.data, player); },
  };
  const copy = () => structuredClone(state);
  const api = {
    async properties(id) { calls.push(['get', id]); return copy(); },
    async buyProperty(id, propertyId) {
      calls.push(['buyProperty', id, propertyId]);
      if (state.player.coins < 1900) throw new Error('벨이 모자라요');
      state.player.coins -= 1900;
      state.owned.push(propertyId);
      state.layouts[propertyId] = [];
      return copy();
    },
    async buyPropertyFurniture(id, itemId) {
      calls.push(['buyFurniture', id, itemId]);
      if (state.player.coins < 300) throw new Error('벨이 모자라요');
      state.player.coins -= 300;
      state.player.inventory[itemId] = (state.player.inventory[itemId] || 0) + 1;
      return copy();
    },
    async savePropertyLayout(id, propertyId, layout) {
      calls.push(['saveLayout', id, propertyId]);
      state.layouts[propertyId] = structuredClone(layout);
      return copy();
    },
  };
  return { save, api, calls };
}

test('집 구매는 서버 응답의 실제 벨과 소유권을 사용한다', async () => {
  const { save, api, calls } = serverFixture();
  const property = new PropertyDemo(save, api);
  await property.refresh();
  assert.equal(property.snapshot().coins, 2000);
  await property.buyProperty('garden');
  assert.equal(save.data.coins, 100);
  assert.equal(property.owns('garden'), true);
  assert.deepEqual(calls, [['get', 1], ['buyProperty', 1, 'garden']]);
  const reconnected = new PropertyDemo(save, api);
  await reconnected.refresh();
  assert.equal(reconnected.owns('garden'), true);
});

test('서버가 구매를 거절하면 실제 벨과 소유권을 바꾸지 않는다', async () => {
  const { save, api } = serverFixture(1000);
  const property = new PropertyDemo(save, api);
  await property.refresh();
  await assert.rejects(property.buyProperty('garden'), /벨이 모자라요/);
  assert.equal(property.snapshot().coins, 1000);
  assert.equal(property.owns('garden'), false);
});

test('가구 구매·배치·재접속은 서버 응답으로 복원한다', async () => {
  const { save, api, calls } = serverFixture();
  const property = new PropertyDemo(save, api);
  await property.refresh();
  await property.buyFurniture('chair_wood');
  assert.equal(save.data.coins, 1700);
  assert.equal(property.available('chair_wood'), 1);
  const layout = [{ itemId: 'chair_wood', x: 2, z: 0, rot: 0 }];
  await property.saveLayout('sunny', layout);
  assert.equal(property.available('chair_wood'), 0);
  const reconnected = new PropertyDemo(save, api);
  await reconnected.refresh();
  assert.deepEqual(reconnected.layout('sunny'), layout);
  assert.deepEqual(calls[2], ['saveLayout', 1, 'sunny']);
});

test('서버 연결이 없으면 집 정보를 불러오거나 구매할 수 없다', async () => {
  const { save, api } = serverFixture();
  save.online = false;
  const property = new PropertyDemo(save, api);
  await assert.rejects(property.refresh(), /서버에 연결/);
});

test('가구 이동과 회전 시 가구 크기에 맞춰 집 경계에서 멈춘다', () => {
  for (const item of DEMO_FURNITURE) for (let rot = 0; rot < 4; rot++) {
    const bounds = placementBounds(item.id, rot);
    const min = clampPlacementCenter(item.id, -100, -100, rot);
    const max = clampPlacementCenter(item.id, 100, 100, rot);
    assert.deepEqual(min, { x: bounds.minX, z: bounds.minZ });
    assert.deepEqual(max, { x: bounds.maxX, z: bounds.maxZ });
    assert.notEqual(placementError(item.id, min.x, min.z, rot), '집 밖에는 놓을 수 없어요');
    assert.notEqual(placementError(item.id, max.x, max.z, rot), '집 밖에는 놓을 수 없어요');
  }
  assert.notDeepEqual(placementBounds('bed_pink', 0), placementBounds('bed_pink', 1));
});

test('이동 중 다른 가구 앞에서 멈추고 막히지 않은 방향으로는 움직인다', () => {
  const layout = [{ itemId: 'sofa_mint', x: 0, z: 0, rot: 0 }];
  const start = findFreePlacement('chair_wood', 0, 0, 0, layout);
  assert.ok(start);
  assert.equal(placementError('chair_wood', start.x, start.z, 0, layout), null);
  const stopped = movePlacement('chair_wood', 2.5, 0, 0, -3, 0, layout);
  assert.ok(stopped.x > 1);
  assert.equal(placementError('chair_wood', stopped.x, stopped.z, 0, layout), null);
  const sliding = movePlacement('chair_wood', stopped.x, stopped.z, 0, -0.5, -0.5, layout);
  assert.ok(sliding.z < stopped.z);
});

test('문 앞만 막고 문 양옆 가구는 실제 바닥 끝까지 이동한다', () => {
  assert.deepEqual(DOOR_CLEARANCE, { x0: -0.8, x1: 0.8, z0: 2.3, z1: 3.9 });
  assert.equal(placementError('chair_wood', 0, 2.1, 0), '출입 통로를 막을 수 없어요');
  assert.equal(placementError('chair_wood', 1.2, 3.45, 0), null);
  assert.equal(placementError('chair_wood', -1.2, 3.45, 0), null);
  assert.equal(placementError('chair_wood', 0, 2.9, 0), '출입 통로를 막을 수 없어요');
  assert.equal(placementBounds('chair_wood', 0).maxZ, 3.45);
  assert.equal(movePlacement('chair_wood', -1.2, 2.9, 0, 0, 1).z, 3.45);
  const stopped = movePlacement('chair_wood', 0, 1.6, 0, 0, 1);
  assert.ok(stopped.z > 1.6 && stopped.z < 2.1);
});

test('양쪽과 위쪽도 바닥 끝까지 가구를 이동·배치할 수 있다', () => {
  assert.deepEqual(FLOOR_LIMITS, { minX: -4.8, maxX: 4.8, minZ: -3.8, maxZ: 3.8 });
  assert.deepEqual(placementBounds('chair_wood', 0),
    { minX: -4.45, maxX: 4.45, minZ: -3.45, maxZ: 3.45 });
  assert.equal(placementError('chair_wood', -4.45, 0, 0), null);
  assert.equal(placementError('chair_wood', 4.45, 0, 0), null);
  assert.equal(placementError('chair_wood', 0, -3.45, 0), null);
  assert.equal(placementError('chair_wood', -4.46, 0, 0), '집 밖에는 놓을 수 없어요');
  assert.equal(placementError('chair_wood', 0, -3.46, 0), '집 밖에는 놓을 수 없어요');
  assert.equal(movePlacement('chair_wood', -3, 0, 0, -3, 0).x, -4.45);
  assert.equal(movePlacement('chair_wood', 3, 0, 0, 3, 0).x, 4.45);
  assert.equal(movePlacement('chair_wood', 0, -2, 0, 0, -3).z, -3.45);
  assert.equal(placementError('chair_wood', -4.45, -3.45, 0), '옷장과 겹쳐요');
});
