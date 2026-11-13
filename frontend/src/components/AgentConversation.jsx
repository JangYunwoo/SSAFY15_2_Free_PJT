import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import '../styles/agentConversation.css';

// Keep account/session validation alive even when another HUD flow folds the chat.
export function useAgentConversationLifecycle(engine) {
  const conversation = useUi(s => s.agentConversation), account = useUi(s => s.account?.id), open = useUi(s => s.chatOpen);
  const owner = useRef(account);
  useEffect(() => {
    if (owner.current !== account) { owner.current = account; engine.closeAgentConversation(); }
  }, [account, engine]);
  useEffect(() => {
    if (!open && conversation) engine.closeAgentConversation();
  }, [open, conversation, engine]);
  useEffect(() => {
    if (!conversation?.sessionId) return;
    const timer = setInterval(() => void engine.validateAgentConversation(), 2000);
    return () => clearInterval(timer);
  }, [conversation?.sessionId, engine]);
  useEffect(() => {
    if (!conversation?.interaction?.id) return;
    const timer = setInterval(() => void engine.refreshAgentInteraction(), 1000);
    return () => clearInterval(timer);
  }, [conversation?.interaction?.id, engine]);
}

// ChatBox owns the sole input and public message log.
export default function AgentConversation({ engine }) {
  const conversation = useUi(s => s.agentConversation);
  if (!conversation) return null;
  return <div className="chat-agent-status">
    <div><b>{conversation.name} · AI</b> · 가까운 사람에게 공개
      <button type="button" onClick={() => engine.closeAgentConversation()}>선택 해제</button>
    </div>
    {conversation.pauseError && <p role="status">정지하지 못했어요: {conversation.pauseError}</p>}
    {conversation.pending && <p role="status">답을 기다리고 있어요…</p>}
    {conversation.interaction?.id && <div role="status">
      <p>{conversation.interaction.reply}</p>
      {['PROPOSED','ACCEPTED','MEETING','ACTIVE'].includes(conversation.interaction.state) &&
        <button type="button" onClick={() => conversation.interaction.mode==='conversation'?engine.closeAgentConversation():void engine.cancelAgentInteraction()}>{conversation.interaction.mode==='conversation'?'대화 정지 종료':'동행 취소'}</button>}
      {conversation.interactionError && <p>{conversation.interactionError}</p>}
    </div>}
    {conversation.error && <div role="alert">{conversation.error}
      {conversation.retryText && conversation.sessionId &&
        <button type="button" disabled={conversation.pending} onClick={() => void engine.sendAgentConversation(conversation.retryText)}>다시 확인</button>}
    </div>}
  </div>;
}
