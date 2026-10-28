import { BGM_TRACKS, BGM_CREDIT } from '../game/bgmTracks.js';

// 🎵 크레딧: 배경음악 출처 표기 (CC BY 4.0) · 폰 크레딧 앱 · 시작 화면 크레딧이 같이 씀 (CREDITS.md 와 같은 내용)
export default function Credits() {
  return (
    <ul className="credits-list" aria-label="배경음악 출처">
      {BGM_TRACKS.map((t) => (
        <li key={t.id} className="phone-credit">
          "{t.title}" {BGM_CREDIT.author} (<a href={BGM_CREDIT.siteUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.site}</a>)
          <br />{BGM_CREDIT.license}
          <br /><a href={BGM_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{BGM_CREDIT.licenseUrl}</a>
          <br /><small>{t.place}</small>
        </li>
      ))}
    </ul>
  );
}
