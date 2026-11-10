import { SurvivalClient } from './survivalClient.js';
import { roomSocketUrl } from '../../net/RoomSocket.js';

export function soccerSocketUrl(room, env = import.meta.env, loc = location) {
  return roomSocketUrl('soccer', room, env, loc);
}
/** 멀티 축구 방 채팅: 대기실 · 경기 · 결과 모두 같은 방 사람에게 (연결됐을 때만) */
export const soccerChatMode = (room, me, online = true) => !room || !me ? { enabled: false, scope: 'off', label: '방 채팅', hint: '방에 들어가면 채팅할 수 있어요.' }
  : online ? { enabled: true, scope: 'all', label: '방 채팅', hint: 'Enter 로 입력 · 같은 방 참가자 모두에게 보여요.' }
    : { enabled: false, scope: 'off', label: '방 채팅', hint: '연결 중이에요.' };
export class SoccerClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/soccer', url: options.url || soccerSocketUrl }); }
  input(input) { this.send({ t: 'input', ...input, seq: this.inputSequence = (this.inputSequence || 0) + 1 }); }
  /** 방 채팅: 1~80자만 보냄. 지난 대화(welcome.chatMessages)는 onMessage 로 chat-history */
  chat(text) { const value = Array.from(String(text || '').trim()).slice(0, 80).join(''); if (value) this.send({ t: 'chat', text: value }); }
  accept(message) { if (message.t === 'welcome' && Array.isArray(message.chatMessages)) this.onMessage?.({ t: 'chat-history', messages: message.chatMessages }); super.accept(message); }
}
