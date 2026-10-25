// 1025 #4 AI 주행 자연스러움 측정 (docs/racing/ai-natural-driving.md): 티어별 실제 차 · 맵에서 AI 만 N대 달려
// 조향 떨림 · 브레이크 톡톡 · 줄 바꾸기 출발 · 차간 거리 · 닿음 · 벽 · 밖 · 실수 · 랩타임을 숫자로 (뜻은 문서 "측정 방법"). scripts/racing-ai-natural.mjs 가 번들해서 실행.
//   npm run racing:ai-natural  ·  RUNS=silver:seoul-cityhall-short,diamond:monza CARS=8 LAPS=2 (기본: 티어마다 2곳) · JSON=1 줄 출력 · DEBUG=1 닿음/밖 위치
import { PhysicsWorld } from 'racing/physics/PhysicsWorld';
import { AIDriver } from 'racing/race/AIDriver';
import { RaceManager, type Racer } from 'racing/race/RaceManager';
import { findTier, type TierId } from 'racing/tiers';
import { CARS as CAR_LIST, opponentsFor } from 'racing/vehicle/cars';
import { Vehicle } from 'racing/vehicle/Vehicle';
import { RacingLine } from 'racing/world/RacingLine';
import { racingLineFor } from 'racing/world/RacingLineOptimizer';
import { ProceduralTrack } from 'racing/world/Track';
import { layoutForId } from './trackFiles';

const dt = 1 / 60;
const N = Number(process.env.CARS ?? 8);
const LAPS = Number(process.env.LAPS ?? 2);
const RUNS = (process.env.RUNS ?? 'silver:seoul-cityhall-short,silver:seoul-namsan,gold:seoul-cityhall,gold:seoul-banpo,platinum:spielberg,platinum:budapest,diamond:monza,diamond:suzuka')
  .split(',')
  .map((s) => s.trim().split(':') as [TierId, string]);

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));

async function run(tierId: TierId, trackId: string) {
  const tier = findTier(tierId);
  const physics = await PhysicsWorld.create(dt);
  const layout = layoutForId(trackId);
  const track = new ProceduralTrack(physics, layout, { treesPerKm: 0 });
  const path = layout.minTimeLine ?? racingLineFor(track);
  const base = CAR_LIST.find((c) => c.spec.body === tier.body && c.cls === tier.cls)!;
  const defs = [base, ...opponentsFor(base, N - 1)];
  const racers: Racer[] = [];
  for (let slot = 0; slot < N; slot++) {
    const def = defs[slot];
    const line = new RacingLine(path, def.physics, { heights: track.heightsFor(path) });
    const v = new Vehicle(physics, def.physics, def.createVisual(), track.gridPose(slot), def.gearbox);
    v.physics.aeroInAir = track.elevated;
    // RacingSession 과 같은 프로필 공식
    const r = Math.sin(slot * 12.9898) * 43758.5453, rand = r - Math.floor(r);
    const ai = new AIDriver(v, line, track, { pace: 0.97 - (slot / N) * 0.07 + (rand - 0.5) * 0.04, lane: (rand - 0.5) * 2.4, aggression: rand });
    racers.push({ name: `CAR${slot + 1}`, vehicle: v, ai, isPlayer: false, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color: 0 });
  }
  const race = new RaceManager(track, racers, LAPS);
  const vehicles = racers.map((r) => r.vehicle);
  const HOLD = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
  const barrier = (track as unknown as { barrierOffset: number }).barrierOffset;
  const half = track.halfWidth;
  const st = racers.map(() => ({
    t: 0, prevIn: 0, prevAng: 0, dir: 0, ext: 0, rev: 0, rates: [] as number[],
    pedal: 0 as -1 | 0 | 1, flaps: 0, brakeOn: 0, taps: 0, brakes: 0,
    follow: 0, tail: 0, prevOff: NaN, prevVel: 0, lastRev: -1, hfRev: 0, lat: [] as number[], contact: false, contacts: 0, wall: false, walls: 0, edge: 0, km: 0,
  }));
  const limit = (track.length * LAPS) / 8 + 90;
  let t = 0;
  while (t < limit && !racers.every((r) => r.finished)) {
    racers.forEach((r) => r.vehicle.fixedUpdate(race.frozen ? HOLD : r.ai!.update(dt, vehicles), dt));
    physics.step();
    for (const v of vehicles) v.snapshot();
    if (race.state === 'racing') {
      const pos = racers.map((r) => {
        const p = r.vehicle.position;
        const i = track.nearestIndex(p);
        return { s: (i / track.getCenterline().length) * track.length, lat: track.lateral(p, i) };
      });
      racers.forEach((r, i) => {
        if (r.finished) return;
        const s = st[i], v = r.vehicle, inp = r.ai!.input, speed = v.physics.forwardSpeed;
        s.t += dt;
        s.km += Math.max(0, speed) * dt / 1000;
        // 조향: 입력 변화율, 바퀴 각 방향 뒤집힘(0.6° 넘는 흔들림만)
        s.rates.push(Math.abs(inp.steer - s.prevIn) / dt);
        s.prevIn = inp.steer;
        const ang = v.controller.commands.steerAngle;
        if (process.env.TRACE && i === 3 && s.t > 30 && s.t < 40) console.log("TR", s.t.toFixed(3), ang.toFixed(4), inp.steer.toFixed(3), speed.toFixed(1), inp.throttle.toFixed(2), inp.brake.toFixed(2));
        const d = ang - s.prevAng;
        s.prevAng = ang;
        if (Math.abs(d) > 1e-4) {
          const dir = Math.sign(d);
          if (dir !== s.dir) {
            if (s.dir !== 0 && Math.abs(ang - s.ext) > 0.01) {
              s.rev++;
              if (s.t - s.lastRev < 0.25) s.hfRev++; // 0.25초 안에 또 뒤집힘 = 떨림
              s.lastRev = s.t;
            }
            s.dir = dir;
            s.ext = ang;
          }
        }
        // 줄 바꾸기: 계획한 옆 오프셋의 변화 속도 (m/s)
        const off = (r.ai as unknown as { offset: number }).offset;
        if (Number.isFinite(s.prevOff)) {
          const vel = (off - s.prevOff) / dt;
          // 옆으로 빨라지기 시작할 때만 (줄 바꾸기 출발이 급한지). 가장자리 근처(라인이 벽 쪽으로 휠 때 오프셋 자르기) · 방향 반대로 꺾기(안전상 즉시)는 뺌
          if (Math.abs(vel) > Math.abs(s.prevVel) + 1e-6 && Math.sign(vel) !== -Math.sign(s.prevVel) && Math.abs(pos[i].lat) < half - 2.5) s.lat.push(Math.abs(vel - s.prevVel) / dt);
          s.prevVel = vel;
        }
        s.prevOff = off;
        // 페달: 가속 ↔ 브레이크 바뀜, 0.3초 안 되는 짧은 브레이크
        const pedal: -1 | 0 | 1 = inp.brake > 0.1 ? -1 : inp.throttle > 0.3 ? 1 : 0;
        if (pedal !== 0 && s.pedal !== 0 && pedal !== s.pedal) s.flaps++;
        if (pedal === -1 && s.brakeOn === 0) { s.brakeOn = s.t; s.brakes++; }
        if (pedal !== -1 && s.brakeOn > 0) { if (s.t - s.brakeOn < 0.3) s.taps++; s.brakeOn = 0; }
        if (pedal !== 0) s.pedal = pedal;
        // 차간: 같은 줄 앞차까지 시간 거리
        let gap = Infinity, touch = false, near = false;
        racers.forEach((o, j) => {
          if (j === i) return;
          let ahead = pos[j].s - pos[i].s;
          if (ahead > track.length / 2) ahead -= track.length;
          if (ahead < -track.length / 2) ahead += track.length;
          const side = Math.abs(pos[j].lat - pos[i].lat);
          // 닿음: 중심 4m · 옆 1.8m 안 (떨어짐: 5.5m · 2.4m 밖 — 붙었다 떨어졌다 한 번으로)
          const dd = Math.hypot(o.vehicle.position.x - v.position.x, o.vehicle.position.z - v.position.z);
          if (dd < 4 && side < 1.8) touch = true;
          if (dd < 5.5 && side < 2.4) near = true;
          if (side < 2.2 && ahead > 0 && ahead < 80) gap = Math.min(gap, (ahead - 5) / Math.max(speed, 3));
        });
        if (gap < 0.8) s.follow += dt;
        if (gap < 0.3) s.tail += dt;
        if (touch && !s.contact) {
          s.contacts++;
          if (process.env.DEBUG) console.log('contact', r.name, s.t.toFixed(1), Math.round(pos[i].s), speed.toFixed(0));
        }
        s.contact = touch || (s.contact && near);
        // 벽 · 바깥: 차 옆면이 방호벽 0.3m 안 / 아스팔트 밖
        const edgeOut = Math.abs(pos[i].lat) + v.physics.config.halfExtents.x;
        const atWall = edgeOut > barrier - 0.3;
        if (atWall && !s.wall) s.walls++;
        s.wall = atWall;
        if (edgeOut > half + 0.5) { if (process.env.DEBUG && Math.round(s.t * 60) % 30 === 0) console.log("edge", r.name, s.t.toFixed(1), Math.round(pos[i].s), speed.toFixed(0), pos[i].lat.toFixed(1), (r.ai as unknown as { offset: number }).offset.toFixed(1), inp.steer.toFixed(2)); s.edge += dt; }
      });
    }
    for (const r of racers) {
      const v = r.vehicle;
      if ((v.isFlipped() && v.physics.speed < 3) || track.isOutOfBounds(v.position) || r.ai!.unstuckCount >= 3) {
        v.teleport(track.getResetPose(v.position)); r.ai!.resetState(); r.ai!.unstuckCount = 0; race.resync(r);
      }
    }
    race.update(dt);
    t += dt;
  }
  physics.world.free();
  const S = race.sectors;
  const laps: number[] = [];
  for (const r of racers) {
    const ts = r.sectorTimes ?? [];
    for (let k = 1; k < LAPS; k++) if (ts[S * (k + 1) - 1] && ts[S * k - 1]) laps.push(ts[S * (k + 1) - 1] - ts[S * k - 1]);
  }
  const mins = st.reduce((a, s) => a + s.t, 0) / 60;
  const km = st.reduce((a, s) => a + s.km, 0);
  return {
    tier: tierId, track: trackId,
    fin: racers.filter((r) => r.finished).length,
    steerP99: +pct(st.flatMap((s) => s.rates), 0.99).toFixed(2),
    jitterPerKm: +(st.reduce((a, s) => a + s.hfRev, 0) / km).toFixed(1),
    revPerKm: +(st.reduce((a, s) => a + s.rev, 0) / km).toFixed(1),
    flapPerMin: +(st.reduce((a, s) => a + s.flaps, 0) / mins).toFixed(2),
    brakesPerKm: +(st.reduce((a, s) => a + s.brakes, 0) / km).toFixed(2),
    tapShare: +(st.reduce((a, s) => a + s.taps, 0) / Math.max(1, st.reduce((a, s) => a + s.brakes, 0))).toFixed(2),
    latAccP99: +pct(st.flatMap((s) => s.lat), 0.99).toFixed(2),
    follow: +(st.reduce((a, s) => a + s.follow, 0) / 60 / mins).toFixed(3),
    tail: +(st.reduce((a, s) => a + s.tail, 0) / 60 / mins).toFixed(3),
    contacts: st.reduce((a, s) => a + s.contacts, 0),
    mistakes: racers.reduce((a, r) => a + ((r.ai as unknown as { mistakes?: number }).mistakes ?? 0), 0),
    walls: st.reduce((a, s) => a + s.walls, 0),
    edgeS: +st.reduce((a, s) => a + s.edge, 0).toFixed(1),
    lapMean: +mean(laps).toFixed(2), lapSd: +sd(laps).toFixed(2), lapMin: +Math.min(...laps).toFixed(2), lapMax: +Math.max(...laps).toFixed(2),
  };
}

const rows = [];
for (const [tier, id] of RUNS) rows.push(await run(tier, id));
console.table(rows);
if (process.env.JSON) console.log(JSON.stringify(rows));
if (rows.some((r) => r.fin < N)) {
  console.error('ai-natural: 완주 못 한 차가 있음');
  process.exit(1);
}
