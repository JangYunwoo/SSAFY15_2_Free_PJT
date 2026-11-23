import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 🎵 배경음악 켜기 · 끄기 (왼쪽 위 ☰ 메뉴 안 · Shift+M) — 폰 설정의 배경음악 스위치와 같은 상태 (ui.music)
export default function MusicToggle({ engine }) {
  const { t } = useI18n();
  const music = useUi((s) => s.music);
  const on = music.on;
  const volume = Number.isFinite(music.volume) ? music.volume : 0.5;
  const percent = Math.round(volume * 100);
  return (
    <div className="music-control" data-keep-menu>
      <button type="button" className={`pill btn-pill music-toggle${on ? ' on' : ''}`} aria-pressed={on} data-keep-menu
        aria-label={t(on ? 'musicOffAria' : 'musicOnAria')} title={t(on ? 'musicOffTitle' : 'musicOnTitle')}
        onClick={() => engine?.musicToggle()}>
        <span className={`hud-ico music-ico${on ? '' : ' off'}`} aria-hidden="true">🎵</span>{t('musicLabel')} {t(on ? 'musicOn' : 'musicOff')}
      </button>
      <label className={`music-volume${on ? '' : ' disabled'}`}>
        <span className="music-volume-icon" aria-hidden="true">🔉</span><b>{t('phoneMusicVolume')}</b><output>{percent}%</output>
        <input type="range" min="0" max="100" step="5" value={percent} disabled={!on}
          aria-label={t('phoneMusicVolume')} onKeyDown={(event) => event.stopPropagation()}
          onChange={(event) => engine?.setMusicVolume(event.currentTarget.valueAsNumber / 100)} />
      </label>
    </div>
  );
}
