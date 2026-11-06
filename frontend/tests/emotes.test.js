import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { EMOTE_LIST, EMOTES, emoteBubbleIsEmoji, emoteNow, emoteSecs } = await import('../src/game/emotes.js');
const { Avatar, defaultLook } = await import('../src/game/character.js');

test('감정 표현 id 는 서버 Island.EMOTES 와 같음 (서버가 모르는 id 는 버려서 다른 주민에게 안 보임)', () => {
  const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/island/Island.java', import.meta.url), 'utf8');
  const server = [...java.match(/Set<String> EMOTES = Set\.of\(([^)]*)\)/)[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(EMOTE_LIST.map((e) => e.id).sort(), server);
  assert.equal(EMOTE_LIST.filter((e) => e.main).length, 4, '채팅 옆에 늘 보이는 버튼은 4개 (나머지는 더보기)');
  assert.ok(EMOTE_LIST.every((e) => e.icon && e.label && e.secs >= 1.5 && e.secs <= 4.5));
  assert.equal(EMOTES.wave, '👋');
  assert.equal(EMOTES.sobad, "she's so bad", '머리 위 말풍선은 아이콘이 아닌 문구');
  assert.equal(emoteBubbleIsEmoji('sobad'), false, '문구는 일반 말풍선 크기');
});

test('emoteNow: secs 동안만 { id, age } · 끝나면 null', () => {
  const e = { id: 'dance', at: 1000 };
  assert.deepEqual(emoteNow(e, 2000), { id: 'dance', age: 1 });
  assert.equal(emoteNow(e, 1000 + emoteSecs('dance') * 1000), null);
  assert.equal(emoteNow(null, 2000), null);
});

test('감정 표현마다 몸이 움직이고 (NaN 없이) · 끝나면 원래 자세 · 땅 높이로 돌아옴', () => {
  for (const { id, secs } of EMOTE_LIST) {
    const av = new Avatar(defaultLook(), { height: 1.7 }), J = av.joints;
    const rest = () => [J.armL.rotation.z, J.armR.rotation.z, J.armR.rotation.x, J.head.rotation.x, av.torso.rotation.x];
    const step = (age, on) => { av.animate(1 / 30, age, { yaw: 0, wave: on && id === 'wave' }); return av.emotePose(1 / 30, age, on ? { id, age } : null); };
    for (let i = 0; i < 30; i++) step(i / 30, false);
    const before = rest();
    let maxLift = 0, moved = 0;
    for (let age = 0; age < secs; age += 1 / 30) {
      const lift = step(age, true);
      assert.ok(Number.isFinite(lift) && lift >= 0, `${id} 높이 ${lift}`);
      maxLift = Math.max(maxLift, lift);
      moved = Math.max(moved, ...rest().map((v, i) => Math.abs(v - before[i])));
      for (const v of [av.torso.position.z, av.torso.rotation.z, av.root.rotation.y]) assert.ok(Number.isFinite(v), `${id} NaN`);
    }
    assert.ok(moved > 0.1 || maxLift > 0.05, `${id} 는 몸이 눈에 띄게 움직여야 함 (팔 · 고개 · 몸통 ${moved.toFixed(2)} · 높이 ${maxLift.toFixed(2)})`);
    let last = 1;
    for (let i = 0; i < 30; i++) last = step(secs + i / 30, false);
    assert.equal(last, 0, `${id} 끝나면 땅 높이`);
    assert.equal(av.torso.position.z, 0); assert.equal(av.torso.rotation.z, 0); assert.ok(!av.eyesShut, `${id} 눈 뜸`);
  }
});

test('sobad 감정 표현: 캐릭터 오른팔(모델 armL)만 가슴 앞에 접어 둥다다당 3번', () => {
  const av = new Avatar(defaultLook(), { height: 1.7 }), J = av.joints;
  for (let i = 0; i < 30; i++) { av.animate(1 / 30, i / 30, { yaw: 0 }); av.emotePose(1 / 30, i / 30, null); }
  const otherArm = [J.armR.rotation.x, J.armR.rotation.z, J.elbowR.rotation.x, J.elbowR.rotation.z];
  let lo = Infinity, hi = -Infinity, rightLo = Infinity, rightHi = -Infinity, peaks = 0, pumping = false;
  for (let age = 0; age < 3; age += 1 / 60) {
    av.animate(1 / 60, age, { yaw: 0, fidget: false }); av.emotePose(1 / 60, age, { id: 'sobad', age });
    lo = Math.min(lo, av.torso.rotation.x); hi = Math.max(hi, av.torso.rotation.x);
    rightLo = Math.min(rightLo, J.elbowL.rotation.x); rightHi = Math.max(rightHi, J.elbowL.rotation.x);
    const now = av.torso.rotation.x > 0.1;
    if (now && !pumping) peaks++;
    pumping = now;
  }
  assert.ok([J.armR.rotation.x, J.armR.rotation.z, J.elbowR.rotation.x, J.elbowR.rotation.z].every((v, i) => Math.abs(v - otherArm[i]) < 0.12), '반대팔은 아래 기본 자세');
  assert.ok(J.armL.rotation.x < -0.6 && J.elbowL.rotation.x < -1.5, '캐릭터 오른팔은 가슴 앞에 접힘');
  assert.ok(rightHi - rightLo > 0.15, `오른팔 펌핑 ${rightLo.toFixed(2)}~${rightHi.toFixed(2)}`);
  assert.ok(hi - lo > 0.1, `가슴 펌핑 ${lo.toFixed(2)}~${hi.toFixed(2)}`);
  assert.ok(peaks >= 3, `가슴 펌핑 반복 ${peaks}번`);
});
