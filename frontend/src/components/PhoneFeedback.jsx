import { useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { CATEGORIES, STATUS_LABEL, collectContext, feedbackApi, shotBlob } from '../api/feedbackApi.js';
import ShotMarkup from './ShotMarkup.jsx';

// 🐞 폰 [버그 · 의견 보내기] (회원만, docs/designs/admin-console.md §2)
//  종류 · 제목 · 내용 · (선택) 화면 캡처 → 동그라미 · 체크 · 화살표로 표시(ShotMarkup) + 자동 첨부(빌드 · 브라우저 · 장소 · 좌표 · FPS · 최근 콘솔 오류 20줄, 가려서)
//  자동 첨부는 보내기 전에 펼쳐서 볼 수 있다. [내 문의] 에서 처리 상태와 답장을 본다

const why = (e) => (e?.status === 401 ? '로그인하면 보낼 수 있어요' : e?.message || '보내지 못했어요');
const when = (at) => new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function FeedbackApp({ engine }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState('send');
  if (!account) return <p className="phone-empty">로그인하면 버그나 의견을 보낼 수 있어요.</p>;
  return (
    <div className="phone-list">
      <div className="fb-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'send'} className={tab === 'send' ? 'on' : ''} onClick={() => setTab('send')}>보내기</button>
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>내 문의</button>
      </div>
      {tab === 'send' ? <SendForm engine={engine} onSent={() => setTab('mine')} /> : <Mine />}
    </div>
  );
}

function SendForm({ engine, onSent }) {
  const [category, setCategory] = useState('BUG');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [shot, setShot] = useState(null); // 보낼 dataURL (표시 합친 것)
  const [base, setBase] = useState(null); // 캡처 원본 — 다시 열면 표시를 이어서 고친다
  const [marks, setMarks] = useState([]);
  const [editing, setEditing] = useState(false);
  const [context] = useState(() => collectContext(engine));
  const [showCtx, setShowCtx] = useState(false);
  const [busy, setBusy] = useState(false);
  const valid = title.trim() && body.trim();

  const capture = () => {
    const url = engine.captureScreen?.();
    if (!url) { toast('지금은 화면을 찍을 수 없어요'); return; }
    sfx.click(); setBase(url); setMarks([]); setEditing(true);
  };
  const clearShot = () => { setShot(null); setBase(null); setMarks([]); };
  const submit = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      const blob = shot ? await shotBlob(shot) : null;
      await feedbackApi.send({ category, title: title.trim(), body: body.trim(), context, shot: blob });
      sfx.gold(); toast('보냈어요! 고마워요 🙏 답장은 폰 메일로 와요');
      onSent();
    } catch (err) { sfx.miss(); toast(err?.code === 'FEEDBACK_RATE_LIMITED' ? err.message : why(err)); }
    finally { setBusy(false); }
  };
  return (
    <form className="fb-form" onSubmit={submit}>
      <div className="fb-kinds">
        {CATEGORIES.map(([v, l]) => (
          <button key={v} type="button" className={category === v ? 'on' : ''} aria-pressed={category === v} onClick={() => setCategory(v)}>
            <span aria-hidden="true">{l.split(' ')[0]}</span>{l.split(' ').slice(1).join(' ')}
          </button>
        ))}
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="한 줄 제목" aria-label="제목" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={5}
        placeholder={category === 'BUG' ? '무엇을 하다가 어떻게 됐는지 알려 주세요' : '자유롭게 써 주세요'} aria-label="내용" />
      <div className="fb-shot">
        {shot ? <>
          <button type="button" className="fb-shot-thumb" title="눌러서 표시 고치기" onClick={() => setEditing(true)}>
            <img src={shot} alt="보낼 스크린샷 (눌러서 표시 고치기)" />
          </button>
          <span className="fb-shot-btns">
            <button type="button" className="btn" onClick={() => setEditing(true)}>✏️ 표시 고치기</button>
            <button type="button" className="btn" onClick={clearShot}>빼기</button>
          </span>
        </> : <button type="button" className="btn" onClick={capture}>📷 화면 캡처</button>}
      </div>
      {editing && base && (
        <ShotMarkup base={base} marks={marks}
          onDone={(url, m) => { setShot(url); setMarks(m); setEditing(false); }}
          onCancel={() => { setEditing(false); if (!shot) setBase(null); }} />
      )}
      {shot && <small className="fb-shot-note">다른 사람 닉네임 · 채팅이 찍혔을 수 있어요. 운영진만 보고, GitLab 에는 올리지 않아요.</small>}
      <button type="button" className="fb-ctx-toggle" aria-expanded={showCtx} onClick={() => setShowCtx((v) => !v)}>
        {showCtx ? '▾' : '▸'} 같이 보내는 정보 (빌드 · 브라우저 · 장소 · 좌표 · FPS · 오류 {context.errors.length}줄)
      </button>
      {showCtx && (
        <dl className="fb-ctx">
          <dt>빌드</dt><dd>{context.build}</dd>
          <dt>브라우저</dt><dd>{context.browser}</dd>
          <dt>장소</dt><dd>{context.place} {context.area ? `· ${context.area}` : ''}</dd>
          <dt>좌표</dt><dd>{context.x ?? '-'}, {context.z ?? '-'}</dd>
          <dt>FPS</dt><dd>{context.fps ?? '-'}</dd>
          <dt>최근 오류</dt><dd>{context.errors.length ? <pre>{context.errors.join('\n')}</pre> : '없음'}</dd>
          <dd className="fb-ctx-note">주소의 ?뒤 · 토큰 · 이메일 같은 값은 *** 로 가려서 보내요.</dd>
        </dl>
      )}
      <button type="submit" className="btn green" disabled={!valid || busy}>{busy ? '보내는 중…' : '보내기'}</button>
      <p className="phone-hint">한 시간에 5건까지 보낼 수 있어요</p>
    </form>
  );
}

function Mine() {
  const event = useUi((s) => (s.socialEvent?.type === 'mail' ? s.socialEvent.seq : 0));
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    feedbackApi.mine().then((r) => alive && setState({ ok: true, ...r })).catch((e) => alive && setState({ error: why(e) }));
    return () => { alive = false; };
  }, [event]);
  if (state.loading) return <p className="phone-empty">불러오는 중…</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <p className="phone-empty">아직 보낸 문의가 없어요.</p>;
  return (
    <>
      {state.items.map((t) => (
        <article key={t.id} className={`fb-item st-${t.status.toLowerCase()}`}>
          <header><b>{t.title}</b><em>{STATUS_LABEL[t.status] || t.status}</em></header>
          <small>{CATEGORIES.find(([v]) => v === t.category)?.[1]} · {when(t.createdAt)}{t.rewardCoins ? ` · 🎁 +${t.rewardCoins}코인` : ''}</small>
          <p>{t.body}</p>
          {t.replies.map((r, i) => <p key={i} className="fb-reply">💬 {r.body}<small> · {when(r.at)}</small></p>)}
        </article>
      ))}
    </>
  );
}
