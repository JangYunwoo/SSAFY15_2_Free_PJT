import { market } from '../../game/market.js';
import { rewardVehicleName, rewardVehicleThumbnail } from '../../game/racingF1.js';
import { useI18n } from '../../i18n.js';

// 내가 가진 차: 꾸밀 수 있는 절차형 차와 잠긴 GLB 차(🔒) · 지금 타는 차 표시
export default function VehicleList({ vehicles, selectedId, equippedId, onSelect, onGrant, granting }) {
  const { t } = useI18n();
  if (!vehicles) return <p className="garage-note">{t('vehicleListLoading')}</p>;
  const hasProcedural = vehicles.some((v) => v.appearanceKind === 'PROCEDURAL');
  return (
    <div className="vc-vehicles">
      {vehicles.map((v) => {
        const locked = v.customizable === false || v.appearanceKind !== 'PROCEDURAL';
        const thumbnail = rewardVehicleThumbnail(v);
        return (
          <button key={v.assetId} type="button" disabled={locked} title={locked ? t('vehicleListLockedTitle') : ''}
            className={`vc-vehicle${v.assetId === selectedId ? ' sel' : ''}${locked ? ' locked' : ''}`} onClick={() => onSelect(v)}>
            {thumbnail ? <img src={thumbnail} alt="" /> : <span className="garage-noimg">{locked ? '🚗' : '🚙'}</span>}
            <b>{locked && '🔒 '}{rewardVehicleName(v) || market.carName(v.assetId) || (v.appearanceKind === 'PROCEDURAL' ? t('vehicleListDefaultCar') : v.vehicleTemplate?.code || t('vehicleListMyCar'))}</b>
            {v.assetId === equippedId && <em>{t('vehicleListEquipped')}</em>}
            {!locked && v.activeCustomizationId && <small>{t('vehicleListCustomized')}</small>}
          </button>
        );
      })}
      {!hasProcedural && (
        <div className="vc-grant">
          <p className="garage-note">{t('vehicleListNone')}</p>
          <button type="button" className="btn green" disabled={granting} onClick={onGrant}>{t(granting ? 'vehicleListGranting' : 'vehicleListGrant')}</button>
        </div>
      )}
    </div>
  );
}
