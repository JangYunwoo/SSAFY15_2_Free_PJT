import { BattleChat } from './battleChat.js';
import { chatKey } from '../chatLines.js';
import { i18n } from '../../i18n.js';

const VISIBLE_MS = 6500;
let nextId = 0;

/** 경기 시야를 가리지 않는 축구 전용 표시. 전송/히스토리는 기존 방 채팅을 사용한다. */
export class SoccerChat extends BattleChat {
  constructor(send, options = {}) {
    super(send, { ...options, label: i18n.t('miniSoccerChatLabel'), passKeyUp: true, onDone: () => this.close() });
    this.restoreFocus = options.onDone;
    this.recent = new Map();
    this.open = false;
    this.root.classList.add('soccer-chat');
    this.panel = document.createElement('div');
    this.panel.className = 'soccer-chat-panel';
    this.panel.append(...Array.from(this.root.children));
    this.launcher = document.createElement('button');
    this.launcher.type = 'button';
    this.launcher.className = 'soccer-chat-launcher';
    this.launcher.textContent = i18n.t('miniSoccerChatOpen');
    this.form.id = `soccer-chat-form-${++nextId}`;
    this.launcher.setAttribute('aria-controls', this.form.id);
    this.launcher.onclick = () => this.open ? this.close() : this.focus();
    this.root.append(this.panel, this.launcher);
    this.form.onsubmit = event => {
      event.preventDefault();
      if (this.composing || this.input.disabled) return;
      const text = this.input.value.trim();
      if (text) this.send?.(text);
      this.input.value = '';
      this.close();
    };
    this.input.oncompositionstart = () => { this.composing = true; };
    this.input.oncompositionend = () => { this.composing = false; };
    this.input.onkeydown = event => {
      if (event.isComposing || this.composing) return;
      if (event.key === 'Escape') { event.preventDefault(); this.close(); }
    };
    this.syncOpen();
  }
  syncOpen() {
    this.root.dataset.open = String(this.open);
    this.form.hidden = !this.open;
    this.title.parentElement.hidden = !this.open;
    this.launcher.setAttribute('aria-expanded', String(this.open));
    this.launcher.textContent = i18n.t(this.open ? 'miniSoccerChatClose' : 'miniSoccerChatOpen');
  }
  focus() {
    if (this.input.disabled || !this.root.isConnected) return false;
    this.open = true; this.syncOpen(); this.renderMessages();
    return super.focus();
  }
  close(restore = true) {
    this.open = false; this.composing = false;
    this.input.blur(); this.syncOpen(); this.renderMessages();
    if (restore) this.restoreFocus?.();
  }
  clearRecent() { clearTimeout(this.expiry); this.expiry = null; this.recent.clear(); }
  setContext(room, me) {
    if (room?.id !== this.roomId) { this.clearRecent(); this.input.value = ''; this.close(false); }
    super.setContext(room, me);
    this.launcher.disabled = this.input.disabled;
    if (this.input.disabled && this.open) this.close();
  }
  accept(event) {
    if (event?.t === 'chat-history') this.clearRecent();
    if (event?.t === 'chat') {
      const message = event.message || event;
      if ((message.id != null || message.seq != null) && !this.messages.has(chatKey(message))) {
        this.recent.set(chatKey(message), { message, until: Date.now() + VISIBLE_MS });
        while (this.recent.size > 3) this.recent.delete(this.recent.keys().next().value);
      }
    }
    super.accept(event);
  }
  renderMessages() {
    if (!this.recent) return super.renderMessages();
    clearTimeout(this.expiry); this.expiry = null;
    const now = Date.now();
    for (const [key, line] of this.recent) if (line.until <= now) this.recent.delete(key);
    if (this.open) super.renderMessages();
    else this.list.replaceChildren(...[...this.recent.values()].map(({ message }) => {
      const row = document.createElement('li'), sender = document.createElement('strong'), text = document.createElement('span');
      sender.textContent = message.sender || message.name || i18n.t('miniSoccerChatParticipant');
      text.textContent = message.text || '';
      row.append(sender, text); return row;
    }));
    if (this.recent.size) this.expiry = setTimeout(() => this.renderMessages(), Math.max(1, Math.min(...[...this.recent.values()].map(line => line.until)) - now));
  }
  reset() { this.clearRecent(); this.input.value = ''; this.close(false); super.reset(); }
}
