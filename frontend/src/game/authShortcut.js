export function authEntryTarget(gitlabEnabled) {
  if (gitlabEnabled == null) return null;
  return gitlabEnabled ? 'gitlab' : 'login';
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
