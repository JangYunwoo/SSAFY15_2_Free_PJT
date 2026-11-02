import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { NpcSpeaker } from '../src/game/npcVoice.js';
import { minuteOf, profileAt } from '../src/game/npcVoiceProfile.js';

// ---------- 주민 (NPC): 운영 화면 (docs/qa/npc-eval/stage6-*.md · 설계 14-2 11단계) ----------
//  경고 → 운영 모드(LLM · 노트만 · 대화 끔, 사유 필수 · 감사 기록) → 숫자(거르기) → 주민별 → 릴레이 PC → 대사 신고(처리)
//  시스템 프롬프트 · 비밀값 · 플레이어 대화 원문은 서버가 보내지 않는다 (신고 대사 · 사유는 저장할 때 가림)

const pct = (r) => `${Math.round(Number(r ?? 0) * 1000) / 10}%`;
const ms = (v) => (v ? `${(v / 1000).toFixed(1)}초` : '-');
const CONTROL_LABEL = { auto: '🤖 LLM 대화 (자동)', notes: '📒 노트만 (LLM 끔)', off: '⛔ 대화 끔 (고정 대사)' };
const BREAKER_LABEL = { closed: '정상', open: '멈춤 (잇단 실패)', half_open: '시험 중' };
const LEVEL_CLASS = { critical: 'error', warn: 'warn', info: 'muted' };
const RESOLUTION_LABEL = { fixed: '고침', ignored: '문제 아님', watch: '지켜봄' };

export default function Npc() {
  const [data, setData] = useState(null);
  const [relays, setRelays] = useState(null);
  const [reports, setReports] = useState(null);
  const [filter, setFilter] = useState({ npc: '', mode: '', hours: 24, handled: 'false' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError('');
    const q = new URLSearchParams({ hours: String(filter.hours) });
    if (filter.npc) q.set('npc', filter.npc);
    if (filter.mode) q.set('mode', filter.mode);
    call('GET', `/admin/npc/ops?${q}`).then(setData).catch((e) => setError(why(e)));
    call('GET', '/admin/npc/relays').then(setRelays).catch(() => setRelays(null));
    const r = new URLSearchParams({ limit: '100' });
    if (filter.npc) r.set('npc', filter.npc);
    if (filter.handled) r.set('handled', filter.handled);
    call('GET', `/admin/npc/reports?${r}`).then((x) => setReports(x.reports)).catch((e) => setError(why(e)));
  }, [filter]);
  useEffect(load, [load]);

  const setControl = (mode) => {
    const reason = window.prompt(`${CONTROL_LABEL[mode]} 로 바꿔요. 사유를 적어 주세요 (감사 기록에 남아요)`);
    if (!reason || reason.trim().length < 2) return;
    setBusy(true);
    call('POST', '/admin/npc/control', { mode, reason: reason.trim() }).then(load).catch((e) => setError(why(e))).finally(() => setBusy(false));
  };
  const resolve = (id, resolution) => {
    const reason = window.prompt(`'${RESOLUTION_LABEL[resolution]}' 로 처리해요. 메모를 적어 주세요 (감사 기록)`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/npc/reports/${id}/resolve`, { resolution, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };

  const ops = data?.ops;
  const t = ops?.filtered || ops?.total;
  const status = data?.status;
  const npcs = ops ? Object.entries(ops.npcs) : [];
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        <select value={filter.npc} onChange={(e) => setFilter({ ...filter, npc: e.target.value })}>
          <option value="">모든 주민</option>
          {npcs.map(([c]) => <option key={c} value={c}>{c}</option>)}
          {filter.npc && !npcs.some(([c]) => c === filter.npc) && <option value={filter.npc}>{filter.npc}</option>}
        </select>
        <select value={filter.mode} onChange={(e) => setFilter({ ...filter, mode: e.target.value })}>
          <option value="">모든 모드</option><option value="llm">LLM</option><option value="notes">노트</option>
          <option value="fallback">fallback</option><option value="error">실패</option>
        </select>
        <select value={filter.hours} onChange={(e) => setFilter({ ...filter, hours: Number(e.target.value) })}>
          {[1, 6, 24].map((h) => <option key={h} value={h}>최근 {h}시간</option>)}
        </select>
        <span className="muted">서버 메모리 집계 (다시 켜면 0 부터) · 첫 답변 = 전체 응답 (스트리밍 없음)</span>
      </div>

      {data?.alerts?.length > 0 && (
        <>
          <h3>경고</h3>
          <ul>{data.alerts.map((a) => <li key={a.code} className={LEVEL_CLASS[a.level]}><b>{a.code}</b> {a.message}</li>)}</ul>
        </>
      )}

      {status && (
        <>
          <h3>운영 모드</h3>
          <p>지금: <b>{CONTROL_LABEL[status.control]}</b> · LLM 차단기 {BREAKER_LABEL[status.breaker] || status.breaker}
            {status.breakerDetail?.lastOkAt && <> · 마지막 정상 LLM {when(status.breakerDetail.lastOkAt)}</>}
            {status.breakerDetail?.lastFailAt && <> · 마지막 실패 {when(status.breakerDetail.lastFailAt)} ({status.breakerDetail.lastReason})</>}</p>
          <div className="row">
            {['auto', 'notes', 'off'].map((m) => (
              <button key={m} type="button" className={m === 'off' ? 'danger' : 'ghost'} disabled={busy || status.control === m} onClick={() => setControl(m)}>
                {CONTROL_LABEL[m]}
              </button>
            ))}
          </div>
          <p className="muted">노트만: GPU · 모델 문제가 있을 때 (대화는 그 주민 노트로 계속) · 대화 끔: 대사가 위험할 때 (화면은 고정 대사, 생활 · 부탁은 그대로).
            서버를 다시 켜면 LLM 으로 돌아가요 — 오래 끄려면 NPC_ENABLED=false.</p>
          <p className="muted">모델 <code>{status.model}</code> · 대화 자리 {status.used} / {status.capacity ?? '∞'} · 줄 {status.waiting}
            {status.relayMode && <> · 릴레이 {status.relayCount}대 · 작업 줄 {status.queue} / {status.queueMax}</>}</p>
        </>
      )}

      {!t ? <p className="muted">불러오는 중…</p> : (
        <>
          <h3>숫자{ops.filtered ? ` (${filter.mode} 만)` : ''}</h3>
          <table>
            <thead><tr><th>말</th><th>LLM</th><th>노트</th><th>fallback</th><th>timeout</th><th>실패</th><th>성공률</th><th>실패율</th><th>첫 답변 p50</th><th>첫 답변 p95</th><th>전체 p95</th><th>LLM p95</th></tr></thead>
            <tbody>
              <tr><td>{t.turns}</td><td>{t.llm}</td><td>{t.notes}</td><td>{t.fallback}</td><td>{t.timeouts}</td><td>{t.errors}</td>
                <td>{pct(t.successRate)}</td><td>{pct(t.failRate)}</td><td>{ms(t.firstP50)}</td><td>{ms(t.firstP95)}</td><td>{ms(t.totalP95)}</td><td>{ms(t.llmP95)}</td></tr>
            </tbody>
          </table>
          <p className="muted">LLM 대신 노트: {Object.entries(t.llmFallback).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 실패 코드: {Object.entries(ops.errorCodes).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 최근 1시간 fallback {pct(ops.lastHour.fallbackRate)} · 마지막 LLM 대답 {when(ops.lastLlmAt)}
            {' '}· 중복 보상 {data.duplicateRewards}건</p>
          <h3>주민별</h3>
          <table>
            <thead><tr><th>주민</th><th>말</th><th>LLM</th><th>노트</th><th>fallback</th><th>실패율</th><th>p95</th><th>신고</th></tr></thead>
            <tbody>
              {npcs.sort((a, b) => b[1].failRate - a[1].failRate || b[1].fallbackRate - a[1].fallbackRate).map(([c, v]) => (
                <tr key={c} className={v.failRate > 0.05 ? 'warn' : ''}>
                  <td><button type="button" className="link" onClick={() => setFilter({ ...filter, npc: c })}>{c}</button></td>
                  <td>{v.turns}</td><td>{v.llm}</td><td>{v.notes}</td><td>{v.fallback}</td><td>{pct(v.failRate)}</td><td>{ms(v.firstP95)}</td>
                  <td>{data.reports?.[c] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {relays?.relays?.length > 0 && (
        <>
          <h3>릴레이 PC</h3>
          <table>
            <thead><tr><th>PC</th><th>하는 일</th><th>모델 (실제 판)</th><th>GPU · 메모리</th><th>자리 (대화 · 목소리)</th><th>최근 대답 · 목소리</th><th>상태</th></tr></thead>
            <tbody>
              {relays.relays.map((r) => (
                <tr key={r.name}>
                  <td><code>{r.name}</code></td><td>{r.kinds.join(' · ')}</td>
                  <td>{r.model ? <code title={r.model}>{r.model.split(':').pop()}</code> : <span className="muted">서버 기본</span>}</td>
                  <td>{r.gpu || '-'}{r.vramTotalMb ? ` · ${r.vramUsedMb}/${r.vramTotalMb}MB` : ''}</td>
                  <td>{r.slots} · {r.voiceSlots}</td>
                  <td>{r.chatMs != null ? `${(r.chatMs / 1000).toFixed(1)}초` : '-'} · {r.voiceMs != null ? `${(r.voiceMs / 1000).toFixed(1)}초` : '-'}</td>
                  <td>{r.healthy ? '좋음' : '버거움'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>대사 신고 (최근 100)</h3>
      <div className="row">
        <select value={filter.handled} onChange={(e) => setFilter({ ...filter, handled: e.target.value })}>
          <option value="false">안 본 것</option><option value="true">처리한 것</option><option value="">모두</option>
        </select>
      </div>
      {!reports ? <p className="muted">불러오는 중…</p> : reports.length === 0 ? <p className="muted">신고가 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>주민</th><th>모드</th><th>대사</th><th>노트</th><th>신고한 사람 · 까닭</th><th>처리</th></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{when(r.at)}</td><td>{r.name}</td><td>{r.mode === 'rest' ? '쉬는 모드' : '대화 모드'}</td><td>{r.speech}</td>
                <td>{r.noteId ? <code>{r.noteId}</code> : '-'}</td><td>{r.nickname}{r.reason ? <><br /><small>{r.reason}</small></> : null}</td>
                <td>{r.handledAt ? `${RESOLUTION_LABEL[r.resolution] || r.resolution} · ${when(r.handledAt)}` : (
                  <span className="row">{Object.entries(RESOLUTION_LABEL).map(([k, v]) => (
                    <button key={k} type="button" className="ghost" onClick={() => resolve(r.id, k)}>{v}</button>
                  ))}</span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <NpcVoiceLab />
    </section>
  );
}

// 6인방 목소리 시험 (4번 작업 2단계): 프로필은 GET /npcs/voices, 서버 목소리는 POST /admin/npc/voice-preview (wav)
const VOICE_SPEAKER = new NpcSpeaker();
function NpcVoiceLab() {
  const [profiles, setProfiles] = useState(null);
  const [text, setText] = useState('');
  const [clock, setClock] = useState('12:00');
  const [voices, setVoices] = useState([]);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    call('GET', '/npcs/voices').then((x) => setProfiles(x.voices)).catch((e) => setMsg(why(e)));
    const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    if (!synth) return undefined;
    const update = () => setVoices(synth.getVoices());
    update();
    synth.addEventListener?.('voiceschanged', update);
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  const minute = minuteOf(clock || '12:00');
  const browser = (code) => {
    VOICE_SPEAKER.stop();
    VOICE_SPEAKER.browserSay(text.trim() || profiles[code].sample, profileAt(profiles[code], minute, voices));
  };
  const server = (code) => {
    setMsg('');
    call('POST', '/admin/npc/voice-preview', { code, text: text.trim() || null }, undefined, 20000, { responseType: 'blob' })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = audio.onerror = () => URL.revokeObjectURL(url);
        return audio.play();
      })
      .catch((e) => setMsg(e?.status === 503 ? '서버 목소리(TTS)가 꺼져 있어요 — 브라우저로 듣기만 돼요.' : why(e)));
  };
  return (
    <>
      <h3>6인방 목소리 시험</h3>
      <p className="muted">값은 backend/src/main/resources/npc/voices.json — 듣고 거기서 고쳐요. 섬 시각을 바꾸면 서현 · 서아 브라우저 목소리가 바뀌어요.</p>
      {msg && <p className="error">{msg}</p>}
      <div className="row">
        <input value={text} maxLength={80} placeholder="읽을 문장 (비우면 주민 기본 문장)" onChange={(e) => setText(e.target.value)} style={{ minWidth: 320 }} />
        <label>섬 시각 <input type="time" value={clock} onChange={(e) => setClock(e.target.value)} /></label>
      </div>
      {!profiles ? <p className="muted">불러오는 중…</p> : (
        <table>
          <thead><tr><th>주민</th><th>서버 speed / pitch</th><th>브라우저 목소리 (지금 고른 것)</th><th>pitch / rate</th><th>듣기</th></tr></thead>
          <tbody>
            {Object.entries(profiles).map(([code, p]) => {
              const now = profileAt(p, minute, voices);
              return (
                <tr key={code}>
                  <td><code>{code}</code></td>
                  <td>{p.server.speed} / {p.server.pitch}</td>
                  <td>{now.voice ? now.voice.name : <span className="muted">못 찾음 → 첫 한국어 목소리 (원하는 것: {p.browser.prefer.join(' · ')})</span>}</td>
                  <td>{now.pitch} / {now.rate}</td>
                  <td className="row">
                    <button type="button" className="ghost" onClick={() => browser(code)}>브라우저로 듣기</button>
                    <button type="button" className="ghost" onClick={() => server(code)}>서버로 듣기</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
