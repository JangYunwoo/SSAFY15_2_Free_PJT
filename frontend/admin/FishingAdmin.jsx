import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { memoReason } from './adminActions.js';
import { askConfirm } from './adminDialog.js';
import { FishPicture, Fish3D } from '../src/components/PhoneFishDex.jsx';
import FishModelReview from './FishModelReview.jsx';
import BoatAquariumPanel from './BoatAquariumPanel.jsx';
import { ACCESSES, GRADES, PACE_KIND_LABEL, dexRows, fishingAdminApi, mixSum, mixValid, paceSummary } from './fishingAdmin.js';
import { ACCESS_LABEL, SIZE_LABEL, rate } from '../src/fishdex/fishDexView.js';

// 낚시 · 도감 관리 (7번 작업 9장): 기능 플래그 · 등급 확률(합 100 검사) · 어종 수정/비공개 · 2D·3D 나란히 보기 ·
// 계정 도감: 강제 등록(관리자 역할 계정만 · 보상 지급) · 모두 켜기(아무 계정 · 보상 없음) · 초기화(아무 계정). 모두 사유 필수 · 감사 로그. 3D 승인 · 반려도 이 탭 아래 (FishModelReview).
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
  const [dex, setDex] = useState(null); // 계정 도감 보기 (읽기 전용): { playerId, view?, error? }
  const viewDex = (playerId) => {
    if (!playerId) return;
    setDex({ playerId });
    api.viewCollection(playerId).then((view) => setDex({ playerId, view })).catch((err) => setDex({ playerId, error: why(err) }));
  };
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
    try { const r = await fn(); setNotice(done(r)); load(); } catch (e) { setNotice(why(e)); }
  };
  const edit = (code, k, v) => setEdits((all) => ({ ...all, [code]: { ...all[code], [k]: v } }));

  if (error) return <section><h2>낚시 · 도감</h2><p className="error">{error}</p></section>;
  if (!data) return <section><h2>낚시 · 도감</h2><p className="muted">불러오는 중…</p></section>;
  return (
    <section>
      <div className="player-heading">
        <div><h2>낚시 · 도감</h2><small>{data.ruleVersion} · 표 {data.tableVersion}</small></div>
        <label>사유 <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="메모 (선택)" /></label>
        <button type="button" className="ghost refresh" onClick={load}>새로고침</button>
      </div>
      {notice && <p className="muted" role="status">{notice}</p>}
      {data.errors?.length > 0 && <p className="error">확률표 오류: {data.errors.join(' · ')}</p>}
      {data.warnings?.length > 0 && <p className="muted">⚠️ {data.warnings.join(' · ')}</p>}

      <p className="muted">낚시 기능 켜기 · 끄기는 '기능 스위치' 탭에 있어요.</p>

      <FishingPacePanel api={api} />

      <BoatAquariumPanel />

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
              onClick={() => run(() => api.updateMix(a, mix[a], memoReason(reason, `${label} 확률 저장`)), () => `${label} 확률 저장`)}>저장</button></td>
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
                onClick={() => run(() => api.updateSpecies(s.code, { ...e, reason: memoReason(reason, `${s.code} 어종 저장`) }), (r) => `${s.code} 저장${r.warnings?.length ? ` · ⚠️ ${r.warnings.length}건` : ''}`)}>저장</button></td>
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
            onChange={() => setTester((t) => ({ ...t, playerId: p.id }))} /> {p.nickname} <small className="muted">{p.role} · {p.id}</small></label>
            {' '}<button type="button" className="ghost" onClick={() => viewDex(p.id)}>도감 보기</button></li>
        ))}</ul>
      ))}
      <div className="row">
        <input placeholder="플레이어 id (UUID)" value={tester.playerId} onChange={(e) => setTester((t) => ({ ...t, playerId: e.target.value.trim() }))} />
        <button type="button" className="ghost" disabled={!tester.playerId} onClick={() => viewDex(tester.playerId)}>도감 보기</button>
        <button type="button" disabled={!tester.playerId}
          onClick={() => run(() => api.unlockAll(tester.playerId, memoReason(reason, '도감 모두 켜기')), (r) => (r.added ? `도감 모두 켜기 · ${r.added}종 추가 (보상 없음)` : '이미 모든 공개 어종이 켜져 있어요'))}>도감 모두 켜기</button>
        <button type="button" className="danger" disabled={!tester.playerId}
          onClick={() => run(() => api.resetCollection(tester.playerId, memoReason(reason, '도감 초기화')), (r) => `초기화 · 기록 ${r.entries} · 보상 ${r.rewards} · 칭호 ${r.titles}`)}>도감 초기화</button>
      </div>
      <div className="row">
        <select value={tester.code} onChange={(e) => setTester((t) => ({ ...t, code: e.target.value }))}>
          {data.species.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        <button type="button" disabled={!tester.playerId}
          onClick={() => run(() => api.forceRegister(tester.playerId, tester.code, memoReason(reason, '도감 강제 등록')), (r) => (r.newSpecies ? '강제 등록 · 보상 지급' : '이미 등록된 어종'))}>강제 등록 (관리자 역할 계정만 · 보상 지급)</button>
      </div>
      {dex && <AccountDex dex={dex} onRefresh={() => viewDex(dex.playerId)} onClose={() => setDex(null)} />}
      <FishModelReview />
    </section>
  );
}

/** 계정 도감 보기 — 읽기 전용 (모두 켜기 · 초기화 뒤 [새로고침] 으로 다시 확인) */
function AccountDex({ dex, onRefresh, onClose }) {
  const { view, error } = dex;
  const head = (
    <h3>계정 도감 — {view?.player?.nickname || dex.playerId}{' '}
      <button type="button" className="ghost" onClick={onRefresh}>새로고침</button>{' '}
      <button type="button" className="ghost" onClick={onClose}>닫기</button></h3>
  );
  if (error) return <div className="fish-admin-dex">{head}<p className="error">{error}</p></div>;
  if (!view) return <div className="fish-admin-dex">{head}<p className="muted">불러오는 중…</p></div>;
  const total = rate(view.obtained, view.total);
  return (
    <div className="fish-admin-dex">
      {head}
      <p><b>{total.obtained} / {total.total}종 ({total.pct}%)</b>{' · '}
        {Object.entries(view.zones || {}).map(([code, z]) => `${z.name} ${z.obtained}/${z.total}`).join(' · ')}</p>
      <ul className="plain">
        {(view.milestones || []).map((m) => (
          <li key={m.count}>{m.reached ? '✅' : '⬜'} {m.count}종{m.title ? ` · 「${m.title}」` : ''}{m.coins ? ` · ${m.coins}냥` : ''}</li>
        ))}
      </ul>
      <div className="scroll-x"><table className="player-table">
        <thead><tr><th>순위</th><th>2D</th><th>이름</th><th>등급</th><th>획득</th><th>마리</th><th>최고 크기</th><th>첫 획득</th></tr></thead>
        <tbody>{dexRows(view).map((r) => (
          <tr key={r.code} className={r.obtained ? '' : 'muted'}>
            <td>{r.rank}</td>
            <td><span style={{ display: 'inline-block', width: 56 }}><FishPicture species={r.species} /></span></td>
            <td>{r.name} <small className="muted">{r.code}</small></td>
            <td>{r.grade}</td>
            <td>{r.obtained ? '✅' : '—'}</td>
            <td>{r.obtained ? r.count : ''}</td>
            <td>{r.bestCm != null ? `${r.bestCm}cm${r.bestSizeClass ? ` (${SIZE_LABEL[r.bestSizeClass] || r.bestSizeClass})` : ''}` : ''}</td>
            <td>{r.firstCaughtAt ? `${new Date(r.firstCaughtAt).toLocaleString('ko-KR')}${r.species.firstAccess ? ` · ${ACCESS_LABEL[r.species.firstAccess] || r.species.firstAccess}` : ''}` : ''}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

// 낚시 매크로 방어 (FishingPaceGuard): 지금 쉬는 플레이어 · 최근 경고/쉬어가기와 사유 · 24시간 횟수. 오탐이면 [해제] (시간이 지나도 저절로 풀림)
function FishingPacePanel({ api }) {
  const [pace, setPace] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api.pace().then((p) => { setPace(p); setError(''); }).catch((e) => setError(why(e))); }, [api]);
  useEffect(load, [load]);
  const [notice, setNotice] = useState('');
  const release = async (a) => {
    if (!(await askConfirm(`${a.nickname} 님의 낚시 쉬어가기를 지금 풀까요?`, { title: '낚시 쉬어가기 해제' }))) return;
    api.releasePace(a.playerId, memoReason('', '낚시 쉬어가기 해제'))
      .then((r) => { setNotice(r.changed ? `${a.nickname} 쉬어가기 해제` : '이미 풀려 있어요'); load(); })
      .catch((e) => setNotice(why(e)));
  };
  const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR') : '');
  return (
    <div className="fish-admin-pace">
      <h3>낚시 속도 감시 <button type="button" className="ghost" onClick={load}>새로고침</button></h3>
      {error && <p className="error">{error}</p>}
      {notice && <p className="muted">{notice}</p>}
      {pace && <>
        <p className="muted">{paceSummary(pace.last24h)} · 쉬는 중 던지기 거절 {pace.blockedCastsSinceStart}회 (이 서버 시작 뒤)
          {pace.settings && ` · 기준: 10분 ${pace.settings.max10m} · 1시간 ${pace.settings.max60m} (경고 ${pace.settings.warn60m}) · 6시간 ${pace.settings.max6h}마리 · 연속 ${pace.settings.continuousMaxMinutes}분`}</p>
        <p><b>지금 쉬는 중 ({pace.active.length})</b></p>
        {pace.active.length > 0 && <div className="scroll-x"><table className="player-table">
          <thead><tr><th>플레이어</th><th>풀리는 시각</th><th>사유</th><th>24시간 횟수</th><th></th></tr></thead>
          <tbody>{pace.active.map((a) => (
            <tr key={a.playerId}><td>{a.nickname} <small className="muted">{a.playerId}</small></td><td>{when(a.cooldownUntil)}</td>
              <td>{a.reasonText.join(' · ')}</td><td>{a.cooldownCount24h}</td>
              <td><button type="button" onClick={() => release(a)}>해제</button></td></tr>
          ))}</tbody>
        </table></div>}
        <p><b>최근 기록</b></p>
        {pace.events.length === 0 ? <p className="muted">기록 없음</p> : <div className="scroll-x"><table className="player-table">
          <thead><tr><th>시각</th><th>플레이어</th><th>단계</th><th>사유</th><th>숫자</th><th>풀리는 시각</th></tr></thead>
          <tbody>{pace.events.map((e) => (
            <tr key={e.id}><td>{when(e.createdAt)}</td><td>{e.nickname}</td><td>{PACE_KIND_LABEL[e.kind] || e.kind}</td>
              <td>{e.reasonText.join(' · ')}</td>
              <td><small>10분 {e.metrics?.catches10m} · 1시간 {e.metrics?.catches60m} · 6시간 {e.metrics?.catches6h} · 연속 {e.metrics?.continuousMinutes}분
                · 성공 {e.metrics?.successCount}/{e.metrics?.successSample} · 박자 편차 {e.metrics?.timingStddevMs}ms</small></td>
              <td>{when(e.cooldownUntil)}</td></tr>
          ))}</tbody>
        </table></div>}
      </>}
    </div>
  );
}
