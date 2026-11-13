import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { nearBottom } from '../game/chatScroll.js';
import '../styles/agentConversation.css';

export default function AgentConversation({ engine }) {
  const conversation = useUi(s => s.agentConversation), account = useUi(s => s.account?.id);
  const [text, setText] = useState(''), [targets, setTargets] = useState(null), [error, setError] = useState('');
  const input = useRef(null), log = useRef(null), stick = useRef(true), owner = useRef(account);
  useEffect(() => {
    if (owner.current !== account) { owner.current = account; engine.closeAgentConversation(); setTargets(null); setText(''); }
  }, [account, engine]);
  useEffect(() => { setText(''); stick.current = true; input.current?.focus(); }, [conversation?.sessionId]);
  useEffect(() => {
    if(!conversation?.sessionId)return;
    const timer=setInterval(()=>void engine.validateAgentConversation(),2000);
    return ()=>clearInterval(timer);
  },[conversation?.sessionId,engine]);
  useEffect(()=>{
    if(!conversation?.interaction?.id)return;
    const timer=setInterval(()=>void engine.refreshAgentInteraction(),1000);
    return ()=>clearInterval(timer);
  },[conversation?.interaction?.id,engine]);
  useLayoutEffect(() => { if (log.current && stick.current) log.current.scrollTop = log.current.scrollHeight; }, [conversation?.lines, conversation?.pending]);
  const close = () => { setTargets(null); setText(''); engine.closeAgentConversation(); };
  const send = () => { if (text.trim() && !conversation?.pending && conversation?.sessionId) { void engine.sendAgentConversation(text); setText(''); } };
  if (!conversation) return <div className="agent-conversation-entry">
    <button className="btn" onClick={async () => { try { setTargets(await engine.nearbyAgents()); setError(''); } catch(e) { setError(e.message); } }}>AI와 대화</button>
    {targets && <div className="agent-conversation-targets" aria-label="가까운 AI 캐릭터">
      <button onClick={() => setTargets(null)}>닫기</button>
      {!targets.length && <p>가까운 AI 캐릭터가 없어요.</p>}
      {targets.map(t => <button key={t.playerId} onClick={() => { setTargets(null); engine.openAgentConversation(t.playerId); }}>{t.name} · AI</button>)}
    </div>}{error && <p role="status">{error}</p>}
  </div>;
  return <div className="agent-conversation-shade" onPointerDown={e => e.stopPropagation()}>
    <section className="agent-conversation" role="dialog" aria-modal="true" aria-labelledby="agent-conversation-title"
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); close(); }
        if (e.key === 'Tab') {
          const nodes=[...e.currentTarget.querySelectorAll('button:not(:disabled),input:not(:disabled)')];
          const first=nodes[0], last=nodes.at(-1);
          if(e.shiftKey && document.activeElement===first){e.preventDefault();last?.focus();}
          else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus();}
        }
      }}>
      <header><div><h2 id="agent-conversation-title">{conversation.name} <small>AI</small></h2><p>같은 공간의 가까운 사람들에게 공개되는 대화예요.</p><p>직접 알려준 이름·호칭·취향을 기억해요. “내 기억 지워줘”로 삭제할 수 있어요.</p></div>
        <button onClick={async()=>{try{setTargets(await engine.nearbyAgents());setError('');}catch(e){setError(e.message);}}}>상대 변경</button>
        <button onClick={close} aria-label="대화 닫기">×</button></header>
      {targets && <div className="agent-conversation-targets"><button onClick={()=>setTargets(null)}>목록 닫기</button>{targets.map(t=><button key={t.playerId} onClick={()=>{setTargets(null);engine.openAgentConversation(t.playerId);}}>{t.name} · AI</button>)}{!targets.length&&<p>가까운 AI 캐릭터가 없어요.</p>}</div>}
      {error&&<p role="alert">{error}</p>}
      <ol ref={log} className="agent-conversation-log" aria-live="polite" onScroll={e => { stick.current=nearBottom(e.currentTarget); }}>
        {!conversation.lines?.length && <li className="agent-conversation-empty">이름을 다시 부르지 않고 편하게 말해 주세요.</li>}
        {conversation.lines?.map(line => <li key={line.id} className={line.mine ? 'mine' : 'agent'}><b>{line.mine ? '나' : conversation.name}</b><p>{line.text}</p></li>)}
        {conversation.pending && <li role="status" className="agent-conversation-empty">답을 기다리고 있어요…</li>}
      </ol>
      {conversation.interaction?.id && <div role="status" className="agent-conversation-interaction">
        <b>{conversation.interaction.mode?.startsWith('ride_')?'차량 동행':'동행'} 상태 · 나에게만 표시</b><p>{conversation.interaction.reply}</p>
        {['PROPOSED','ACCEPTED','MEETING','ACTIVE'].includes(conversation.interaction.state) && <button type="button" onClick={()=>void engine.cancelAgentInteraction()}>동행 취소</button>}
        {conversation.interactionError && <p>{conversation.interactionError}</p>}
      </div>}
      {conversation.error && <div role="alert" className="agent-conversation-error">{conversation.error}
        {conversation.retryText && conversation.sessionId && <button disabled={conversation.pending} onClick={()=>void engine.sendAgentConversation(conversation.retryText)}>다시 확인</button>}
      </div>}
      <form onSubmit={e => { e.preventDefault(); send(); }}>
        <input ref={input} value={text} maxLength={300} aria-label={`${conversation.name}에게 할 말`} placeholder="하고 싶은 말을 입력하세요"
          onChange={e => setText(e.target.value)} onKeyDown={e => { if(e.key==='Enter' && (e.nativeEvent.isComposing || e.keyCode===229)) e.preventDefault(); }} />
        <button type="submit" disabled={conversation.pending || !conversation.sessionId || !text.trim()}>보내기</button>
      </form>
    </section>
  </div>;
}
