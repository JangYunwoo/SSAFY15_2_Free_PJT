import { newKey } from '../api/v1.js';

// 결과를 받지 못한 요청은 같은 키로 다시 보낸다. 회원마다 별도 보관한다.
export class PendingActions {
  constructor(owner) { this.prefix = `seoul-island-pending-v1:${owner}:`; this.memory = new Map(); }
  key(action) {
    if (this.memory.has(action)) return this.memory.get(action);
    let key;
    try { key = localStorage.getItem(this.prefix + action); } catch { /* memory fallback */ }
    key ||= newKey(); this.memory.set(action, key);
    try { localStorage.setItem(this.prefix + action, key); } catch { /* memory fallback */ }
    return key;
  }
  done(action) { this.memory.delete(action); try { localStorage.removeItem(this.prefix + action); } catch { /* memory fallback */ } }
}
