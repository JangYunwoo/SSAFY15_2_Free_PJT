import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAgentConversationLifecycle } from './AgentConversation.jsx';
import { ui, useUi } from '../game/ui.js';
import { nearBottom } from '../game/chatScroll.js';
import { chatPreview } from '../game/chatPreview.js';
import { EMOTE_LIST } from '../game/emotes.js';
import { browserStorage, loadEmoteOrder, saveEmoteOrder, swapEmoteOrder } from '../game/emoteLayout.js';
import { canReport, chatLineReport } from '../api/playerReportApi.js';
import { openReport, reportHandlers } from '../game/reportTarget.js';
import { useI18n } from '../i18n.js';

const QUICK_COUNT = EMOTE_LIST.filter((e) => e.main).length; // 기본 4칸. 배치 편집 후에도 첫 4개가 빠른 버튼
const EMOTE_IDS = EMOTE_LIST.map((e) => e.id), EMOTE_BY_ID = new Map(EMOTE_LIST.map((e) => [e.id, e]));
// 감정 표현 이름 (emotes.js 의 한국어 이름 → 고른 언어)
const emoteLabel = (t, { id, label }) => { const key = `chatEmote_${id}`; const text = t(key); return text === key ? label : text; };

// 섬 채팅: Enter로 열고 보내기 · 최근 말은 잠깐 보였다가 사라짐 · 감정 표현 버튼
export default function ChatBox({ engine }) {
  useAgentConversationLifecycle(engine);
  const chat = useUi((s) => s.chat);
  const agentConversation = useUi((s) => s.agentConversation);
  // AI 와 대화 중: 누구와 말하는지는 입력창 "○○에게 할 말"로만, 답을 기다리는 동안은 채팅 줄 끝에 "입력 중…"
  const typing = !!agentConversation?.sessionId && (agentConversation.awaiting?.length ?? 0) > 0;
  const { t } = useI18n();
  const open = useUi((s) => s.chatOpen);
  const hidden = useUi((s) => s.chatHidden);
  const status = useUi((s) => s.net.status);
  const busy = useUi((s) => !!(s.dialog || s.shop || s.placing || s.cab || s.subway || s.touring));
  const member = useUi((s) => !!s.account);
  const accountId = useUi((s) => s.account?.id || null);
  const [text, setText] = useState('');
  const [more, setMore] = useState(false); // 감정 표현 더보기 펼침
  const [sending, setSending] = useState(false);
  const [emoteOrder, setEmoteOrder] = useState(() => loadEmoteOrder(browserStorage(), accountId, EMOTE_IDS));
  const [arranging, setArranging] = useState(false), [pickedEmote, setPickedEmote] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const preview = chatPreview(chat, Math.max(now, Date.now()));
  const inputRef = useRef(null), logRef = useRef(null), stick = useRef(true), emoteHold = useRef({ timer: null, suppressClick: false });

  useEffect(() => {
    if (!open) return;
    const poker = ui.get().casino?.kind === 'poker';
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(timer);
      if (poker && ui.get().casino?.kind === 'poker') requestAnimationFrame(() => document.querySelector('#chatBox button')?.focus());
    };
  }, [open, agentConversation?.sessionId]);
  useEffect(() => {
    if (open || preview.nextAt == null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, preview.nextAt - Date.now()));
    return () => clearTimeout(timer);
  }, [chat, open, now, preview.nextAt]);
  useEffect(() => {
    setEmoteOrder(loadEmoteOrder(browserStorage(), accountId, EMOTE_IDS));
    setArranging(false); setPickedEmote(null);
  }, [accountId]);
  useEffect(() => { setText(''); }, [accountId, agentConversation?.playerId]);
  useEffect(() => () => clearTimeout(emoteHold.current.timer), []);
  // 열 때 · 닫힌 HUD 는 늘 최신(맨 아래). 열린 창에서는 아래 근처일 때만 새 말을 따라감 (위 기록 읽는 중이면 그대로)
  useLayoutEffect(() => { stick.current = true; }, [open]);
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && (stick.current || !open)) el.scrollTop = el.scrollHeight;
  }, [chat, open, typing]);

  if ((status !== 'online' || busy) && !open) return null;
  if (hidden) return <div id="chatBox" className="hidden"><button type="button" className="pill btn-pill" onClick={() => engine.openChat()}>{t('chatShow')} <small>Enter</small></button></div>;
  const lines = open ? chat : preview.lines;

  const send = async () => {
    const submitted = text.trim();
    // 빈 칸에서 Enter는 말 전송이 아니라 채팅 닫기다. 기존 입력 흐름과 같게
    // 게임 캔버스에 포커스를 돌려 즉시 이동할 수 있게 한다.
    if (!submitted) { engine.closeChat(); return; }
    if (sending && !agentConversation?.sessionId) return;
    if(agentConversation?.sessionId){
      const session=agentConversation.sessionId;setText('');
      void engine.say(submitted).then(accepted=>{
        if(accepted===false && ui.get().account?.id===accountId && ui.get().agentConversation?.sessionId===session)
          setText(current=>current || submitted);
      });return;
    }
    setSending(true);
    try { if (await engine.say(submitted) !== false) {setText(current => current === submitted ? '' : current); if(!ui.get().agentConversation) engine.closeChat();} }
    finally {setSending(false);}
  };
  // 빈 입력창에서 포커스가 나가면 닫는다. 채팅창 안 버튼(신고 · 보내기)으로 옮기거나 신고 창이 열릴 때는 그대로 둔다
  const onBlur = (e) => {
    if (text.trim() || e.currentTarget.closest('#chatBox')?.contains(e.relatedTarget) || ui.get().report) return;
    engine.closeChat();
  };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) { if (e.key === 'Enter') e.preventDefault(); return; } // 한글 입력 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); setText(''); engine.closeChat(); }
  };
  const clearEmoteHold = () => { clearTimeout(emoteHold.current.timer); emoteHold.current.timer = null; };
  const startEmoteHold = (id, e) => {
    if (e.button !== undefined && e.button !== 0) return;
    clearEmoteHold(); emoteHold.current.suppressClick = false;
    emoteHold.current.timer = setTimeout(() => {
      emoteHold.current.suppressClick = true; setMore(true); setArranging(true); setPickedEmote(id);
    }, 500);
  };
  const chooseEmote = (id, closeAfter) => {
    if (emoteHold.current.suppressClick) { emoteHold.current.suppressClick = false; return; }
    if (!arranging) { engine.emote(id); if (closeAfter) setMore(false); return; }
    if (!pickedEmote) { setPickedEmote(id); return; }
    if (pickedEmote === id) { setPickedEmote(null); return; }
    setEmoteOrder((order) => {
      const next = swapEmoteOrder(order, pickedEmote, id);
      saveEmoteOrder(browserStorage(), accountId, next);
      return next;
    });
    setPickedEmote(null);
  };
  const orderedEmotes = emoteOrder.map((id) => EMOTE_BY_ID.get(id)).filter(Boolean);
  const quickEmotes = orderedEmotes.slice(0, QUICK_COUNT), orderedMore = orderedEmotes.slice(QUICK_COUNT);

  return (
    <div id="chatBox" className={open ? 'open' : ''} onKeyDown={(e) => {
      if (e.key === 'Tab' && ui.get().casino?.kind === 'poker') {
        const chatControls = [...e.currentTarget.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')].filter(el => el.getClientRects().length);
        const pokerControls = [...document.querySelectorAll('.poker-friends button:not(:disabled),.poker-friends input:not(:disabled),.poker-friends summary,.poker-friends [tabindex="0"]')].filter(el => el.getClientRects().length);
        if (!e.shiftKey && document.activeElement === chatControls.at(-1) && pokerControls.length) { e.preventDefault(); pokerControls[0].focus(); }
        else if (e.shiftKey && document.activeElement === chatControls[0] && pokerControls.length) { e.preventDefault(); pokerControls.at(-1).focus(); }
      }
      if (!open) return;
      e.stopPropagation();
      if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
        e.preventDefault(); setText(''); engine.closeChat();
      }
    }}>
      {open && <div className="chat-history-heading">
        <button type="button" className="chat-off" onClick={() => { setText(''); engine.hideChat(); }}>{t('chatHide')}</button>
        <button type="button" className="chat-close" aria-label={t('chatCloseLabel')} title={t('chatCloseLabel')} onClick={() => { setText(''); engine.closeChat(); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5 L15 15 M15 5 L5 15" /></svg>
        </button>
      </div>}
      {open && lines.length === 0 && !typing && <p className="chat-history-empty">{t('chatEmpty')}</p>}
      {(lines.length > 0 || typing) && (
        <ul className={`chat-log${!open && preview.fading ? ' chat-fading' : ''}`} ref={logRef} aria-live="polite" aria-label={t('chatLogLabel')} tabIndex={open ? 0 : -1} onScroll={(e) => { if (open) stick.current = nearBottom(e.currentTarget); }}>
          {lines.map((c) => {
            // 남의 줄: 오른쪽 클릭 · 길게 누르기 → 🚨 신고. 열린 창에서는 [신고] 버튼도 (닫힌 HUD 에는 없음)
            const pick = chatLineReport(c, { open, member });
            return (
              <li key={c.key} className={c.mine ? 'mine' : ''} title={!c.mine && canReport(c.id) ? t('chatReportHint') : undefined}
                {...(!c.mine && canReport(c.id) ? reportHandlers(c.id, c.name, c.at) : {})}>
                <span className="chat-say"><b>{c.name}</b>{c.text}</span>
                {pick && (
                  <button type="button" className="chat-report" aria-label={t('chatReportLabel', { name: c.name })}
                    onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.stopPropagation()}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    onClick={(e) => { e.stopPropagation(); openReport(pick.id, pick.name, pick.messageAt); }}>{t('chatReport')}</button>
                )}
              </li>
            );
          })}
          {typing && <li key="agent-typing" className="chat-typing" aria-live="polite"><span className="chat-say"><b>{agentConversation.name}</b>{t('chatTyping')}</span></li>}
        </ul>
      )}
      {open ? (
        <div className="chat-input pill">
          <input ref={inputRef} type="text" maxLength={agentConversation ? 300 : 80} placeholder={agentConversation ? t('chatFriendPlaceholder', { name: agentConversation.name }) : t('chatPlaceholder')} autoComplete="off" spellCheck={false}
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={onBlur} />
          <button type="button" className="chat-send-btn" aria-label={t('chatSend')} title={t('chatSend')} disabled={sending && !agentConversation?.sessionId || !!agentConversation && !agentConversation.sessionId} onMouseDown={(e) => e.preventDefault()} onClick={send}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10 L16 4 L12 17 L10 11 Z" /></svg>
          </button>
        </div>
      ) : (
        <div className={`chat-bar${arranging ? ' arranging' : ''}`}>
          <button type="button" className="pill btn-pill" onClick={() => engine.openChat()}>💬 {t('chatOpen')} <small>Enter</small></button>
          {quickEmotes.map((emote) => (
            <button key={emote.id} type="button" className={`pill btn-pill emote${pickedEmote === emote.id ? ' picked' : ''}`} title={emoteLabel(t, emote)} aria-label={emoteLabel(t, emote)} aria-pressed={arranging ? pickedEmote === emote.id : undefined}
              onPointerDown={(e) => startEmoteHold(emote.id, e)} onPointerUp={clearEmoteHold} onPointerCancel={clearEmoteHold} onPointerLeave={clearEmoteHold}
              onContextMenu={(e) => e.preventDefault()} onClick={() => chooseEmote(emote.id, false)}>{emote.icon}</button>
          ))}
          <button type="button" className={`pill btn-pill emote emote-toggle${more ? ' on' : ''}`} title={t('chatMoreEmotes')} aria-label={t('chatMoreEmotes')} aria-expanded={more} onClick={() => { setMore((v) => !v); setArranging(false); setPickedEmote(null); }}>{more ? '✕' : '⋯'}</button>
          {more && (
            <div className={`emote-more pill${arranging ? ' arranging' : ''}`} role="group" aria-label={arranging ? t('chatEmoteArrange') : t('chatMoreEmotes')}>
              {arranging && <div className="emote-arrange-head"><span>{t('chatEmoteArrangeHint')}</span><button type="button" onClick={() => { setArranging(false); setPickedEmote(null); }}>{t('chatEmoteArrangeDone')}</button></div>}
              {orderedMore.map((emote) => (
                <button key={emote.id} type="button" className={`emote-pick${pickedEmote === emote.id ? ' picked' : ''}`} title={emoteLabel(t, emote)} aria-label={emoteLabel(t, emote)} aria-pressed={arranging ? pickedEmote === emote.id : undefined}
                  onPointerDown={(e) => startEmoteHold(emote.id, e)} onPointerUp={clearEmoteHold} onPointerCancel={clearEmoteHold} onPointerLeave={clearEmoteHold}
                  onContextMenu={(e) => e.preventDefault()} onClick={() => chooseEmote(emote.id, true)}>
                  <span>{emote.icon}</span><small>{emoteLabel(t, emote)}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
