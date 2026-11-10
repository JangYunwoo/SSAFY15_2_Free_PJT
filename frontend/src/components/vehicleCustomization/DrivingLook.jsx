import { useEffect, useState } from 'react';
import ChassisPreview from '../ChassisPreview.jsx';
import { buildLookModel } from '../../vehicle/lookBody.js';
import { useI18n } from '../../i18n.js';

// ============================================================
//  편집기 "주행 모습": 섬에서 타는 차와 같은 함수(lookBody.buildLookBody)로 만든 3D 차
//  - 합성은 두 면 1024×512 를 JS 로 칠하므로 편집이 멈춘 뒤(0.3 초) 한 번만 다시 만든다
//  - 지금 차종에 안 맞는 꾸미기는 섬에서처럼 색만 보인다 (스티커 없이)
// ============================================================
export default function DrivingLook({ template, doc, uploads, grade = 'COMMON', realModel = null, fits = true, interactive = false }) {
  const { t } = useI18n();
  const [model, setModel] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setModel(buildLookModel(template, fits ? doc : { ...doc, decals: [] }, { uploads, grade, realModel }));
        setError('');
      } catch (e) { setError(e.message); }
    }, 300);
    return () => clearTimeout(t);
  }, [template, doc, uploads, grade, realModel, fits]);
  return (
    <div className="vc-drive">
      {model && <ChassisPreview model={model} height={interactive ? 260 : 200} label={t('vehicleDrivingPreview')} interactive={interactive} />}
      {error && <p className="garage-note" role="alert">{t('vehicleDrivingPreviewFailed', { error })}</p>}
      {!fits && <small className="garage-note">{t('vehicleDecalsDoNotFit')}</small>}
    </div>
  );
}
