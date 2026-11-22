// 레이싱 리그 5단계: 멀티 방 서버 판정용 실제 주행 기록 (scripts/racing-net-trace.mjs 가 번들해서 실행).
// AI 차 2대가 실제 맵 1랩을 달린 위치를 초당 20번 [경기 ms, x, y, z, vx, vz] 로 → backend 테스트가 RacingRoomMatch 로 다시 재생해
// "진짜 주행은 snap 없이 모든 구간을 세고 완주" 를 확인한다 (속도 상한 · 구간 반경 · 구간 최소 시간이 실제 차에 맞는지).
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { AIDriver } from 'racing/race/AIDriver';
import { RaceManager, type Racer } from 'racing/race/RaceManager';
import { findCar } from 'racing/vehicle/cars';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { RacingLine } from 'racing/world/RacingLine';
import { racingLineFor } from 'racing/world/RacingLineOptimizer';
import { ProceduralTrack } from 'racing/world/Track';
import { layoutForId } from './trackFiles';

const RUNS = [
  { tier: 'silver', mapId: 'seoul-cityhall-short', car: 'kart-red' },
  // 2026-11-22 시연용 0.5 km 카트 블록 서킷 (110 km/h): 실제 AI 주행이 서버 판정에서 완주되는지
  ...['gwangjin', 'gangnam', 'seocho', 'yongsan', 'nowon'].map((gu) => ({ tier: 'silver', mapId: `seoul-isl-kart-${gu}-v3`, car: 'kart-red' })),
  { tier: 'diamond', mapId: 'suzuka', car: 'f1-ferrari' },
];
const CARS = 2, dt = 1 / 60, EVERY = 3; // 60Hz 물리 · 3걸음마다 = 20Hz
const r2 = (x: number) => Math.round(x * 100) / 100 + 0;
const out: { tier: string; mapId: string; car: string; cars: number[][][] }[] = [];
for (const run of RUNS) {
  const physics = await PhysicsWorld.create(dt);
  const layout = layoutForId(run.mapId);
  const track = new ProceduralTrack(physics, layout, { treesPerKm: 0 });
  const car = findCar(run.car);
  const path = racingLineFor(track);
  const line = new RacingLine(path, car.physics, { heights: track.heightsFor(path) });
  const racers: Racer[] = [];
  for (let slot = 0; slot < CARS; slot++) {
    const v = new Vehicle(physics, car.physics, car.createVisual(), track.gridPose(slot), car.gearbox);
    v.physics.aeroInAir = track.elevated;
    const ai = new AIDriver(v, line, track, { pace: 0.97 - slot * 0.03, lane: slot ? 1 : -1, aggression: 0.5 });
    racers.push({ name: `CAR${slot + 1}`, vehicle: v, ai, isPlayer: slot === 0, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color: 0 });
  }
  const race = new RaceManager(track, racers, 1);
  const vehicles = racers.map((r) => r.vehicle);
  const HOLD = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
  const trace: number[][][] = racers.map(() => []);
  let step = 0;
  while (race.time < 600 && !racers.every((r) => r.finished)) {
    for (const r of racers) r.vehicle.fixedUpdate(race.frozen ? HOLD : r.ai!.update(dt, vehicles), dt);
    physics.step();
    for (const v of vehicles) v.snapshot();
    for (const r of racers) {
      const v = r.vehicle;
      if ((v.isFlipped() && v.physics.speed < 3) || track.isOutOfBounds(v.position) || r.ai!.unstuckCount >= 3) {
        v.teleport(track.getResetPose(v.position)); r.ai!.resetState(); r.ai!.unstuckCount = 0; race.resync(r);
      }
    }
    race.update(dt);
    if (race.state !== 'countdown' && step++ % EVERY === 0)
      racers.forEach((r, i) => {
        if (r.finished && trace[i].length && trace[i][trace[i].length - 1][0] > r.finishTime * 1000 + 3000) return;
        const p = r.vehicle.position, lv = r.vehicle.physics.body.linvel();
        trace[i].push([Math.round(race.time * 1000), r2(p.x), r2(p.y), r2(p.z), r2(lv.x), r2(lv.z)]);
      });
  }
  out.push({ ...run, cars: trace });
  console.error(JSON.stringify({ map: run.mapId, finished: racers.filter((r) => r.finished).length, times: racers.map((r) => +r.finishTime.toFixed(1)), samples: trace.map((t) => t.length) }));
}
console.log(JSON.stringify({ _doc: 'tests/racing/netTrace.ts 가 만든 AI 실제 주행 위치 (20Hz, [경기 ms, x, y, z, vx, vz]). RacingRoomTraceTest 가 재생.', runs: out }));
