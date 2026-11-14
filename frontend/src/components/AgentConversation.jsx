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
    <div><b>{conversation.name} · AI</b></div>
    {conversation.pauseError && <p role="status">정지하지 못했어요: {conversation.pauseError}</p>}
    {conversation.interaction?.waiting && !conversation.pauseError && <p role="status">{conversation.interaction.reply}</p>}
    {conversation.pending && <p role="status">답을 기다리고 있어요…</p>}
    {conversation.interactionError && <p role="status">{conversation.interactionError}</p>}
    {conversation.error && <div role="alert">{conversation.error}</div>}
  </div>;
}
