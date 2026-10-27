import assert from 'node:assert/strict';
import test from 'node:test';
import { Avatar, defaultLook, npcLook } from '../src/game/character.js';
import { charMat } from '../src/game/toon.js';

// 캐릭터 재질은 색마다 하나로 공유됨 → 같은 재질을 몇 번 쓰는지로 얼굴 부품을 셈
const count = (av, color) => av.meshes.filter((m) => m.material === charMat(color)).length;
const LIP = '#8a3b2b', BROWN = '#3b2a20', MUZZLE = '#e6c8a0'; // 미소는 코와 같은 짙은 갈색

test('주둥이가 있는 동물 NPC 는 주둥이 · 입술 대신 U자 미소 한 줄', () => {
  for (const type of ['bear', 'dog', 'squirrel', 'deer']) {
    const look = npcLook({ type, fur: '#9b6b43', accent: '#e6c8a0' });
    assert.equal(look.mouth, 'smile', type);
    const av = new Avatar(look);
    assert.equal(count(av, LIP), 0, `${type}: 붉은 입술이 남음`);
    assert.equal(count(av, BROWN), 4, `${type}: 코 + 미소 (곡선 + 둥근 끝 둘)`);
  }
  assert.equal(count(new Avatar(npcLook({ type: 'bear', fur: '#8a7a6a' })), MUZZLE), 0, '곰 기본 주둥이가 남음');
});

test('플레이어 동물 얼굴은 그대로 (주둥이 + 기본 입)', () => {
  const av = new Avatar({ ...defaultLook(), type: 'bear', fur: '#a0703f' });
  assert.equal(count(av, LIP), 1);
  assert.equal(count(av, MUZZLE), 1);
  assert.equal(count(av, BROWN), 1); // 코만
});
