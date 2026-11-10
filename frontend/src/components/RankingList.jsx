import { useI18n } from '../i18n.js';

// 랭킹 목록 (결과 창 · 랭킹 창 공통)
export default function RankingList({ list, me, online }) {
  const { t } = useI18n();
  if (list === null || list === undefined) return <p className="rank-empty">{online === false ? t('rankingOffline') : t('phoneLoading')}</p>;
  if (!list.length) return <p className="rank-empty">{t('rankingEmpty')}</p>;
  return (
    <ol className="rank-list">
      {list.map((r) => (
        <li key={`${r.rank}-${r.nickname}`} className={r.nickname === me ? 'me' : ''}>
          <span className={`rank-no r${r.rank}`}>{r.rank}</span><b>{r.nickname}</b><strong>{r.score.toLocaleString()}</strong>
        </li>
      ))}
    </ol>
  );
}
