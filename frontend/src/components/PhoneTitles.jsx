import { useEffect, useState } from 'react';
import { titlesApi } from '../api/titlesApi.js';
import { invalidateRacingTitles } from '../game/racingTitles.js';
import { gameSummaryLine, titleOptionLabel } from '../game/gameTitles.js';
import { sfx } from '../game/sfx.js';
import { SEASON_RULE } from '../game/gameSeasons.js';

// 마이페이지 아래: 대표 칭호 고르기 · 게임별 숙련 레벨 · 순위 · 최고 기록 · 숙련 칭호 (GET /api/v1/me/titles)
//  고른 칭호는 닉네임 아래 이름표에 보임 (관리자 칭호가 있으면 그게 먼저). 안 고르면 예전처럼 레이싱 칭호.
export function GameTitlesSection() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    titlesApi.mine().then((d) => { if (alive) setData(d); }).catch(() => { if (alive) setError('칭호를 불러오지 못했어요.'); });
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
      setError(e?.message || '대표 칭호를 바꾸지 못했어요.');
    } finally { setBusy(false); }
  };

  if (!data) return error ? <p className="phone-hint profile-error">{error}</p> : <p className="phone-hint">칭호를 불러오는 중…</p>;
  const items = data.items || [];
  const games = data.games || [];
  return (
    <>
      <h3 className="phone-sub">대표 칭호</h3>
      {items.length ? (
        <label className="phone-row title-pick">
          <span>🎖️</span>
          <select value={data.representative || ''} disabled={busy} aria-label="대표 칭호" onChange={(e) => choose(e.target.value)}>
            <option value="">고르지 않음 (레이싱 칭호)</option>
            {items.map((t) => <option key={t.code} value={t.code}>{titleOptionLabel(t)}</option>)}
          </select>
          <small>닉네임 위에 보여요</small>
        </label>
      ) : <p className="phone-hint">게임 숙련 Lv 10 · 25 · 50 이 되면 칭호를 받아요.</p>}
      <p className="phone-hint">{data.season ? `지금 S${data.season} 시즌 · ` : ''}{SEASON_RULE}</p>
      {error && <p className="phone-hint profile-error" role="status">{error}</p>}
      <h3 className="phone-sub">게임 숙련</h3>
      {games.length ? games.map((g) => {
        const s = gameSummaryLine(g);
        return (
          <div key={g.gameId} className="phone-row game-mastery">
            <span>{s.icon}</span><b>{s.name}</b><small>{s.line}</small><small className="game-mastery-steps">{s.steps}</small>
          </div>
        );
      }) : <p className="phone-hint">아직 경험치를 쌓은 게임이 없어요.</p>}
    </>
  );
}
