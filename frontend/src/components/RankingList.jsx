// 랭킹 목록 (결과 창 · 랭킹 창 공통)
export default function RankingList({ list, me, online }) {
  if (list === null || list === undefined) return <p className="rank-empty">{online === 'unsupported' ? '회원용 랭킹은 아직 준비 중이에요' : online === false ? '서버에 연결하지 못해서 랭킹을 볼 수 없어요' : '불러오는 중…'}</p>;
  if (!list.length) return <p className="rank-empty">아직 기록이 없어요. 첫 번째 주인공이 되어 보세요!</p>;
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
