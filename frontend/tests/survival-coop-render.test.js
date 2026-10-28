import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SurvivalCoopGame } from '../src/game/minigames/survivalCoop.js';
import { SurvivalGame } from '../src/game/minigames/survival.js';

function dom() {
  let created = 0, writes = 0;
  const create = () => {
    created++;
    return { children: [], style: { setProperty() {} }, className: '',
      set textContent(value) { this.text = value; writes++; }, get textContent() { return this.text || ''; },
      set innerHTML(value) { this.lastElementChild = create(); },
      append(child) { child.parent = this; this.children.push(child); },
      remove() { this.parent.children = this.parent.children.filter((n) => n !== this); }, setAttribute() {},
    };
  };
  return { create, counts: () => ({ created, writes }) };
}

test('six-player team HUD reuses rows across 3600 frames and updates changed HP', () => {
  const d = dom(), previous = globalThis.document;
  globalThis.document = { createElement: d.create };
  try {
    const players = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: `동료${i}`, hp: 5, maxHp: 5, level: 1, connected: true, state: 'alive', x: i, z: 0 }));
    const g = { teamLabel: d.create(), actionLabel: d.create(), teamRows: new Map(), snapshot: { you: '0', players }, me: players[0] };
    SurvivalCoopGame.prototype.paintTeam.call(g);
    const rows = [...g.teamLabel.children], before = d.counts();
    for (let n = 0; n < 3600; n++) SurvivalCoopGame.prototype.paintTeam.call(g);
    assert.deepEqual(d.counts(), before);
    assert.deepEqual(g.teamLabel.children, rows);
    players[2].hp = 3; SurvivalCoopGame.prototype.paintTeam.call(g);
    assert.match(rows[2].textContent, /3\/5/);
    players.pop(); SurvivalCoopGame.prototype.paintTeam.call(g); assert.equal(g.teamLabel.children.length, 5);
  } finally { globalThis.document = previous; }
});

test('directional bullet warnings reuse DOM while camera moves, then expire', () => {
  const d = dom(), previous = globalThis.document; globalThis.document = { createElement: d.create };
  try {
    const g = { threatMarkers: [{ source: { x: 0, z: 5 }, hit: false, until: 2 }], model: { elapsed: 0, player: { x: 0, z: 0 } }, yaw: 0, scoped: false, threatAnchor: new THREE.Vector3(), muzzleWorld: new THREE.Vector3(0, 0, -1), camera: new THREE.PerspectiveCamera(), threatLayer: d.create() };
    SurvivalGame.prototype.paintThreats.call(g); const before = d.counts(), first = g.threatLayer.children[0];
    for (let n = 0; n < 3600; n++) SurvivalGame.prototype.paintThreats.call(g);
    assert.deepEqual(d.counts(), before); assert.equal(g.threatLayer.children[0], first);
    g.threatMarkers[0].hit = true; SurvivalGame.prototype.paintThreats.call(g); assert.match(first.className, /hit/);
    g.model.elapsed = 3; SurvivalGame.prototype.paintThreats.call(g); assert.equal(g.threatLayer.children.length, 0);
    g.threatMarkers = [{ source: { x: 0, z: 5 }, hit: false, until: 5 }]; g.threatLayer = d.create();
    SurvivalGame.prototype.paintThreats.call(g); assert.equal(g.threatLayer.children.length, 1);
  } finally { globalThis.document = previous; }
});

test('rear enemy warning persists without shots, yields to bullet/hit and clears on turn or retreat', () => {
  const d = dom(), previous = globalThis.document; globalThis.document = { createElement: d.create };
  try {
    const g = { threatMarkers: [], model: { enemies: [{ id: 1, x: 0, z: 4, hp: 2 }], elapsed: 0, player: { x: 0, z: 0 } }, yaw: 0, scoped: true, threatAnchor: new THREE.Vector3(), muzzleWorld: new THREE.Vector3(0, 0, -1), camera: new THREE.PerspectiveCamera(), threatLayer: d.create() };
    const paint = () => SurvivalGame.prototype.paintThreats.call(g);
    paint(); const warning = g.threatLayer.children[0]; assert.equal(warning.lastElementChild.textContent, '뒤쪽 적 접근');
    const before = d.counts(); for (let n = 0; n < 3600; n++) paint(); assert.deepEqual(d.counts(), before);
    g.threatMarkers = [{ source: { x: 0, z: 5 }, hit: false, until: 1 }]; paint(); assert.equal(warning.className, 'survival-threat');
    g.threatMarkers[0].hit = true; paint(); assert.match(warning.className, /hit/);
    g.model.elapsed = 2; paint(); assert.match(warning.className, /nearby/);
    g.yaw = Math.PI; paint(); assert.equal(g.threatLayer.children.length, 0);
    g.yaw = 0; paint(); assert.equal(g.threatLayer.children.length, 1);
    g.model.enemies[0].z = 6; paint(); assert.equal(g.threatLayer.children.length, 0);
  } finally { globalThis.document = previous; }
});
