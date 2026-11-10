import { BGM_TRACKS, BGM_CREDIT } from '../game/bgmTracks.js';
import { useI18n } from '../i18n.js';

// 🎵 크레딧: 배경음악 출처 표기 (CC BY 4.0) · 폰 크레딧 앱 · 시작 화면 크레딧이 같이 씀 (CREDITS.md 와 같은 내용)
export default function Credits() {
  const { t } = useI18n();
  return (
    <ul className="credits-list" aria-label={t('creditsBgmAria')}>
      {BGM_TRACKS.map((track) => (
        <li key={track.id} className="phone-credit">
          "{track.title}" {BGM_CREDIT.author} (<a href={BGM_CREDIT.siteUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.site}</a>)
          <br />{BGM_CREDIT.license}
          <br /><a href={BGM_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.licenseUrl}</a>
          <br /><small>{track.placeKey ? t(track.placeKey) : track.place}</small>
        </li>
      ))}
    </ul>
  );
}
