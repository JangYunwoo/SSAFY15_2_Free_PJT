export function authEntryTarget() { return 'login'; }

export function authenticatedAccount(account) {
  return account?.authenticated === true ? account : null;
}

/** 시작 화면에 남은 계정 이름을 서버와 맞춘다. 관리자 변경으로 세션이 끝났으면 즉시 로그아웃한다. */
export async function refreshAuthenticatedAccount({ api, current, onChanged, onExpired }) {
  if (!authenticatedAccount(current)) return 'skipped';
  try {
    const me = await api.me();
    if (me?.player?.id !== current.id || me?.player?.nickname !== current.nickname) {
      await onChanged(me);
      return 'changed';
    }
    return 'current';
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      await onExpired();
      return 'expired';
    }
    return 'unavailable';
  }
}

export function openAuthShortcut(actions) {
  actions.stopQuest();
  actions.stopStory();
  actions.click();
  actions.setTitleView('auth');
  actions.transition(() => {
    actions.setMode('title');
    actions.titleShot('home');
  });
}
