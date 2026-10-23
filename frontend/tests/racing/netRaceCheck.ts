// 레이싱 리그 5단계 NetRace 스모크 (scripts/racing-net-trace.mjs --check): 화면 없이 "브라우저" 둘 —
// A 세계: AI 가 0번 차를 운전, NetRace 가 20Hz 로 pos 를 보냄.
// B 세계: 같은 0번 차가 원격(kinematic) — 가짜 서버가 A 의 pos 를 50ms 뒤 위치 묶음으로 넘겨 주면 110ms 과거로 보간.
// B 의 원격 차가 A 의 실제 경로를 따라가는지(오차 m) · A 가 20Hz 로 보내는지.
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { AIDriver } from 'racing/race/AIDriver';
import { RaceManager, type Racer } from 'racing/race/RaceManager';
import { findCar } from 'racing/vehicle/cars';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { RacingLine } from 'racing/world/RacingLine';
import { racingLineFor } from 'racing/world/RacingLineOptimizer';
import { ProceduralTrack } from 'racing/world/Track';
import { NetRace, INTERP_DELAY } from 'racing/net/NetRace';
import type { CarState, RoomClient, RoomView } from 'racing/net/RoomClient';
import { layoutForId } from './trackFiles';

const dt = 1 / 60;
const LATENCY = 50;
const car = findCar('kart-red');
const layout = layoutForId('seoul-cityhall-short');

async function world() {
  const physics = await PhysicsWorld.create(dt);
  const track = new ProceduralTrack(physics, layout, { treesPerKm: 0 });
  const v = new Vehicle(physics, car.physics, car.createVisual(), track.gridPose(0), car.gearbox);
  const racer: Racer = { name: 'A', vehicle: v, ai: null, isPlayer: true, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color: 0 };
  return { physics, track, v, racer, race: new RaceManager(track, [racer], 1) };
}

// 가짜 서버 시계 · 방: 경기 시계 = 물리 시간, 초록불 = 1초 뒤.
let clock = 0;
const room = { phase: 'countdown', startAt: 1000, me: 'a', host: 'a' } as unknown as RoomView;
const fakeClient = (send: (m: { t: string; p: number[]; q: number[]; v: number[]; s: number }) => void) =>
  ({ room, serverNow: () => clock, send, onStates: null as ((cars: CarState[]) => void) | null, onSnap: null }) as unknown as RoomClient;

const A = await world();
const B = await world();
const path = racingLineFor(A.track);
A.racer.ai = new AIDriver(A.v, new RacingLine(path, car.physics, { heights: A.track.heightsFor(path) }), A.track, { pace: 0.95, lane: 0, aggression: 0.5 });

const inbox: { at: number; state: CarState }[] = [];
let sent = 0;
const clientA = fakeClient((m) => {
  if (m.t !== 'pos') return;
  sent++;
  inbox.push({ at: clock + LATENCY, state: [0, ...m.p, ...m.q, ...m.v, m.s, clock] });
});
const clientB = fakeClient(() => {});
const netA = new NetRace(clientA, new Set([0]));
netA.attach({ race: A.race, physics: A.physics, racers: [A.racer], snap: () => {} });
const netB = new NetRace(clientB, new Set());
netB.attach({ race: B.race, physics: B.physics, racers: [B.racer], snap: () => {} });

const HOLD = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
const trail: { t: number; x: number; z: number }[] = [];
let maxErr = 0, sumErr = 0, n = 0, topKmh = 0;
for (let step = 0; step < 60 * 40; step++) {
  clock = step * dt * 1000;
  for (let i = 0; i < inbox.length; ) {
    if (inbox[i].at <= clock) { clientB.onStates?.([inbox[i].state], clock); inbox.splice(i, 1); } else i++;
  }
  netA.beforeStep(dt);
  netB.beforeStep(dt);
  A.v.fixedUpdate(A.race.frozen ? HOLD : A.racer.ai!.update(dt, [A.v]), dt);
  A.physics.step();
  B.physics.step();
  A.v.snapshot();
  B.v.snapshot();
  netA.afterStep(dt);
  A.race.update(dt);
  B.race.update(dt);
  trail.push({ t: clock, x: A.v.position.x, z: A.v.position.z });
  topKmh = Math.max(topKmh, A.v.physics.speed * 3.6);
  if (A.race.state === 'racing' && clock > 3000) {
    const want = trail.find((p) => p.t >= clock - INTERP_DELAY) ?? trail[0];
    const err = Math.hypot(B.v.position.x - want.x, B.v.position.z - want.z);
    maxErr = Math.max(maxErr, err);
    sumErr += err;
    n++;
  }
}
const hz = sent / ((clock - room.startAt) / 1000);
console.log(JSON.stringify({ sent, hz: +hz.toFixed(1), meanErrM: +(sumErr / n).toFixed(2), maxErrM: +maxErr.toFixed(2), topKmh: +topKmh.toFixed(0), bProgress: B.racer.progress }));
if (hz < 18 || hz > 21 || sumErr / n > 2 || maxErr > 6 || topKmh < 60 || B.racer.progress < 100) process.exit(1);
