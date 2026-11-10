import { useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { CATEGORIES, CATEGORY_LABEL, STATUS_LABEL, collectContext, feedbackApi, shotBlob } from '../api/feedbackApi.js';
import ShotMarkup from './ShotMarkup.jsx';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 🐞 폰 [버그 · 의견 보내기] (회원만, docs/designs/admin-console.md §2)
//  종류 · 제목 · 내용 · (선택) 화면 캡처 → 동그라미 · 체크 · 화살표로 표시(ShotMarkup) + 자동 첨부(빌드 · 브라우저 · 장소 · 좌표 · FPS · 최근 콘솔 오류 20줄, 가려서)
//  자동 첨부는 보내기 전에 펼쳐서 볼 수 있다. [내 문의] 에서 처리 상태와 답장을 본다

const why = (e, fallback = 'phoneFeedbackSendFailed') => (e?.status === 401 ? i18n.t('phoneFeedbackLoginToSend') : localizedErrorMessage(e, i18n.t, fallback));
const when = (at) => i18n.formatDate(new Date(at), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
// 서버 코드 이름표 (feedbackApi 의 한국어 이름표 → 고른 언어)
const label = (t, key, fallback) => { const text = t(key); return text === key ? fallback : text; };

export function FeedbackApp({ engine }) {
  const account = useUi((s) => s.account);
  const [tab, setTab] = useState('send');
  const { t } = useI18n();
  if (!account) return <p className="phone-empty">{t('phoneFeedbackLoginRequired')}</p>;
  return (
    <div className="phone-list">
      <div className="fb-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'send'} className={tab === 'send' ? 'on' : ''} onClick={() => setTab('send')}>{t('phoneFeedbackSend')}</button>
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>{t('phoneFeedbackMine')}</button>
      </div>
      {tab === 'send' ? <SendForm engine={engine} onSent={() => setTab('mine')} /> : <Mine />}
    </div>
  );
}

function SendForm({ engine, onSent }) {
  const { t } = useI18n();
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
    if (!url) { toast(t('phoneFeedbackCaptureFailed')); return; }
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
      sfx.gold(); toast(t('phoneFeedbackSent'));
      onSent();
    } catch (err) { sfx.miss(); toast(err?.code === 'FEEDBACK_RATE_LIMITED' ? err.message : why(err)); }
    finally { setBusy(false); }
  };
  return (
    <form className="fb-form" onSubmit={submit}>
      <div className="fb-kinds">
        {CATEGORIES.map(([v, raw]) => { const l = label(t, `phoneFeedbackCategory${v}`, raw); return (
          <button key={v} type="button" className={category === v ? 'on' : ''} aria-pressed={category === v} onClick={() => setCategory(v)}>
            <span aria-hidden="true">{l.split(' ')[0]}</span>{l.split(' ').slice(1).join(' ')}
          </button>
        ); })}
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={t('phoneFeedbackTitlePlaceholder')} aria-label={t('phoneFeedbackTitle')} />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={5}
        placeholder={category === 'BUG' ? t('phoneFeedbackBugPlaceholder') : t('phoneFeedbackFreePlaceholder')} aria-label={t('phoneFeedbackBody')} />
      <div className="fb-shot">
        {shot ? <>
          <button type="button" className="fb-shot-thumb" title={t('phoneFeedbackEditMarks')} onClick={() => setEditing(true)}>
            <img src={shot} alt={t('phoneFeedbackShotAlt')} />
          </button>
          <span className="fb-shot-btns">
            <button type="button" className="btn" onClick={() => setEditing(true)}>✏️ {t('phoneFeedbackEditMarks')}</button>
            <button type="button" className="btn" onClick={clearShot}>{t('phoneFeedbackRemoveShot')}</button>
          </span>
        </> : <button type="button" className="btn" onClick={capture}>📷 {t('phoneFeedbackCapture')}</button>}
      </div>
      {editing && base && (
        <ShotMarkup base={base} marks={marks}
          onDone={(url, m) => { setShot(url); setMarks(m); setEditing(false); }}
          onCancel={() => { setEditing(false); if (!shot) setBase(null); }} />
      )}
      {shot && <small className="fb-shot-note">{t('phoneFeedbackShotNote')}</small>}
      <button type="button" className="fb-ctx-toggle" aria-expanded={showCtx} onClick={() => setShowCtx((v) => !v)}>
        {showCtx ? '▾' : '▸'} {t('phoneFeedbackContextToggle', { count: context.errors.length })}
      </button>
      {showCtx && (
        <dl className="fb-ctx">
          <dt>{t('phoneFeedbackBuild')}</dt><dd>{context.build}</dd>
          <dt>{t('phoneFeedbackBrowser')}</dt><dd>{context.browser}</dd>
          <dt>{t('phoneFeedbackPlace')}</dt><dd>{context.place} {context.area ? `· ${context.area}` : ''}</dd>
          <dt>{t('phoneFeedbackCoords')}</dt><dd>{context.x ?? '-'}, {context.z ?? '-'}</dd>
          <dt>FPS</dt><dd>{context.fps ?? '-'}</dd>
          <dt>{t('phoneFeedbackRecentErrors')}</dt><dd>{context.errors.length ? <pre>{context.errors.join('\n')}</pre> : t('phoneFeedbackNone')}</dd>
          <dd className="fb-ctx-note">{t('phoneFeedbackMaskNote')}</dd>
        </dl>
      )}
      <button type="submit" className="btn green" disabled={!valid || busy}>{busy ? t('phoneFeedbackSending') : t('phoneFeedbackSend')}</button>
    </form>
  );
}

function Mine() {
  const { t } = useI18n();
  const event = useUi((s) => (s.socialEvent?.type === 'mail' ? s.socialEvent.seq : 0));
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    feedbackApi.mine().then((r) => alive && setState({ ok: true, ...r })).catch((e) => alive && setState({ error: why(e) }));
    return () => { alive = false; };
  }, [event]);
  if (state.loading) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <p className="phone-empty">{t('phoneFeedbackMineEmpty')}</p>;
  return (
    <>
      {state.items.map((item) => (
        <article key={item.id} className={`fb-item st-${item.status.toLowerCase()}`}>
          <header><b>{item.title}</b><em>{label(t, `phoneFeedbackStatus${item.status}`, STATUS_LABEL[item.status] || item.status)}</em></header>
          <small>{label(t, `phoneFeedbackCategory${item.category}`, CATEGORY_LABEL[item.category] || item.category)} · {when(item.createdAt)}{item.rewardCoins ? t('phoneFeedbackReward', { coins: item.rewardCoins }) : ''}</small>
          <p>{item.body}</p>
          {item.replies.map((r, i) => <p key={i} className="fb-reply">💬 {r.body}<small> · {when(r.at)}</small></p>)}
        </article>
      ))}
    </>
  );
}
