import { useUi } from '../game/ui.js';
import { SEAT_NAMES } from '../game/rideAlong.js';

// 🚗 친구 차 같이 타기 (game/rideAlong.js)
//  운전자: 타고 싶다는 · 운전해 보고 싶다는 요청 카드(Y 수락 · N 거절, 15초) · 탄 친구들(차 3 · 그린 탈것 1자리, 서버가 정함) + 모두 내려 주기
//  동승자: 누구 차 어느 자리(서버가 정한 좌석)에 타고 있는지 + 내리기 · 운전 바꿔 달라고 하기(R, 주인 차) · 넘겨준 주인은 돌려받기(R)
//  넘겨받은 사람: 누구 차를 운전 중인지 (모두 내려 주기 없음 — 내리면 주인 차를 그 자리에 세움, 14번 T2)
//  요청 보낸 사람: 기다리는 중 + 취소
//  운전자 연결이 끊겨 차가 멈춤(ride.hold) · 내 연결을 다시 잇는 중(확인 대기)이면 그 안내 (14번 T3)
export default function CarRidePanel({ engine }) {
  const v = useUi((s) => s.carRide);
  const ride = engine?.ride;
  if (!v || !ride) return null;
  return (
    <div className="car-ride" id="carRide">
      {v.req && (
        <div className="car-ride-req panel" role="alertdialog" aria-label={`${v.req.name}님의 ${v.req.kind === 'swap' ? '운전 바꾸기' : '동승'} 요청`} key={v.req.req}>
          <b>{v.req.kind === 'swap' ? `🔑 ${v.req.name}님이 내 차를 운전해 보고 싶어 해요` : `🚗 ${v.req.name}님이 타고 싶어 해요`}</b>
          <div className="btn-row">
            <button type="button" className="btn small green" onClick={() => ride.answer(true)}>수락 (Y)</button>
            <button type="button" className="btn small" onClick={() => ride.answer(false)}>거절 (N)</button>
          </div>
          <i className="car-ride-timer" style={{ animationDuration: `${v.req.ttl || 15}s` }} aria-hidden="true" />
        </div>
      )}
      {v.driver && (
        <div className="pill car-ride-pill">{v.waiting ? `🔌 연결을 다시 잇는 중… (${v.driverName}님 차)`
          : v.hold ? `⏸ ${v.driverName}님 연결을 기다리는 중…`
          : v.canBack ? `🔑 ${v.driverName}님이 내 차를 운전하는 중`
          : `🚗 ${v.driverName}님 차${v.seat ? ` ${SEAT_NAMES[v.seat] ?? ''}` : ''}에 타는 중`}
          {v.canBack && <button type="button" className="btn small green" onClick={() => ride.swap()}>돌려받기 (R)</button>}
          {v.canSwap && <button type="button" className="btn small" onClick={() => ride.swap()}>운전 바꾸기 (R)</button>}
          {v.swapping && <span> · 🙋 운전 바꾸기 물어보는 중…</span>}
          <button type="button" className="btn small" onClick={() => ride.leave()}>내리기 (E)</button>
        </div>
      )}
      {v.lent && !v.driver && (
        <div className="pill car-ride-pill">🔑 {v.lent}님 차를 운전하는 중{v.riders.length > 0 ? ` · 👥 ${v.riderNames.join(', ')}` : ''}</div>
      )}
      {!v.lent && v.riders.length > 0 && (
        <div className="pill car-ride-pill">👥 {v.riderNames.join(', ')}님이 같이 타고 있어요{v.riders.length > 1 ? ` (${v.riders.length}명)` : ''}
          <button type="button" className="btn small" onClick={() => ride.leave()}>{v.riders.length > 1 ? '모두 내려 주기' : '내려 주기'}</button>
        </div>
      )}
      {v.asking && !v.driver && (
        <div className="pill car-ride-pill">🙋 {v.asking}님에게 물어보는 중…
          <button type="button" className="btn small" onClick={() => ride.cancel()}>취소</button>
        </div>
      )}
    </div>
  );
}
