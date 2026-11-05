import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 🎵 배경음악 켜기 · 끄기 (왼쪽 위 보이스 버튼 아래 · Shift+M) — 폰 설정의 배경음악 스위치와 같은 상태 (ui.music)
export default function MusicToggle({ engine }) {
  const { t } = useI18n();
  const on = useUi((s) => s.music.on);
  return (
    <button type="button" className={`pill btn-pill music-toggle${on ? ' on' : ''}`} aria-pressed={on}
      aria-label={t(on ? 'musicOffAria' : 'musicOnAria')} title={t(on ? 'musicOffTitle' : 'musicOnTitle')}
      onClick={() => engine?.musicToggle()}>
      <span className={`hud-ico music-ico${on ? '' : ' off'}`} aria-hidden="true">🎵</span>{t(on ? 'musicIsOn' : 'musicIsOff')}
    </button>
  );
}
