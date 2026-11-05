import { BGM_TRACKS, BGM_CREDIT } from '../game/bgmTracks.js';
import { useI18n } from '../i18n.js';

/** 곡 id → 쓰는 곳 번역 키. 한국어 값은 bgmTracks.js 의 place 와 같다 (테스트가 지킴) */
export const CREDIT_PLACE_KEYS = Object.freeze({
  town: 'creditsPlaceTown', lounge: 'creditsPlaceLounge', island: 'creditsPlaceIsland', casino: 'creditsPlaceCasino', driving: 'creditsPlaceDriving', tutorial: 'creditsPlaceTutorial',
});

// 🎵 크레딧: 배경음악 출처 표기 (CC BY 4.0) · 폰 크레딧 앱 · 시작 화면 크레딧이 같이 씀 (CREDITS.md 와 같은 내용)
export default function Credits() {
  const { language, t } = useI18n();
  return (
    <ul className="credits-list" aria-label={t('creditsAria')}>
      {BGM_TRACKS.map((track) => (
        <li key={track.id} className="phone-credit">
          "{track.title}" {BGM_CREDIT.author} (<a href={BGM_CREDIT.siteUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.site}</a>)
          <br />{BGM_CREDIT.license}
          <br /><a href={BGM_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.licenseUrl}</a>
          <br /><small>{CREDIT_PLACE_KEYS[track.id] ? t(CREDIT_PLACE_KEYS[track.id]) : language === 'en' ? '' : track.place}</small>
        </li>
      ))}
    </ul>
  );
}
