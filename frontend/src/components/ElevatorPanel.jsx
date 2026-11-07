import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import { localizeFloorNote, localizePlace } from '../i18n/content.js';

// 주거 건물 엘리베이터 버튼판: 층 버튼(위층이 위) · 지금 층 표시 · 닫기
//  클릭 또는 숫자키(1~9)·방향키+Enter·Esc (10층 넘게는 클릭 · 방향키) (키는 engine.js 가 받음 → 화면에 고른 층 테두리)
export default function ElevatorPanel({ engine }) {
  const { t, language } = useI18n();
  const el = useUi((s) => s.elevator);
  if (!el) return null;
  const name = localizePlace({ name: el.name, id: el.name }, language).name;
  return (
    <div id="elevatorPanel" className="panel" role="dialog" aria-label={t('elevatorAria', { name })}>
      <h2>{name}</h2>
      <p className="elevator-now">{t('elevatorNow')} <b>{t('elevatorFloor', { floor: el.current })}</b> · {t('elevatorPick')}</p>
      <div className="elevator-buttons">
        {el.floors.map((f) => (
          <button key={f.floor} type="button" className={`elevator-btn${f.floor === el.current ? ' here' : ''}${f.floor === el.sel ? ' sel' : ''}`}
            disabled={f.floor === el.current} aria-current={f.floor === el.current ? 'true' : undefined} onClick={() => engine.pickFloor(f.floor)}>
            <b>{f.floor}</b><small>{localizeFloorNote(f.note, language)}</small>
          </button>
        ))}
      </div>
      <p className="elevator-keys">{t('elevatorKeys')}</p>
      <div className="btn-row"><button type="button" className="btn" onClick={() => engine.closeElevator()}>{t('elevatorClose')}</button></div>
    </div>
  );
}
