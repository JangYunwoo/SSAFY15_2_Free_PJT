import { useCallback, useEffect, useState } from 'react';
import { downloadCsv } from './adminApi.js';

// ============================================================
//  DB 조회 (F-4) — 읽기만
//  프리셋: 고르고 숫자만 바꿔 [조회] → 표 + CSV
//  읽기 전용 SQL 창: 정해진 GitLab 관리자만 (app.admin.sql-console-admins, 비면 꺼짐) · 5초 · 500줄 · 원문 감사
// ============================================================

const why = (e) => e?.message || '요청에 실패했어요';

function ResultTable({ result, name }) {
  if (!result) return null;
  const { columns, rows, truncated } = result;
  return (
    <div>
      <div className="row">
        <span className="muted">{rows.length}줄{truncated ? ' (500줄에서 잘림)' : ''}{result.ms != null ? ` · ${result.ms}ms` : ''}</span>
        <button type="button" className="ghost" disabled={!rows.length} onClick={() => downloadCsv(name, columns, rows)}>CSV 내려받기</button>
      </div>
      <div className="scroll-x">
        <table>
          <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <tr key={i}>{r.map((v, j) => <td key={columns[j]}><small>{v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)}</small></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Queries({ api }) {
  const [presets, setPresets] = useState([]);
  const [consoleState, setConsoleState] = useState(null);
  const [selected, setSelected] = useState(null);
  const [params, setParams] = useState({});
  const [result, setResult] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.queries().then((r) => { setPresets(r.presets); setConsoleState(r.console); }).catch((e) => setMsg(why(e)));
  }, [api]);
  const pick = (p) => {
    setSelected(p);
    setResult(null);
    setParams(Object.fromEntries(p.params.map((x) => [x.name, String(x.def)])));
  };
  const run = useCallback((e) => {
    e?.preventDefault();
    if (!selected) return;
    setBusy(true); setMsg('');
    api.runQuery(selected.id, params).then(setResult).catch((err) => setMsg(why(err))).finally(() => setBusy(false));
  }, [api, selected, params]);

  return (
    <section>
      <div className="split">
        <div>
          <h3>프리셋 조회</h3>
          <ul className="plain">
            {presets.map((p) => (
              <li key={p.id}><button type="button" className={selected?.id === p.id ? '' : 'ghost'} onClick={() => pick(p)}>{p.title}</button> <small className="muted">{p.description}</small></li>
            ))}
          </ul>
        </div>
        <div>
          {selected ? (
            <form className="card inner" onSubmit={run}>
              <h3>{selected.title}</h3>
              <div className="row">
                {selected.params.map((x) => (
                  <label key={x.name} className="check">{x.label}
                    <input type="number" min={x.min} max={x.max} value={params[x.name] ?? ''} onChange={(e) => setParams((v) => ({ ...v, [x.name]: e.target.value }))} />
                  </label>
                ))}
                <button type="submit" disabled={busy}>{busy ? '조회 중…' : '조회'}</button>
              </div>
              <details><summary className="muted">SQL 보기</summary><pre>{selected.sql}</pre></details>
            </form>
          ) : <p className="muted">왼쪽에서 조회를 고르세요. 모두 읽기만 해요 (5초 · 500줄).</p>}
        </div>
      </div>
      {msg && <p className="error">{msg}</p>}
      <ResultTable result={result} name={selected?.id || 'query'} />
      <SqlConsole api={api} state={consoleState} />
    </section>
  );
}

function SqlConsole({ api, state }) {
  const [text, setText] = useState('SELECT id, nickname, coin_balance FROM players ORDER BY coin_balance DESC LIMIT 20');
  const [result, setResult] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  if (!state.enabled) return <p className="muted">읽기 전용 SQL 창은 꺼져 있어요 (app.admin.sql-console-admins 에 GitLab 아이디가 들어가면 켜져요).</p>;
  if (!state.allowed) return <p className="muted">읽기 전용 SQL 창은 정해진 관리자만 쓸 수 있어요.</p>;
  const run = (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setMsg(''); setResult(null);
    api.sql(text).then(setResult).catch((err) => setMsg(why(err))).finally(() => setBusy(false));
  };
  return (
    <form className="card inner" onSubmit={run}>
      <h3>🔒 읽기 전용 SQL 창</h3>
      <p className="muted">admin_ro 의 가린 뷰만 (players · coin_transactions · play_sessions · minigame_runs · player_reports · sanctions …). 한 문장 · 5초 · 500줄. 친 SQL 은 그대로 감사 로그에 남아요. 바꾸는 일은 관리자 버튼으로만.</p>
      {!state.configured && <p className="error">읽기 전용 DB 계정 비밀번호(ADMIN_READONLY_DB_PASSWORD)가 아직 없어요.</p>}
      <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <button type="submit" disabled={busy}>{busy ? '실행 중…' : '실행'}</button>
      {msg && <p className="error">{msg}</p>}
      <ResultTable result={result} name="sql" />
    </form>
  );
}
