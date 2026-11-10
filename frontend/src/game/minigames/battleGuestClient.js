const STORAGE_KEY = 'seoul-island-battle-guest-art-v1';
export const GUEST_NETWORK_MESSAGE = '게스트는 사격 연습을 이용할 수 있어요. 대전, BOT 경기와 경기 기록은 로그인해 주세요.';

export function createBattleGuestClient(storage) {
  const read = () => {
    try {
      const value = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  };
  const unavailable = async () => { throw new Error(GUEST_NETWORK_MESSAGE); };
  return {
    artworks: async () => ({ items: read() }),
    list: unavailable, history: unavailable, create: unavailable, practice: unavailable,
    createRoom: unavailable, joinRoom: unavailable, joinCode: unavailable,
    mine: async () => null,
    leave: async () => {}, close() {}, send() {}, input() {}, action() {}, chat() {},
  };
}
