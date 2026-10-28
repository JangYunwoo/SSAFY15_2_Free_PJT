import { market } from '../../game/market.js';
import { rewardVehicleName, rewardVehicleThumbnail } from '../../game/racingF1.js';

// 내가 가진 차: 꾸밀 수 있는 절차형 차와 잠긴 GLB 차(🔒) · 지금 타는 차 표시
export default function VehicleList({ vehicles, selectedId, equippedId, onSelect, onGrant, granting }) {
  if (!vehicles) return <p className="garage-note">차 목록을 불러오는 중…</p>;
  const hasProcedural = vehicles.some((v) => v.appearanceKind === 'PROCEDURAL');
  return (
    <div className="vc-vehicles">
      {vehicles.map((v) => {
        const locked = v.customizable === false || v.appearanceKind !== 'PROCEDURAL';
        const thumbnail = rewardVehicleThumbnail(v);
        return (
          <button key={v.assetId} type="button" disabled={locked} title={locked ? 'AI 로 만든 차는 아직 꾸밀 수 없어요' : ''}
            className={`vc-vehicle${v.assetId === selectedId ? ' sel' : ''}${locked ? ' locked' : ''}`} onClick={() => onSelect(v)}>
            {thumbnail ? <img src={thumbnail} alt="" /> : <span className="garage-noimg">{locked ? '🚗' : '🚙'}</span>}
            <b>{locked && '🔒 '}{rewardVehicleName(v) || market.carName(v.assetId) || (v.appearanceKind === 'PROCEDURAL' ? '기본 차' : v.vehicleTemplate?.code || '내 차')}</b>
            {v.assetId === equippedId && <em>지금 타는 차</em>}
            {!locked && v.activeCustomizationId && <small>★ 장착한 꾸미기 있음</small>}
          </button>
        );
      })}
      {!hasProcedural && (
        <div className="vc-grant">
          <p className="garage-note">꾸밀 수 있는 기본 차가 아직 없어요. 한 번 무료로 받을 수 있어요.</p>
          <button type="button" className="btn green" disabled={granting} onClick={onGrant}>{granting ? '받는 중…' : '기본 차 받기'}</button>
        </div>
      )}
    </div>
  );
}
