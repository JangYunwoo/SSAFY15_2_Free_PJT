// 3D 모델 자리: 변환 담당 서비스가 만든 3D 모델이 들어올 곳
//  지금은 연결 전이라 그린 그림과 상태만 보여 줌 (modelUrl 이 생기면 여기에 3D 뷰어를 붙이면 됨)
//  status: idle(아직 안 바꿈) · converting(변환 중) · ready(완료) · failed(실패)
import { useI18n } from '../i18n.js';

export default function ModelSlot({ item, status = item ? 'ready' : 'idle', message, size }) {
  const { t } = useI18n();
  const style = size ? { width: size, height: size } : undefined;
  if (status === 'converting') return <div className="model-slot wait" style={style}><span className="studio-spin" />{t('modelConverting')}</div>;
  if (status === 'failed') return <div className="model-slot wait failed" style={style}>{t('modelFailed')}<small>{message || t('modelRetryLater')}</small></div>;
  if (!item) return <div className="model-slot wait" style={style}>{t('modelIdleLine1')}<br />{t('modelIdleLine2')}</div>;
  return (
    <div className="model-slot" style={style}>
      <span className="model-art" style={{ background: item.kind === 'top' ? item.base : undefined }}><img src={item.art} alt="" /></span>
      <em className="model-badge">{item.modelUrl ? t('modelReady') : t('modelPlaceholder')}</em>
      {!item.modelUrl && <small className="model-note">{t('modelNote')}</small>}
    </div>
  );
}
