import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 🚗 친구 차 같이 타기 (game/rideAlong.js)
//  운전자: 타고 싶다는 · 운전해 보고 싶다는 요청 카드(Y 수락 · N 거절, 15초) · 탄 친구들(차 3 · 그린 탈것 1자리, 서버가 정함) + 모두 내려 주기
//  동승자: 누구 차 어느 자리(서버가 정한 좌석)에 타고 있는지 + 내리기 · 운전 바꿔 달라고 하기(R, 주인 차) · 넘겨준 주인은 돌려받기(R)
//  넘겨받은 사람: 누구 차를 운전 중인지 (모두 내려 주기 없음 — 내리면 주인 차를 그 자리에 세움, 14번 T2)
//  요청 보낸 사람: 기다리는 중 + 취소
//  운전자 연결이 끊겨 차가 멈춤(ride.hold) · 내 연결을 다시 잇는 중(확인 대기)이면 그 안내 (14번 T3)
export default function CarRidePanel({ engine }) {
  const { t } = useI18n();
  const v = useUi((s) => s.carRide);
  const ride = engine?.ride;
  if (!v || !ride) return null;
  return (
    <div className="car-ride" id="carRide">
      {v.req && (
        <div className="car-ride-req panel" role="alertdialog" aria-label={t(v.req.kind === 'swap' ? 'vehicleRideSwapRequestAria' : 'vehicleRideJoinRequestAria', { name: v.req.name })} key={v.req.req}>
          <b>{t(v.req.kind === 'swap' ? 'vehicleRideSwapRequest' : 'vehicleRideJoinRequest', { name: v.req.name })}</b>
          <div className="btn-row">
            <button type="button" className="btn small green" onClick={() => ride.answer(true)}>{t('vehicleRideAccept')}</button>
            <button type="button" className="btn small" onClick={() => ride.answer(false)}>{t('vehicleRideReject')}</button>
          </div>
          <i className="car-ride-timer" style={{ animationDuration: `${v.req.ttl || 15}s` }} aria-hidden="true" />
        </div>
      )}
      {v.driver && (
        <div className="pill car-ride-pill">{v.waiting ? t('vehicleRideReconnecting', { name: v.driverName })
          : v.hold ? t('vehicleRideWaitingDriver', { name: v.driverName })
          : v.canBack ? t('vehicleRideDrivingMine', { name: v.driverName })
          : t('vehicleRidePassenger', { name: v.driverName, seat: v.seat ? t(`vehicleSeat${v.seat}`) : '' })}
          {v.canBack && <button type="button" className="btn small green" onClick={() => ride.swap()}>{t('vehicleRideTakeBack')}</button>}
          {v.canSwap && <button type="button" className="btn small" onClick={() => ride.swap()}>{t('vehicleRideSwap')}</button>}
          {v.swapping && <span>{t('vehicleRideSwapPending')}</span>}
          <button type="button" className="btn small" onClick={() => ride.leave()}>{t('vehicleRideLeave')}</button>
        </div>
      )}
      {v.lent && !v.driver && (
        <div className="pill car-ride-pill">{t('vehicleRideDrivingLent', { name: v.lent })}{v.riders.length > 0 ? t('vehicleRideRiderNames', { names: v.riderNames.join(', ') }) : ''}</div>
      )}
      {!v.lent && v.riders.length > 0 && (
        <div className="pill car-ride-pill">{t('vehicleRideTogether', { names: v.riderNames.join(', '), count: v.riders.length > 1 ? t('vehicleRideCount', { count: v.riders.length }) : '' })}
          <button type="button" className="btn small" onClick={() => ride.leave()}>{t(v.riders.length > 1 ? 'vehicleRideDropAll' : 'vehicleRideDropOne')}</button>
        </div>
      )}
      {v.asking && !v.driver && (
        <div className="pill car-ride-pill">{t('vehicleRideAsking', { name: v.asking })}
          <button type="button" className="btn small" onClick={() => ride.cancel()}>{t('vehicleRideCancel')}</button>
        </div>
      )}
    </div>
  );
}
