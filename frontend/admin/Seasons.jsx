import { useCallback, useEffect, useState } from 'react';

// ============================================================
//  레이스 시즌 (F-7): 목록 · 만들기 · 켜기 · 끝내기 (기존 /admin/race-seasons API, 감사 로그는 서버가)
// ============================================================

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';
const STATUS = { SCHEDULED: '준비', ACTIVE: '진행 중', ENDED: '끝' };

export default function Seasons({ api }) {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { api.seasons().then(setData).catch((e) => setMsg(why(e))); }, [api]);
  useEffect(load, [load]);
  const act = (label, p) => {
    if (!window.confirm(`${label} 할까요?`)) return;
    p().then(() => { setMsg(`${label} 했어요.`); load(); }).catch((e) => setMsg(why(e)));
  };
  if (!data) return <p className="muted">{msg || '불러오는 중…'}</p>;
  return (
    <section>
      <SeasonForm api={api} tracks={data.tracks} onDone={load} />
      {msg && <p className="muted">{msg}</p>}
      <table>
        <thead><tr><th>이름</th><th>코드</th><th>트랙</th><th>배지</th><th>상태</th><th>기간</th><th /></tr></thead>
        <tbody>
          {data.seasons.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td><td><code>{s.code}</code></td><td><small>{s.tracks}</small></td><td>{s.badge} · 상위 {s.rewardTop}</td>
              <td>{STATUS[s.status] || s.status}</td><td>{when(s.startedAt)} ~ {when(s.endedAt)}</td>
              <td>
                {s.status === 'SCHEDULED' && <button type="button" onClick={() => act(`'${s.name}' 켜기`, () => api.activateSeason(s.id))}>켜기</button>}
                {s.status === 'ACTIVE' && <button type="button" onClick={() => act(`'${s.name}' 끝내고 순위 확정`, () => api.endSeason(s.id))}>끝내기</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.seasons.length === 0 && <p className="muted">시즌이 없어요.</p>}
    </section>
  );
}

function SeasonForm({ api, tracks, onDone }) {
  const [f, setF] = useState({ code: '', name: '', tracks: [], badgeCode: '', badgeLabel: '', badgeEmoji: '🏁', rewardTop: '10' });
  const [msg, setMsg] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggle = (id) => setF((x) => ({ ...x, tracks: x.tracks.includes(id) ? x.tracks.filter((t) => t !== id) : [...x.tracks, id] }));
  const submit = (e) => {
    e.preventDefault();
    api.createSeason({ ...f, rewardTop: Number(f.rewardTop) || 10 })
      .then(() => { setMsg('만들었어요 (켜기 전)'); onDone(); }).catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>🏁 시즌 만들기</h3>
      <div className="row">
        <input placeholder="코드 (영소문자 · 숫자 · -)" value={f.code} onChange={set('code')} maxLength={32} />
        <input placeholder="이름 (40자)" value={f.name} onChange={set('name')} maxLength={40} />
      </div>
      <div className="row">
        <input placeholder="배지 코드" value={f.badgeCode} onChange={set('badgeCode')} maxLength={32} />
        <input placeholder="배지 이름" value={f.badgeLabel} onChange={set('badgeLabel')} maxLength={20} />
        <input placeholder="이모지" value={f.badgeEmoji} onChange={set('badgeEmoji')} maxLength={8} />
        <input type="number" min="1" placeholder="보상 상위" value={f.rewardTop} onChange={set('rewardTop')} />
      </div>
      <div className="row">{tracks.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={f.tracks.includes(t.id)} onChange={() => toggle(t.id)} /> {t.name}</label>)}</div>
      <button type="submit">만들기</button>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}
