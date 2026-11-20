// ============================================================
//  친구 차 같이 타기 (docs/designs/car-ride-along.md 1단계: 동승)
//  - 운전 중인 친구 차 옆(4m)에서 E → "타도 돼?" 요청 → 운전자가 Y(수락) · N(거절)
//  - 타면 내 주민은 숨고 친구 차를 따라감 (위치는 서버가 친구 차 자리로 정함). E 로 내림
//  - 좌석: 차 3 · 그린 탈것 1 (동승자 수). 좌석 번호(1 조수석 · 2 뒤 왼쪽 · 3 뒤 오른쪽)는 서버가 정해 ride.seats 로 알림 (14번 T1)
//    꽉 차면 ride.denied{full}. 예전 서버(seats 없음)면 모두 1번(조수석)
//  - 운전자는 "모두 내려 주기" 가능. 운전자가 차에서 내리거나 차를 넣거나 섬을 떠나면 전부 내림 (서버가 알림)
//  - 짧은 끊김 (14번 T3): 3초 넘게 못 붙어도(net.js reset) 동승을 지우지 않고 "확인 대기"(suspend) → 다시 붙은 welcome.ride 로 결정
//    (있으면 같은 차 · 같은 좌석, null 이면 그때 내림). 서버 유예 20초 + 여유 5초 안에 welcome 이 안 오면 화면만 내림.
//    운전자가 끊기면 서버가 ride.hold 로 알림 (차 멈춤, E 로 내릴 수 있음, 돌아오면 in:0)
//  - 운전 바꾸기 (2단계 · 14번 T2): 주인 차의 동승자가 R → 주인에게 "운전해 봐도 돼?" (ride.req kind:'swap') → 수락하면
//    서버가 ride.car 로 그 차를 내게 넘김 (나는 운전석, 주인은 내 좌석으로). 주인은 R 로 수락 없이 돌려받음(swap.back).
//    넘겨받은 사람은 "모두 내려 주기"를 못 씀 (not-owner) — 차에서 내리면 주인 차가 그 자리에 서고 모두 내림.
//    끝날 때 넘겨받았던 사람은 ride.own (내 차로), 주인은 ride.car (그 자리에서 이어서 운전 · park 면 세워 둠)
//  보내는 것: ride.ask { to } · ride.cancel · ride.answer { req, ok } · ride.leave · swap.ask · swap.back  (좌석 · 위치는 보내지 않음)
//  받는 것:   ride { driver, riders[], seats?{id:좌석}, owner? } · ride.req { req, kind, from, name, ttl } · ride.req.gone { req } · ride.denied { reason }
//             ride.hold { driver, until, in } · welcome.ride { driver, seat, riders[], seats } | null (옛 서버는 칸 없음)
//             ride.car { v, x, z, h, park } · ride.own { v, car }
// ============================================================
import { ui, toast } from './ui.js';
import { CAR_SCALE } from './car.js';
import { vehicleCamYaw } from './vehicleCamera.js';

export const ASK_NEAR = 4;       // m: 이 안에 친구 차가 있으면 "타기" 프롬프트
const LEAVE_GUARD_MS = 500;      // 타자마자 E 연타로 바로 내리지 않게
export const RESUME_WAIT_MS = 25000; // 끊긴 뒤 동승 "확인 대기" 최대 (서버 유예 20초 + 여유 5초)
export const RIDE_LOST_TEXT = { long: '연결이 오래 끊겨서 차에서 내렸어요', moved: '서버가 바뀌어서 차에서 내렸어요' };

const DENIED = {
  guest: '로그인한 주민끼리만 같이 탈 수 있어요',
  'not-friend': '친구끼리만 같이 탈 수 있어요',
  far: '차에 조금 더 가까이 가서 요청해 주세요',
  busy: '지금은 탈 수 없어요. 잠시 뒤에 다시 해 주세요',
  declined: '{name}님이 이번에는 거절했어요',
  expired: '{name}님이 대답하지 않았어요',
  'no-car': '{name}님이 지금 운전 중이 아니에요',
  drawn: '그린 탈것에는 아직 같이 탈 수 없어요', // 예전 서버 호환 (지금 서버는 그린 탈것도 같이 태운다)
  cooldown: '거절이 이어져서 잠시 뒤에 다시 요청할 수 있어요',
  gone: '{name}님이 자리를 떠났어요',
  full: '자리가 꽉 찼어요',
  'not-owner': '주인이 운전하는 차에서만 운전을 바꿀 수 있어요',
};
// 운전 바꾸기 요청이 막혔을 때 (같은 사유라도 뜻이 다른 것만)
const SWAP_DENIED = {
  busy: '지금은 운전을 바꿀 수 없어요. 잠시 뒤에 다시 해 주세요',
  drawn: '그린 탈것은 운전을 넘길 수 없어요',
  declined: '{name}님이 이번에는 운전을 넘기지 않았어요',
  'no-car': '{name}님이 지금 운전 중이 아니에요',
};
export const deniedText = (reason, name = '친구', swap = false) =>
  ((swap && SWAP_DENIED[reason]) || DENIED[reason] || DENIED.busy).replace('{name}', name);

// 대화 중인 AI 주민이 나를 태우러 온 차 (ride_agent_driver 동행이 진행 중일 때만): 그 주민 id 를 담은 Set, 아니면 null
export function conversationRideIds(conversation) {
  const it = conversation?.interaction;
  return conversation?.publicId && it?.mode === 'ride_agent_driver' && it.state === 'ACTIVE' ? new Set([conversation.publicId]) : null;
}

// 걷는 나(me) 옆 ASK_NEAR 안에서, 친구(friends: 닉네임 Set)가 운전 중인 차 중 가장 가까운 것 (자리가 찼는지는 서버가 full 로). 없으면 null
// residents: [{ id, name, member, place, car: { x, z, h, d } | null, riding }] · riding: 그 주민이 남의 차에 타는 중
// allowIds: 친구가 아니어도 탈 수 있는 차 (AI 주민과 대화로 "태워 줘" 한 그 AI 의 차, 주민 id) — 3묶음 7번
export function friendCarNear(residents, me, friends, allowIds = null) {
  let best = null, bestD = ASK_NEAR;
  for (const r of residents) {
    const c = r.car;
    if (!c?.d || r.place !== 'world' || r.riding || !r.member || !(friends.has(r.member) || allowIds?.has(r.id))) continue;
    const d = Math.hypot(c.x - me.x, c.z - me.z);
    if (d <= bestD) { best = { id: r.id, name: r.name, x: c.x, z: c.z }; bestD = d; }
  }
  return best;
}

// 좌석 자리 [오른쪽, 앞] (차 단위, 운전석은 가운데): 1 조수석(오른쪽) · 2 뒤 왼쪽 · 3 뒤 오른쪽
const SEAT_AT = { 1: [0.5, 0], 2: [-0.45, -0.7], 3: [0.45, -0.7] };
export const SEAT_NAMES = { 1: '조수석', 2: '뒷자리 왼쪽', 3: '뒷자리 오른쪽' };
// 동승 좌석: 차(c = { x, z, h }) 의 좌석 seat 자리 [x, z] · 좌석 높이는 차종 평균
// seats: 그 차 좌석 수 (그린 탈것 1) — 넘는 번호 · 모르는 번호(예전 서버)는 조수석
export const SEAT_Y = 0.3 * CAR_SCALE;
export function passengerSeat(c, seat = 1, seats = 3) {
  const [right, fwd] = (seat >= 1 && seat <= seats && SEAT_AT[seat]) || SEAT_AT[1];
  const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = fz, rz = -fx; // dropSpot 과 같은 방향 (-r 가 오른쪽)
  return [c.x + (-rx * right + fx * fwd) * CAR_SCALE, c.z + (-rz * right + fz * fwd) * CAR_SCALE];
}

// 차(c = { x, z, h })에서 내릴 자리 [x, z]: 오른쪽 → 왼쪽 → 뒤 → 앞 (car.js exitSpot 과 같은 순서). 다 막혔으면 차 자리
export function dropSpot(c, canWalk, size = { width: 1.5, length: 2.6 }) {
  const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = fz, rz = -fx;
  for (const [side, fwd] of [[-(size.width / 2 + 0.7), 0], [size.width / 2 + 0.7, 0], [0, -(size.length / 2 + 0.8)], [0, size.length / 2 + 0.8]]) {
    const x = c.x + (rx * side + fx * fwd) * CAR_SCALE, z = c.z + (rz * side + fz * fwd) * CAR_SCALE;
    if (canWalk(x, z)) return [x, z];
  }
  return [c.x, c.z];
}

// 동승 중 카메라 yaw: 차가 움직이면(직전 자리 prev → 지금 c 이동이 초당 0.5 넘음) 운전 때처럼 차 뒤로 천천히 따라 돎
// 남의 차 샘플엔 속도가 없어 자리 변화로 판단. 마우스로 돌리는 동안(dragging)이나 직전 자리가 없으면 그대로
export function rideCamYaw(camYaw, c, prev, dt, dragging) {
  if (!prev || !(dt > 0)) return camYaw;
  return vehicleCamYaw(camYaw, c.h, Math.hypot(c.x - prev.x, c.z - prev.z) / dt, dt, dragging);
}

// ride 알림에서 id 의 좌석 번호 (예전 서버 · 모르는 값이면 1 = 조수석)
export function seatOf(m, id) {
  const s = m?.seats?.[id];
  return Number.isInteger(s) && s >= 1 && s <= 3 ? s : 1;
}

export class RideAlong {
  // autoAccept(m): true 면 묻지 않고 태움 (시연: "같이 타자" 라고 한 동행 주민이 내 차에 타러 옴)
  constructor({ net, autoAccept = null, demoAnswer = null }) {
    this.net = net; this.autoAccept = autoAccept;
    this.demoAnswer = demoAnswer; // 시연 NPC(종빈 · 현민) 동승 카드의 수락 · 거절 (서버 API, demo: true 인 요청)
    this.friends = new Set();
    this.driving = false;
    this.clear();
  }

  clear() {
    this.driver = null; this.driverName = '';   // 내가 동승 중인 운전자
    this.seat = 0;                              // 내 좌석 번호 (서버가 정함, 1~3 · 안 타면 0)
    this.riders = []; this.riderNames = [];     // 내 차에 탄 주민들
    this.req = null;                            // 나에게 온 요청 { req, from, name, until }
    this.reqQueue = [];                         // 카드가 떠 있는 동안 온 다음 요청들 (시연: 나현 · 현민 · 종빈이 차례로 묻는다)
    this.asking = null; this.askingName = '';   // 내가 보낸 요청의 운전자
    this.boardedAt = 0;
    this.waitUntil = 0;                         // 끊긴 뒤 확인 대기 마감 (0 = 대기 아님)
    this.hold = null;                           // 운전자 접속이 끊겨 차가 멈춤 { until } (서버 ride.hold)
    this.owner = null;                          // 내가 탄 차 · 내가 모는 차의 주인 (서버 ride.owner, 옛 서버면 운전자)
    this.lent = null;                           // 남의 차를 넘겨받아 운전 중 { owner, name } (14번 T2)
    this.swapping = false;                      // 운전 바꿔 달라고 보낸 요청을 기다리는 중
    this.quiet = false;                         // 운전대가 막 넘어옴: 다음 내 차 동승자 알림은 "탔어요" 토스트 없이
    this.publish();
  }

  // 3초 넘게 못 붙음 (net.js reset 'lost'): 동승 · 내 차의 동승자 목록은 그대로 두고 확인 대기로만.
  // 대기 중 요청 · 내가 보낸 요청은 서버가 지웠으니 비움
  suspend(now = performance.now()) {
    if (!this.driver && !this.hasRiders) { this.clear(); return; }
    this.waitUntil = now + RESUME_WAIT_MS;
    this.req = null; this.reqQueue = []; this.asking = null;
    this.publish();
  }

  get waiting() { return this.waitUntil > 0; }

  // 다시 붙은 welcome 의 ride (서버가 가진 내 동승 상태)로 화면을 맞춤 → 'on' · 'off' · 'own'(넘겨받은 차를 내려놓음) · null
  // w: welcome.ride (undefined = 옛 서버라 칸이 없음 → 대기 중이었을 때만 내림) · moved: 서버(boot)가 바뀜
  restore(w, me, nameOf, { moved = false } = {}) {
    const waiting = this.waiting;
    this.waitUntil = 0;
    if (w === undefined && !waiting) { this.publish(); return null; } // 옛 서버 · 잠깐 끊김(reset 전): 지금 상태 유지
    this.hold = null; // 운전자가 아직 끊겨 있으면 서버가 welcome 다음에 ride.hold 를 다시 보냄
    const ride = w && typeof w === 'object' ? w : null;
    const riders = Array.isArray(ride?.riders) ? ride.riders : [];
    let got = null;
    if (ride && ride.driver !== me && riders.includes(me)) {
      if (this.driver !== ride.driver) {
        this.driver = ride.driver; this.driverName = nameOf(ride.driver);
        this.boardedAt = performance.now(); got = 'on';
      }
      this.seat = seatOf(ride, me);
      this.owner = ride.owner ?? ride.driver;
      this.asking = null;
    } else if (this.driver) {
      this.driver = null; this.seat = 0; got = 'off';
      toast(moved ? RIDE_LOST_TEXT.moved : waiting ? RIDE_LOST_TEXT.long : '차에서 내렸어요');
    }
    // 넘겨받은 차를 몰다가 끊김: 서버는 끊긴 순간(또는 새 화면으로 붙는 순간) 주인에게 돌려줬다 → 빌린 차를 내려놓고 내 차로
    if (this.lent) { this.lent = null; this.driving = false; this.quiet = false; got = got ?? 'own'; }
    if (!this.driver) this.owner = null;
    const mine = ride && ride.driver === me ? riders : [];
    if (mine.length && !this.driving) this.net.send({ t: 'ride.leave' }); // 끊긴 동안 내 차에서 내렸음 → 서버도 끝냄
    const had = this.hasRiders;
    this.riders = this.driving ? mine : []; this.riderNames = this.riders.map(nameOf);
    if (had && !this.hasRiders) toast(moved ? '서버가 바뀌어서 동승자가 모두 내렸어요' : '동승자가 모두 내렸어요');
    this.publish();
    return got;
  }

  get riding() { return !!this.driver; }

  // 운전 바꾸기 (14번 T2): 주인이 운전하는 차의 동승자 → 운전해 봐도 되는지 요청 · 넘겨준 주인(동승 중) → 돌려받기
  get canSwap() { return this.riding && !!this.owner && this.owner === this.driver && !this.swapping; }
  get canBack() { return this.riding && !!this.me && this.owner === this.me; }

  setFriends(names) { this.friends = new Set(names.filter(Boolean)); }

  // 운전자 하차는 서버의 다음 move/ride 알림을 기다리지 않고 끝낸다.
  // 넘겨받은 차(lent)는 ride.leave 를 못 쓴다 (서버 not-owner) — 내린 move 로 서버가 주인 차를 세우고 ride.own 을 보냄
  setDriving(driving) {
    const wasDriving = this.driving;
    this.driving = driving;
    if (driving) return;
    // 수락 직후라 아직 riders가 비어 있어도 서버의 탑승을 끝내야 한다.
    if ((wasDriving || this.hasRiders) && !this.lent) this.net.send({ t: 'ride.leave' });
    for (const r of [this.req, ...this.reqQueue]) if (r) this.reply(r, false);
    this.riders = []; this.riderNames = []; this.req = null; this.reqQueue = [];
    this.publish();
  }

  ask(target) {
    if (this.asking || this.riding) return;
    this.asking = target.id; this.askingName = target.name;
    this.net.send({ t: 'ride.ask', to: target.id });
    toast(`${target.name}님에게 타도 되는지 물어봤어요`);
    this.publish();
  }

  // R: 동승 중 — 넘겨준 주인이면 돌려받기, 주인 차면 운전해 봐도 되는지 묻기. 한 일 'back' · 'ask' · null
  swap() {
    if (this.canBack) { this.net.send({ t: 'swap.back' }); return 'back'; }
    if (!this.canSwap) {
      if (this.riding && !this.swapping) toast('주인이 운전하는 차에서만 운전을 바꿀 수 있어요');
      return null;
    }
    this.swapping = true;
    this.net.send({ t: 'swap.ask' });
    toast(`${this.driverName}님에게 운전해 봐도 되는지 물어봤어요`);
    this.publish();
    return 'ask';
  }

  cancel() {
    if (!this.asking) return;
    this.net.send({ t: 'ride.cancel' });
    this.asking = null;
    this.publish();
  }

  answer(ok) {
    if (!this.req) return;
    this.reply(this.req, ok);
    this.nextReq();
    this.publish();
  }
  reply(r, ok) {
    if (r.demo) this.demoAnswer?.(r, ok);
    else this.net.send({ t: 'ride.answer', req: r.req, ok });
  }
  /** 요청 카드: 떠 있는 카드가 있으면 차례를 기다린다 (보이기 시작할 때부터 ttl) */
  offer(r) {
    if (this.req) this.reqQueue.push(r);
    else this.req = { ...r, until: performance.now() + (r.ttl || 15) * 1000 };
  }
  nextReq() {
    const next = this.reqQueue.shift();
    this.req = next ? { ...next, until: performance.now() + (next.ttl || 15) * 1000 } : null;
  }
  /** 시연 NPC 종빈 · 현민의 동승 요청 (서버 demo-ride 알림): 다른 요청과 같은 카드 · Y/N */
  demoOffer(m) {
    if (!this.driving || this.lent || !m?.code) return;
    if (this.req?.req === `demo:${m.code}` || this.reqQueue.some(r => r.req === `demo:${m.code}`)) return;
    this.offer({ req: `demo:${m.code}`, kind: 'ride', from: m.id, name: m.name, ttl: m.ttl || 15, demo: true, code: m.code });
    this.publish();
  }

  get hasRiders() { return this.riders.length > 0; }

  // 동승자: 내리기 · 운전자: 모두 내려 주기 (넘겨받은 차는 못 함 — 차에서 내리면 주인 차를 세움)
  leave() {
    if (this.lent && !this.riding) { toast('빌린 차예요. 차에서 내리면 그 자리에 세워 두고 모두 내려요'); return; }
    if (this.riding && performance.now() - this.boardedAt < LEAVE_GUARD_MS) return;
    if (this.riding || this.hasRiders) this.net.send({ t: 'ride.leave' });
  }

  // 서버 메시지 → 'on'(내가 탐) · 'off'(내가 내림) · 'handed'(내 차를 넘겨주고 동승자가 됨) ·
  //   'car'(ride.car: 이 차를 이 자리에 — m 을 보고 운전 · 세움) · 'own'(ride.own: 빌린 차를 내려놓고 내 차로) · null.
  // nameOf(id): 주민 이름
  receive(m, me, nameOf) {
    let got = null;
    this.me = me;
    if (m.t === 'ride') {
      const riders = Array.isArray(m.riders) ? m.riders : [];
      if (riders.includes(me)) {
        if (this.driver !== m.driver) {
          const before = this.driver;
          this.driver = m.driver; this.driverName = nameOf(m.driver);
          this.boardedAt = performance.now(); got = 'on';
          if (this.driving) { // 내 차를 넘겨줌 (swap): 내 차는 이제 넘겨받은 사람이 몬다
            this.driving = false; this.riders = []; this.riderNames = []; this.req = null; this.reqQueue = []; got = 'handed';
            toast(`🔑 ${this.driverName}님이 내 차를 운전해요. R 로 언제든 돌려받을 수 있어요`);
          } else if (before && m.owner && m.owner !== m.driver) toast(`🔑 ${this.driverName}님이 운전대를 잡았어요`);
          else if (before && m.owner) toast(`🚗 ${this.driverName}님이 다시 운전해요`);
          else toast(`🚗 ${this.driverName}님 차에 탔어요! E를 누르면 내려요`);
        }
        this.seat = seatOf(m, me);
        this.owner = m.owner ?? m.driver;
        this.asking = null;
      } else if (this.driver && m.driver === this.driver) {
        this.driver = null; this.seat = 0; this.hold = null; this.owner = null; this.swapping = false; got = 'off';
        toast('차에서 내렸어요');
      }
      if (m.driver === me) {
        // 하차 전에 전송된 탑승 알림이 뒤늦게 와도 동승 UI를 되살리지 않는다.
        if (!this.driving && riders.length && !this.lent) this.net.send({ t: 'ride.leave' });
        const before = this.riders;
        this.riders = this.driving ? riders : []; this.riderNames = this.riders.map(nameOf);
        const on = this.riders.filter((id) => !before.includes(id)), off = before.filter((id) => !this.riders.includes(id));
        if (this.quiet) this.quiet = false; // 운전대가 막 넘어옴: 같이 탄 사람들은 그대로라 "탔어요" 를 다시 띄우지 않음
        else if (on.length) toast(`👥 ${on.map(nameOf).join(', ')}님이 탔어요`);
        else if (off.length) toast(this.hasRiders ? '동승자가 내렸어요' : '동승자가 모두 내렸어요');
      }
    } else if (m.t === 'ride.car') {
      // 운전대가 나에게: 주인 차를 넘겨받음(swap — 내가 탄 차의 주인이 남) · 내 차를 돌려받음(returnCar — 주인이 나)
      const lent = this.riding && this.owner && this.owner !== me ? { owner: this.owner, name: nameOf(this.owner) } : null;
      this.driver = null; this.seat = 0; this.hold = null; this.swapping = false; this.asking = null;
      this.lent = lent; this.owner = lent ? lent.owner : me; this.quiet = true;
      got = 'car';
      if (lent) toast(`🔑 ${lent.name}님 차를 운전해요! 내리면 그 자리에 세워 두고 모두 내려요`);
      else toast(m.park ? '🔑 내 차를 돌려받았어요. 차는 그 자리에 세워 뒀어요' : '🔑 내 차를 돌려받았어요. 이어서 운전해요');
    } else if (m.t === 'ride.own') {
      const name = this.lent?.name ?? '친구';
      this.lent = null; this.driving = false; this.riders = []; this.riderNames = []; this.req = null; this.reqQueue = []; this.quiet = false;
      got = 'own';
      toast(`🔑 ${name}님에게 차를 돌려줬어요`);
    } else if (m.t === 'ride.hold') {
      if (this.driver && m.driver === this.driver) {
        const was = !!this.hold;
        this.hold = m.in > 0 ? { until: performance.now() + m.in } : null;
        if (this.hold && !was) toast(`${this.driverName}님 연결이 끊겨 차가 멈췄어요. 기다리거나 E 로 내릴 수 있어요`);
        else if (!this.hold && was) toast(`${this.driverName}님이 다시 연결됐어요`);
      }
    } else if (m.t === 'ride.req') {
      if (this.driving && !this.lent && m.kind !== 'swap' && this.autoAccept?.(m)) { this.net.send({ t: 'ride.answer', req: m.req, ok: true }); toast(`${m.name || nameOf(m.from)}님이 내 차에 타요`); }
      else if (this.driving && !this.lent) this.offer({ req: m.req, kind: m.kind === 'swap' ? 'swap' : 'ride', from: m.from, name: m.name || nameOf(m.from), ttl: m.ttl });
      else this.net.send({ t: 'ride.answer', req: m.req, ok: false });
    } else if (m.t === 'ride.req.gone') {
      if (this.req?.req === m.req) this.nextReq();
      else this.reqQueue = this.reqQueue.filter(r => r.req !== m.req);
    } else if (m.t === 'ride.denied') {
      toast(deniedText(m.reason, this.swapping ? this.driverName || '친구' : this.askingName || '친구', this.swapping));
      this.asking = null; this.swapping = false;
    }
    this.publish();
    return got;
  }

  // 0.1초마다 정도: 서버 알림이 늦어도 만료된 팝업은 닫음. 확인 대기가 끝나도록 못 붙으면 화면만 내림
  //  → 'off' (내가 내림) · 'own' (넘겨받은 차를 내려놓고 내 차로) · null
  tick(now = performance.now()) {
    if (this.req && now > this.req.until + 1000) { if (this.req.demo) this.reply(this.req, false); this.nextReq(); this.publish(); }
    if (this.hold && now > this.hold.until + 5000) { this.hold = null; this.publish(); } // 끝 알림(ride)을 놓쳤어도 표시는 거둠
    if (!this.waitUntil || now <= this.waitUntil) return null;
    this.waitUntil = 0; this.hold = null;
    let got = this.driver ? 'off' : null;
    if (got) toast(RIDE_LOST_TEXT.long);
    if (this.lent) { this.lent = null; got = got ?? 'own'; }
    this.driver = null; this.seat = 0; this.riders = []; this.riderNames = []; this.owner = null;
    this.publish();
    return got;
  }

  publish() {
    const v = this.driver || this.hasRiders || this.req || this.asking || this.lent
      ? { driver: this.driver, driverName: this.driverName, seat: this.seat, riders: this.riders, riderNames: this.riderNames,
          hold: !!this.hold, waiting: this.waiting, lent: this.lent?.name ?? null, canSwap: this.canSwap, canBack: this.canBack, swapping: this.swapping,
          req: this.req && { req: this.req.req, kind: this.req.kind, name: this.req.name, ttl: this.req.ttl }, asking: this.asking && this.askingName }
      : null;
    ui.set({ carRide: v });
  }
}
