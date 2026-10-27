import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { MarketNavigation, MARKET_NAVIGATION as nav, MARKET_BUYER_COUNTER, MARKET_AUCTION_CRATES, isOnMarketFloor } from '../src/game/marketNavigation.js';
import { BUILDING_ASSETS } from '../src/game/buildingAssets.js';
import { LANDMARKS } from '../src/game/seoulMap.js';

const navigation = new MarketNavigation();
const point = (x, y, z) => ({ x, y, z });

test('spawn, exit approach and buyer are walkable without retail stalls', () => {
  assert(navigation.canWalk(nav.spawn[0], nav.spawn[2]));
  assert(navigation.canWalk(nav.exit.center[0], nav.exit.center[2] - 0.5));
  assert.equal(nav.interaction_points.length, 0);
  assert(!nav.colliders.some(({ name }) => /^stall-\d+$/.test(name)));
  assert.equal(MARKET_BUYER_COUNTER.name, 'buyer-counter');
  assert.equal(MARKET_AUCTION_CRATES.length, 6);
  assert(navigation.canWalk(-18.95, 9), 'buyer interaction is reachable in the left wing');
  assert(navigation.canWalk(-15.9, 9), 'the original hall connects to the wing');
  assert(navigation.canWalk(-24.2, 9), 'the extended left side of the buyer room is walkable');
  assert.equal(nav.floor.regions[1].min_xz[0], -25.3);
  assert(!navigation.canWalk(-21.15, 9), 'player cannot walk through the counter');
  assert(!navigation.canWalk(-22.8, 3.35), 'player cannot walk through the storage shelf');
  assert(!navigation.canWalk(-23.55, 12.6), 'player cannot walk through the ice bin');
  assert(!navigation.canWalk(-23.65, 6.3), 'player cannot walk through the transfer cart');
  for (const x of [-8, 3]) {
    assert(!navigation.canWalk(x, -10.85), 'the fillet preparation table blocks walking');
    assert(navigation.canWalk(x, -12.15), 'the worker can stand behind the table, inside the station');
  }
  assert(navigation.canWalk(-20, 12.6), 'the path beside the ice bin stays open');
  const lobbyWallX = nav.colliders.find(({ name }) => name === 'left-main-wall').center[0];
  assert(!navigation.canWalk(lobbyWallX, 4.65), 'division wall is solid');
  assert(navigation.canWalk(lobbyWallX, 8.9), 'central doorway remains open');
  assert(!nav.colliders.some(({ name }) => name === 'square-column' || name === 'balcony-support'));
  for (const partition of nav.colliders.filter(({ name }) => name.startsWith('buyer-partition-'))) {
    assert.equal(partition.size[1], 5.4, 'division walls match the exterior wall height');
    assert.equal(partition.center[1], 2.7);
    assert.equal(partition.center[0], lobbyWallX, 'division walls line up with the lobby exterior wall');
  }
  assert(!navigation.canWalk(-20, -5), 'the upper-left cutout is not walkable');
  assert(isOnMarketFloor(-24.2, 9, nav.player_radius));
  assert(!isOnMarketFloor(-20, -5, nav.player_radius));
  for (const { center: [x, , z], size: [w, , d] } of MARKET_AUCTION_CRATES) {
    assert(w >= 4 && d >= 3, 'the six tubs are enlarged');
    assert(!navigation.canWalk(x, z), 'the tubs block movement');
  }
  assert(MARKET_AUCTION_CRATES.every(({ size }) => size[1] >= 1.5), 'glass-walled tubs have full-height colliders');
});

test('ground floor paths connect the buyer and stairs around the six tubs', () => {
  // Flood fill checks actual exported obstacles, including gaps between tubs.
  const step = 0.25, queue = [[0, 13.5]], visited = new Set(['0,54']);
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz, key = `${nx / step},${nz / step}`;
      if (visited.has(key) || !navigation.canWalk(nx, nz, 0)) continue;
      visited.add(key); queue.push([nx, nz]);
    }
  }
  for (const target of [[-18.95, 0, 9], [13.7, 0, -2.5]]) {
    assert(queue.some(([x, z]) => Math.hypot(x - target[0], z - target[2]) < 0.4), `unreachable ${target}`);
  }
});

test('movement stops at tubs, walls and stairs even during a long frame', () => {
  const p = point(5, 0, 10);
  navigation.move(p, 0, -20);
  assert(p.z >= 6.5 + 3.1 / 2 + nav.player_radius - 0.01);
  assert(!navigation.canWalk(20, 0));
  assert(!navigation.canWalk(0, 15));
  assert(!navigation.canWalk(NaN, 0));
  assert(!navigation.canWalk(13.7, -7, 0), 'cannot jump into the middle of the stairs');
});

test('walks up the whole staircase, across the balcony and back down', () => {
  const p = point(13.7, 0, -2.5);
  for (let i = 0; i < 100; i++) navigation.move(p, 0, -0.1);
  assert(Math.abs(p.z + 12.5) < 0.01);
  assert.equal(p.y, nav.balcony.height);
  navigation.move(p, -20, 0);
  assert(p.x < 0); assert.equal(p.y, nav.balcony.height);
  const z = p.z;
  navigation.move(p, 0, 5);
  assert(p.z < -11.6, 'balcony railing prevents walking off');
  navigation.move(p, 13.7 - p.x, z - p.z);
  for (let i = 0; i < 100; i++) navigation.move(p, 0, 0.1);
  assert(Math.abs(p.z + 2.5) < 0.01);
  assert.equal(p.y, 0);
});

test('floor selection and obstacles depend on height under the balcony', () => {
  assert.equal(navigation.heightAt(-4, -13, 0), 0);
  assert.equal(navigation.heightAt(-4, -13, 4.23), 4.23);
  assert(!navigation.canWalk(-8, -13.7, 0), 'counter blocks ground floor');
  assert(navigation.canWalk(-8, -13.7, 4.23), 'counter does not block upstairs');
  const p = point(13.7, 2, -7);
  navigation.move(p, -4, 0);
  assert(p.x > 13, 'stair side rail prevents leaving the staircase');
});

test('deployed GLBs match authored files and exterior fits its reserved site', () => {
  for (const name of ['noryangjin_fish_market', 'noryangjin_market_interior']) {
    const file = readFileSync(new URL(`../public/models/${name}.glb`, import.meta.url));
    const source = readFileSync(new URL(`../../assets/seoul-buildings/exports/${name}.glb`, import.meta.url));
    assert(file.equals(source), name);
    assert.equal(file.toString('ascii', 0, 4), 'glTF');
    if (name === 'noryangjin_market_interior') {
      const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
      const visibleNames = json.scenes[json.scene ?? 0].nodes.map((index) => json.nodes[index].name);
      assert(!visibleNames.some((nodeName) => /^GEO-STALL_|^GEO-OVERHEAD-/.test(nodeName)));
      const upperDoorFaces = (name, centerX) => {
        const node = json.nodes.find((entry) => entry.name === name);
        const bin = 28 + file.readUInt32LE(12);
        let count = 0;
        for (const part of json.meshes[node.mesh].primitives) {
          const pos = json.accessors[part.attributes.POSITION], posView = json.bufferViews[pos.bufferView];
          const ids = json.accessors[part.indices], idsView = json.bufferViews[ids.bufferView];
          const bytes = ids.componentType === 5123 ? 2 : 4;
          const vertexAt = (index) => {
            const idAt = bin + (idsView.byteOffset ?? 0) + (ids.byteOffset ?? 0) + index * bytes;
            const id = bytes === 2 ? file.readUInt16LE(idAt) : file.readUInt32LE(idAt);
            const at = bin + (posView.byteOffset ?? 0) + (pos.byteOffset ?? 0) + (pos.byteStride ?? 12) * id;
            return [file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)];
          };
          for (let i = 0; i < ids.count; i += 3) {
            const triangle = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
            if (triangle.every(([x, y, z]) => Math.abs(x - centerX) <= 2.6
              && y >= 4.1 && y <= 6.55 && z >= -15.2 && z <= -14)) count++;
          }
        }
        return count;
      };
      for (const name of ['GEO-BRANDING-purple-sign', 'GEO-BRANDING-sign-white', 'GEO-BRANDING-upper-glass']) {
        assert.equal(upperDoorFaces(name, 2), 0, `the middle upper guide is removed from ${name}`);
        assert(upperDoorFaces(name, -8) > 0, `the left upper door remains in ${name}`);
        assert(upperDoorFaces(name, 10) > 0, `the right upper door remains in ${name}`);
      }
      const cream = json.nodes.find((node) => node.name === 'GEO-STRUCTURE-cream');
      const primitive = json.meshes[cream.mesh].primitives[0];
      const vertices = json.accessors[primitive.attributes.POSITION];
      const positions = json.bufferViews[vertices.bufferView];
      const indices = json.accessors[primitive.indices];
      const indexView = json.bufferViews[indices.bufferView];
      const bin = 28 + file.readUInt32LE(12);
      const position = (index) => {
        const at = bin + (positions.byteOffset ?? 0) + (vertices.byteOffset ?? 0) + index * (positions.byteStride ?? 12);
        return [file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)];
      };
      const indexAt = (index) => {
        const bytes = indices.componentType === 5123 ? 2 : 4;
        const at = bin + (indexView.byteOffset ?? 0) + (indices.byteOffset ?? 0) + index * bytes;
        return bytes === 2 ? file.readUInt16LE(at) : file.readUInt32LE(at);
      };
      let closedDoorway = false;
      for (let i = 0; i < indices.count; i += 3) {
        const triangle = [position(indexAt(i)), position(indexAt(i + 1)), position(indexAt(i + 2))];
        if (triangle.every(([x, y]) => x >= -16.05 && x <= -15.65 && y >= -0.1 && y <= 1.25)
          && Math.max(...triangle.map((v) => v[2])) - Math.min(...triangle.map((v) => v[2])) > 29) {
          closedDoorway = true; break;
        }
      }
      assert(!closedDoorway, 'the old full-length left wall must not close the buying wing');
      const columnBounds = [
        ...[-14.5, 14.5].flatMap((x) => [9, 1, -8]
          .filter((z) => !(x > 0 && z === -8))
          .map((z) => ({ x, z, rx: 0.5, rz: 0.5, top: 4.5 }))),
        ...[-10, 0, 10].map((x) => ({ x, z: -12, rx: 0.45, rz: 0.45, top: 4.05 })),
      ];
      for (const materialName of ['cream', 'navy']) {
        const meshNode = json.nodes.find((node) => node.name === `GEO-STRUCTURE-${materialName}`);
        for (const part of json.meshes[meshNode.mesh].primitives) {
          const pos = json.accessors[part.attributes.POSITION], posView = json.bufferViews[pos.bufferView];
          const ids = json.accessors[part.indices], idsView = json.bufferViews[ids.bufferView];
          const bytes = ids.componentType === 5123 ? 2 : 4;
          const vertexAt = (index) => {
            const idOffset = bin + (idsView.byteOffset ?? 0) + (ids.byteOffset ?? 0) + index * bytes;
            const id = bytes === 2 ? file.readUInt16LE(idOffset) : file.readUInt32LE(idOffset);
            const at = bin + (posView.byteOffset ?? 0) + (pos.byteOffset ?? 0) + id * (posView.byteStride ?? 12);
            return [file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)];
          };
          for (let i = 0; i < ids.count; i += 3) {
            const triangle = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
            assert(!columnBounds.some(({ x, z, rx, rz, top }) => triangle.every(([vx, vy, vz]) =>
              Math.abs(vx - x) < rx && Math.abs(vz - z) < rz && vy >= -0.1 && vy <= top)),
            `a ${materialName} pillar triangle remains in the market`);
          }
        }
      }
    }
  }
  const site = LANDMARKS.find((l) => l.id === 'noryangjin'), asset = BUILDING_ASSETS.noryangjin;
  assert(60 / 2 * asset.scale <= site.hw);
  assert(29.05 / 2 * asset.scale <= site.hd);
  assert(site.door[1] > asset.collision[3] * asset.scale + 0.4);
});
