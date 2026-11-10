import { useEffect, useState } from 'react';
import { titlesApi } from '../api/titlesApi.js';
import { invalidateRacingTitles } from '../game/racingTitles.js';
import { gameSummaryLine, titleOptionLabel } from '../game/gameTitles.js';
import { sfx } from '../game/sfx.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// 마이페이지 아래: 대표 칭호 고르기 · 게임별 숙련 레벨 · 순위 · 최고 기록 · 숙련 칭호 (GET /api/v1/me/titles)
//  고른 칭호는 닉네임 앞에 보임 (관리자 칭호가 있으면 그게 먼저). 안 고르면 예전처럼 레이싱 칭호.
export function GameTitlesSection() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    let alive = true;
    titlesApi.mine().then((d) => { if (alive) setData(d); }).catch(() => { if (alive) setError(t('phoneTitlesLoadFailed')); });
    return () => { alive = false; };
  }, []);

  const choose = async (code) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      setData(await titlesApi.choose(code));
      invalidateRacingTitles();
      sfx.click();
    } catch (e) {
      sfx.miss();
      setError(localizedErrorMessage(e, t, 'phoneTitlesChooseFailed'));
    } finally { setBusy(false); }
  };

  if (!data) return error ? <p className="phone-hint profile-error">{error}</p> : <p className="phone-hint">{t('phoneTitlesLoading')}</p>;
  const items = data.items || [];
  const games = data.games || [];
  return (
    <>
      <h3 className="phone-sub">{t('phoneTitlesRepresentative')}</h3>
      {items.length ? (
        <label className="phone-row title-pick">
          <span>🎖️</span>
          <select value={data.representative || ''} disabled={busy} aria-label={t('phoneTitlesRepresentative')} onChange={(e) => choose(e.target.value)}>
            <option value="">{t('phoneTitlesNone')}</option>
            {items.map((item) => <option key={item.code} value={item.code}>{titleOptionLabel(item)}</option>)}
          </select>
          <small>{t('phoneTitlesShownBeforeName')}</small>
        </label>
      ) : <p className="phone-hint">{t('phoneTitlesHowToEarn')}</p>}
      <p className="phone-hint">{data.season ? t('phoneTitlesSeasonNow', { season: data.season }) : ''}{t('rankingSeasonRule')}</p>
      {error && <p className="phone-hint profile-error" role="status">{error}</p>}
      <h3 className="phone-sub">{t('phoneTitlesMastery')}</h3>
      {games.length ? games.map((g) => {
        const s = gameSummaryLine(g);
        return (
          <div key={g.gameId} className="phone-row game-mastery">
            <span>{s.icon}</span><b>{s.name}</b><small>{s.line}</small><small className="game-mastery-steps">{s.steps}</small>
          </div>
        );
      }) : <p className="phone-hint">{t('phoneTitlesNoGames')}</p>}
    </>
  );
}
