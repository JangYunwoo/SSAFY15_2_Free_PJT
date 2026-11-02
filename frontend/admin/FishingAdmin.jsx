import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { FishPicture, Fish3D } from '../src/components/PhoneFishDex.jsx';
import { ACCESSES, FLAG_LABEL, GRADES, fishingAdminApi, mixSum, mixValid } from './fishingAdmin.js';

// 낚시 · 도감 관리 (7번 작업 9장): 기능 플래그 · 등급 확률(합 100 검사) · 어종 수정/비공개 · 2D·3D 나란히 보기 ·
// 계정 도감: 강제 등록(관리자 역할 계정만 · 보상 지급) · 모두 켜기(아무 계정 · 보상 없음) · 초기화(아무 계정). 모두 사유 필수 · 감사 로그. 3D 승인 · 반려는 "AI 생성" 탭.
const why = (e) => e?.message || '요청에 실패했어요';

export default function FishingAdmin() {
  const api = useMemo(() => fishingAdminApi(call, newKey), []);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [edits, setEdits] = useState({});
  const [mix, setMix] = useState({});
  const [preview, setPreview] = useState(null);
  const [tester, setTester] = useState({ playerId: '', code: 'MINNOW' });
  const [find, setFind] = useState({ q: '', list: null });
  const search = (e) => {
    e.preventDefault();
    if (!find.q.trim()) return;
    api.findPlayers(find.q).then((list) => setFind((f) => ({ ...f, list }))).catch((err) => setNotice(why(err)));
  };

  const load = useCallback(() => {
    api.overview().then((d) => {
      setData(d); setError(''); setEdits({});
      setMix(Object.fromEntries(ACCESSES.map(([a]) => [a, { ...(d.mix?.[a] || {}) }])));
    }).catch((e) => setError(why(e)));
  }, [api]);
  useEffect(load, [load]);

  const run = async (fn, done) => {
    if (reason.trim().length < 2) { setNotice('사유를 2자 이상 적어 주세요'); return; }
    try { const r = await fn(); setNotice(done(r)); load(); } catch (e) { setNotice(why(e)); }
  };
  const edit = (code, k, v) => setEdits((all) => ({ ...all, [code]: { ...all[code], [k]: v } }));

  if (error) return <section><h2>낚시 · 도감</h2><p className="error">{error}</p></section>;
  if (!data) return <section><h2>낚시 · 도감</h2><p className="muted">불러오는 중…</p></section>;
  return (
    <section>
      <div className="player-heading">
        <div><h2>낚시 · 도감</h2><small>{data.ruleVersion} · 표 {data.tableVersion}</small></div>
        <label>사유 <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="바꾸는 이유 (감사 로그)" /></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {notice && <p className="muted" role="status">{notice}</p>}
      {data.errors?.length > 0 && <p className="error">확률표 오류: {data.errors.join(' · ')}</p>}
      {data.warnings?.length > 0 && <p className="muted">⚠️ {data.warnings.join(' · ')}</p>}

      <h3>기능 플래그</h3>
      <ul className="plain">
        {Object.entries(data.flags || {}).map(([code, on]) => (
          <li key={code}>
            <label><input type="checkbox" checked={!!on}
              onChange={(e) => run(() => api.setFlag(code, e.target.checked, reason), () => `${FLAG_LABEL[code] || code} ${e.target.checked ? '켬' : '끔'}`)} />
              {' '}{FLAG_LABEL[code] || code} ({code})</label>
          </li>
        ))}
      </ul>

      <h3>등급 확률 (%, 접근 방식마다 합 100)</h3>
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th>접근</th>{GRADES.map((g) => <th key={g}>{g}</th>)}<th>합</th><th /></tr></thead>
        <tbody>{ACCESSES.map(([a, label]) => (
          <tr key={a}>
            <td>{label}</td>
            {GRADES.map((g) => <td key={g}><input type="number" step="0.1" min="0" max="100" style={{ width: 64 }} value={mix[a]?.[g] ?? ''}
              onChange={(e) => setMix((m) => ({ ...m, [a]: { ...m[a], [g]: e.target.value } }))} /></td>)}
            <td className={mixValid(mix[a]) ? '' : 'error'}>{mixSum(mix[a])}</td>
            <td><button type="button" disabled={!mixValid(mix[a])}
              onClick={() => run(() => api.updateMix(a, mix[a], reason), () => `${label} 확률 저장`)}>저장</button></td>
          </tr>
        ))}</tbody>
      </table></div>

      <h3>어종 ({data.species.length})</h3>
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th>순위</th><th>2D</th><th>code</th><th>이름</th><th>등급</th><th>기준가</th><th>가중치</th><th>공개</th><th>도감 · 잡힘</th><th /></tr></thead>
        <tbody>{data.species.map((s) => {
          const e = edits[s.code] || {};
          const changed = Object.keys(e).length > 0;
          return (
            <tr key={s.code}>
              <td>{s.rank}</td>
              <td><button type="button" className="ghost" onClick={() => setPreview(s)} title="2D · 3D 나란히 보기">
                <span style={{ display: 'inline-block', width: 64 }}><FishPicture species={{ ...s, obtained: true }} /></span></button></td>
              <td>{s.code}{s.legacy ? ' (기존)' : ''}</td>
              <td><input value={e.name ?? s.name} onChange={(ev) => edit(s.code, 'name', ev.target.value)} /></td>
              <td><select value={e.grade ?? s.grade} onChange={(ev) => edit(s.code, 'grade', ev.target.value)}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select></td>
              <td><input type="number" min="1" style={{ width: 72 }} value={e.price ?? s.price} onChange={(ev) => edit(s.code, 'price', Number(ev.target.value))} /></td>
              <td><input type="number" min="0" style={{ width: 64 }} value={e.weight ?? s.weight} onChange={(ev) => edit(s.code, 'weight', Number(ev.target.value))} /></td>
              <td><input type="checkbox" checked={e.visible ?? s.visible} onChange={(ev) => edit(s.code, 'visible', ev.target.checked)} /></td>
              <td>{s.collectors} · {s.caught}</td>
              <td><button type="button" disabled={!changed}
                onClick={() => run(() => api.updateSpecies(s.code, { ...e, reason }), (r) => `${s.code} 저장${r.warnings?.length ? ` · ⚠️ ${r.warnings.length}건` : ''}`)}>저장</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>

      {preview && (
        <div className="fish-admin-preview">
          <h3>{preview.name} — 2D · 3D 나란히 <button type="button" className="ghost" onClick={() => setPreview(null)}>닫기</button></h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <figure><FishPicture species={{ ...preview, obtained: true }} size="big" /><figcaption>2D (저장소 안 코드 실루엣 · 최종 그림 대기)</figcaption></figure>
            <figure><Fish3D code={preview.code} name={preview.name} mobile={false} /><figcaption>3D (승인본만 · 승인/반려는 AI 생성 탭)</figcaption></figure>
          </div>
          <p className="muted">{preview.sci} · {preview.traits} · 출처 {preview.sources} (확인 필요)</p>
        </div>
      )}

      <h3>계정 도감</h3>
      <form className="row" onSubmit={search}>
        <input placeholder="닉네임 또는 플레이어 id" value={find.q} onChange={(e) => setFind((f) => ({ ...f, q: e.target.value }))} />
        <button type="submit" className="ghost">찾기</button>
      </form>
      {find.list && (find.list.length === 0 ? <p className="muted">찾은 플레이어가 없어요</p> : (
        <ul className="plain">{find.list.map((p) => (
          <li key={p.id}><label><input type="radio" name="fish-dex-player" checked={tester.playerId === p.id}
            onChange={() => setTester((t) => ({ ...t, playerId: p.id }))} /> {p.nickname} <small className="muted">{p.role} · {p.id}</small></label></li>
        ))}</ul>
      ))}
      <div className="row">
        <input placeholder="플레이어 id (UUID)" value={tester.playerId} onChange={(e) => setTester((t) => ({ ...t, playerId: e.target.value.trim() }))} />
        <button type="button" disabled={!tester.playerId}
          onClick={() => run(() => api.unlockAll(tester.playerId, reason), (r) => (r.added ? `도감 모두 켜기 · ${r.added}종 추가 (보상 없음)` : '이미 모든 공개 어종이 켜져 있어요'))}>도감 모두 켜기</button>
        <button type="button" className="danger" disabled={!tester.playerId}
          onClick={() => run(() => api.resetCollection(tester.playerId, reason), (r) => `초기화 · 기록 ${r.entries} · 보상 ${r.rewards} · 칭호 ${r.titles}`)}>도감 초기화</button>
      </div>
      <div className="row">
        <select value={tester.code} onChange={(e) => setTester((t) => ({ ...t, code: e.target.value }))}>
          {data.species.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        <button type="button" disabled={!tester.playerId}
          onClick={() => run(() => api.forceRegister(tester.playerId, tester.code, reason), (r) => (r.newSpecies ? '강제 등록 · 보상 지급' : '이미 등록된 어종'))}>강제 등록 (관리자 역할 계정만 · 보상 지급)</button>
      </div>
    </section>
  );
}
