export function authEntryTarget() { return 'login'; }

export function authenticatedAccount(account) {
  return account?.authenticated === true ? account : null;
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
