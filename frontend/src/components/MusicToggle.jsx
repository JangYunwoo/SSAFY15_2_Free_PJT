import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 🎵 배경음악 음량 (왼쪽 위 ☰ 메뉴 안) — 0%는 끔, 그 외는 켜짐.
export default function MusicToggle({ engine }) {
  const { t } = useI18n();
  const music = useUi((s) => s.music);
  const volume = Number.isFinite(music.volume) ? music.volume : 0.5;
  const percent = Math.round(volume * 100);
  return (
    <div className="music-control" data-keep-menu>
      <label className="music-volume">
        <span className="music-volume-icon" aria-hidden="true">🔉</span><b>{t('phoneMusicVolume')}</b><output>{percent}%</output>
        <input type="range" min="0" max="100" step="5" value={percent}
          aria-label={t('phoneMusicVolume')} onKeyDown={(event) => event.stopPropagation()}
          onChange={(event) => engine?.setMusicVolume(event.currentTarget.valueAsNumber / 100)} />
      </label>
    </div>
  );
}
