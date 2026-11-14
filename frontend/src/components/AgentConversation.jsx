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

// The status box above the chat is gone: notices go into the chat log (agentConversation.js announce),
// and the input placeholder "○○에게 할 말" alone shows who you are talking to.
