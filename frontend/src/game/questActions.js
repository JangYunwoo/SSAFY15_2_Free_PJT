import { newKey } from '../api/v1.js';

// 결과를 받지 못한 요청은 같은 키로 다시 보낸다. 회원마다 따로 보관한다.
// 브라우저 저장소에는 두지 않음: 새로고침하면 서버의 퀘스트 상태를 다시 읽어서 이어 감
const keys = new Map();

export class PendingActions {
  constructor(owner) {
    if (!keys.has(owner)) keys.set(owner, new Map());
    this.memory = keys.get(owner);
  }
  key(action) {
    if (!this.memory.has(action)) this.memory.set(action, newKey());
    return this.memory.get(action);
  }
  done(action) { this.memory.delete(action); }
}
