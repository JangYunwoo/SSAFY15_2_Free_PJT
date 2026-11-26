// 섬 실시간(WebSocket) 부하. 실행: performance/run/k6.sh websocket-load <c5|c20|c50|c100|c150> <label>
//
// 프로토콜은 실제 코드 그대로다 (순수 WebSocket · STOMP/SockJS 아님).
//   주소      /ws/island                       backend island/IslandConfig.java
//   인증      로그인 세션 쿠키 + 허용 Origin     identity/auth/SecurityConfig.java
//   입장      {t:'hello', v:4, ...} → {t:'welcome', you, players, ...}
//   이동      바이너리 13B [2][상태][i16 x/0.02][i16 y/0.01][i16 z/0.02][yaw][u16 ts][u16 q]
//             — 0.1초마다, 자세가 바뀌었을 때만 · 안 바뀌면 2초마다 한 번 (frontend/src/game/net.js SEND_EVERY · KEEPALIVE)
//   상태      바이너리 [1] + 주민마다 (u16 번호 · u8 표시 · 바뀐 칸만 · 끝에 u16 ts)   island/IslandWire.java
//   시계      {t:'clk', c} → {t:'clk', c, now}   (왕복 시간 측정에 씀)
//   퇴장      {t:'bye'}
//
// 재는 것
//   ws_connect_ms        소켓 열기 ~ welcome 수신
//   ws_rtt_ms            clk 왕복 시간 (클라이언트→서버→클라이언트, 시계 동기화 필요 없음)
//   ws_move_latency_ms   다른 사람이 move 를 보낸 시각(ts) ~ 내가 그 state 를 받은 시각.
//                        가상 사용자가 모두 같은 PC · 같은 시계라서 잴 수 있다. 서버 tick(0.1초) 대기가 들어 있다(0~100ms + 처리).
//   ws_state_gap_ms      state 프레임 사이 간격 (움직이는 이웃이 있으면 약 100ms)
//   ws_stale_state       한 주민의 ts 가 앞에 받은 것보다 과거인 경우 (순서 역전 · 옛 위치)
//   ws_abnormal_close    우리가 닫기 전에 끊긴 접속
import { WebSocket } from 'k6/websockets';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE_URL, WS_URL, WS_ORIGIN, intEnv, numEnv } from '../lib/config.js';
import { loginAll } from '../lib/auth.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const PROFILES = {
  c5: { conns: 5, hold: 60 },
  c20: { conns: 20, hold: 90 },
  c50: { conns: 50, hold: 120 },
  c100: { conns: 100, hold: 120 },
  c150: { conns: 150, hold: 120 },
};
const NAME = __ENV.TEST_PROFILE || 'c5';
const P = PROFILES[NAME];
if (!P) throw new Error(`TEST_PROFILE 은 ${Object.keys(PROFILES).join(' | ')} 중 하나`);
const CONNS = intEnv('CONNS', P.conns);
const HOLD = intEnv('HOLD', P.hold); // 접속 유지 시간(초)
const RAMP = intEnv('RAMP', Math.min(30, Math.ceil(CONNS / 5))); // 이 시간(초)에 걸쳐 차례로 접속
const MOVING = numEnv('MOVING', 0.5); // 걷는 사람 비율 (나머지는 서 있음)
// dense = 모두 반경 40m 안 (전원이 서로 가까운 거리 = 10Hz 로 서로 받음, 가장 무거운 경우)
// spread = 섬 전체에 흩어짐 (관심 영역 덕에 일부만 받음)
const LAYOUT = __ENV.LAYOUT || 'dense';

const connectMs = new Trend('ws_connect_ms');
const rttMs = new Trend('ws_rtt_ms');
const moveLatencyMs = new Trend('ws_move_latency_ms');
const stateGapMs = new Trend('ws_state_gap_ms');
const stateFrameBytes = new Trend('ws_state_frame_bytes');
const connectOk = new Rate('ws_connect_ok');
const abnormalClose = new Counter('ws_abnormal_close');
const staleState = new Counter('ws_stale_state');
const rxBytes = new Counter('ws_rx_bytes');
const txBytes = new Counter('ws_tx_bytes');
const stateFrames = new Counter('ws_state_frames');
const movesSent = new Counter('ws_moves_sent');
const poseUpdates = new Counter('ws_pose_updates');
const byeReasons = new Counter('ws_server_bye');

export const options = {
  scenarios: {
    island: { executor: 'per-vu-iterations', vus: CONNS, iterations: 1, maxDuration: `${RAMP + HOLD + 60}s` },
  },
  thresholds: {
    ws_connect_ok: ['rate>0.99'],
    ws_abnormal_close: ['count==0'],
    ws_rtt_ms: ['p(95)<200'],
    ws_move_latency_ms: ['p(95)<300'],
  },
  summaryTrendStats,
  setupTimeout: '5m',
};

export function setup() {
  return { cookies: loginAll(CONNS) };
}

const F_POS = 1, F_Y = 2, F_YAW = 4, F_STATUS = 8, F_CAR = 16, F_TS = 128;
const clamp16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));

function encodeMove(p, ts, q) {
  const b = new DataView(new ArrayBuffer(13));
  b.setUint8(0, 2);
  b.setUint8(1, p.walking ? 1 : 0); // 0 idle · 1 walk
  b.setInt16(2, clamp16(p.x / 0.02));
  b.setInt16(4, 0);
  b.setInt16(6, clamp16(p.z / 0.02));
  b.setUint8(8, Math.round((((p.yaw % 6.283185) + 6.283185) % 6.283185) / 6.283185 * 256) & 255);
  b.setUint16(9, ts & 0xffff);
  b.setUint16(11, q & 0xffff);
  return b.buffer;
}

/** state 프레임에서 주민별 ts 만 뽑는다. 돌려주는 값 = [[번호, ts], ...], 주민 수 */
function readState(buf, out) {
  const u = new Uint8Array(buf);
  const b = new DataView(buf);
  let i = 1, count = 0;
  while (i + 3 <= u.length) {
    const sid = b.getUint16(i), f = u[i + 2];
    i += 3;
    if (f & F_POS) i += 4;
    if (f & F_Y) { i += u[i] === 255 ? 3 : 1; }
    if (f & F_YAW) i += 1;
    if (f & F_STATUS) i += 1;
    if (f & F_CAR) i += 5;
    if (f & F_TS) {
      if (i + 2 > u.length) break;
      out.push([sid, b.getUint16(i)]);
      i += 2;
    }
    count++;
  }
  return count;
}

export default function (data) {
  const idx = exec.vu.idInTest - 1;
  const cookie = data.cookies[idx % data.cookies.length];
  const walker = idx < Math.round(CONNS * MOVING);
  // 자리: dense = 6m 간격 격자로 모여 섬(반경 40m 안), spread = 섬 범위 x -150~250 · z -120~150 에 고르게
  const side = Math.ceil(Math.sqrt(CONNS));
  const home = LAYOUT === 'spread'
    ? { x: -150 + (idx % side) * (400 / side), z: -120 + Math.floor(idx / side) * (270 / side) }
    : { x: (idx % side) * Math.min(6, 56 / side), z: Math.floor(idx / side) * Math.min(6, 56 / side) };
  const pose = { x: home.x, z: home.z, yaw: 0, walking: walker };
  const startDelay = (idx / Math.max(1, CONNS)) * RAMP * 1000;

  setTimeout(() => {
    const openedAt = Date.now();
    const ws = new WebSocket(`${WS_URL}/ws/island`, null, { headers: { Cookie: cookie, Origin: WS_ORIGIN } });
    ws.binaryType = 'arraybuffer';
    let welcomed = false, closing = false, step = 0, q = 0, lastSentAt = 0, lastStateAt = 0, mySid = -1;
    let moveTimer = 0, clkTimer = 0;
    const lastTs = new Map(); // 주민 번호 → 마지막으로 본 ts
    const scratch = [];

    const stop = () => {
      closing = true;
      clearInterval(moveTimer);
      clearInterval(clkTimer);
      try { ws.send(JSON.stringify({ t: 'bye' })); } catch (_) { /* 이미 닫힘 */ }
      try { ws.close(); } catch (_) { /* 이미 닫힘 */ }
    };

    ws.onopen = () => {
      const hello = JSON.stringify({ t: 'hello', v: 4, tab: `k6-${idx}`, name: `k6-${idx}`, look: {}, x: pose.x, y: 0, z: pose.z, yaw: 0, a: 'idle', pl: 'world' });
      ws.send(hello);
      txBytes.add(hello.length);
    };

    ws.onmessage = (e) => {
      const now = Date.now();
      if (typeof e.data === 'string') {
        rxBytes.add(e.data.length);
        if (e.data.charCodeAt(0) !== 123) return;
        // 큰 메시지를 전부 파싱하지 않게 종류만 먼저 본다
        const head = e.data.slice(0, 16);
        if (head.includes('"welcome"')) {
          const m = JSON.parse(e.data);
          welcomed = true;
          connectMs.add(now - openedAt);
          connectOk.add(true);
          const me = (m.players || []).find((p) => p.id === m.you);
          if (me && Number.isInteger(me.s)) mySid = me.s;
          moveTimer = setInterval(() => {
            step++;
            if (walker) {
              // 반경 약 8m 원을 초속 약 4m 로 돈다
              pose.x = home.x + Math.sin(step / 20) * 8;
              pose.z = home.z + Math.cos(step / 20) * 8;
              pose.yaw = step / 20;
            } else if (Date.now() - lastSentAt < 2000) {
              return; // 서 있으면 2초마다 한 번만
            }
            q = (q % 0xffff) + 1;
            const t = Date.now();
            ws.send(encodeMove(pose, t, q));
            lastSentAt = t;
            movesSent.add(1);
            txBytes.add(13);
          }, 100);
          clkTimer = setInterval(() => {
            const msg = JSON.stringify({ t: 'clk', c: Date.now() });
            ws.send(msg);
            txBytes.add(msg.length);
          }, 5000);
          setTimeout(stop, HOLD * 1000);
        } else if (head.includes('"clk"')) {
          const m = JSON.parse(e.data);
          if (typeof m.c === 'number') rttMs.add(now - m.c);
        } else if (head.includes('"bye"')) {
          const m = JSON.parse(e.data);
          byeReasons.add(1, { reason: String(m.reason || 'unknown') });
        }
        return;
      }
      // 바이너리
      const u = new Uint8Array(e.data);
      rxBytes.add(u.length);
      if (u[0] !== 1) return;
      stateFrames.add(1);
      stateFrameBytes.add(u.length);
      if (lastStateAt) stateGapMs.add(now - lastStateAt);
      lastStateAt = now;
      scratch.length = 0;
      poseUpdates.add(readState(e.data, scratch));
      const nowWrapped = now & 0xffff;
      for (const [sid, ts] of scratch) {
        if (sid === mySid) continue;
        const prev = lastTs.get(sid);
        if (prev !== undefined) {
          const forward = (ts - prev) & 0xffff; // 앞으로 간 만큼 (감김 고려). 32768 이상이면 과거
          if (forward >= 0x8000) { staleState.add(1); continue; }
          if (forward === 0) continue; // 같은 move 를 다시 받음 (자세만 바뀐 경우) — 지연 계산에서 뺀다
        }
        lastTs.set(sid, ts);
        const lat = (nowWrapped - ts) & 0xffff;
        if (lat < 30000) moveLatencyMs.add(lat);
      }
    };

    ws.onerror = () => {};
    ws.onclose = () => {
      clearInterval(moveTimer);
      clearInterval(clkTimer);
      if (!welcomed) connectOk.add(false);
      else if (!closing) abnormalClose.add(1);
    };
    // 입장 응답이 15초 안에 없으면 포기
    setTimeout(() => { if (!welcomed) stop(); }, 15000);
  }, startDelay);
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'websocket-load', profile: NAME, connections: CONNS, holdSeconds: HOLD, rampSeconds: RAMP,
    movingRatio: MOVING, layout: LAYOUT, protocol: 'island binary v4', sendEveryMs: 100, baseUrl: BASE_URL,
    label: __ENV.TEST_LABEL || '', startedAt: __ENV.TEST_STARTED_AT || '',
  });
}
