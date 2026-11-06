import { useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { npcOnboarding, onboardingPresentation } from '../game/npcOnboarding.js';
import { mainStory } from '../game/mainStory.js';
import { useI18n } from '../i18n.js';

export default function OnboardingCard({ engine }) {
  const { t } = useI18n();
  const snapshot = useSyncExternalStore((fn) => npcOnboarding.subscribe(fn), npcOnboarding.get);
  const story = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const tutorial = useUi((s) => s.tutorial);
  const covered = useUi((s) => !!s.dialog || !!s.garage || !!s.phone || !!s.shop || !!s.mapBig);
  const view = onboardingPresentation(snapshot, t);
  if (story?.enrolled || !view || tutorial || covered || snapshot.status === 'COMPLETED') return null;

  const act = async (action) => {
    if (action === 'onboarding_skip') return npcOnboarding.skip();
    if (action === 'onboarding_start') {
      await npcOnboarding.start();
      engine?.openGarage('create');
      return;
    }
    if (action === 'onboarding_open_racing') return engine?.openRacingCenter?.();
    engine?.openGarage(action === 'onboarding_open_garage' ? 'create' : 'mine');
  };
  return <aside className="tutorial-card onboarding-card" aria-live="polite" aria-label={t('onboardingAria')}>
    <p className="tutorial-progress">{t('onboardingAria')}</p>
    <h2>{snapshot.status === 'NOT_STARTED' ? t('onboardingMeet') : t('onboardingNext')}</h2>
    <p className="tutorial-text">{view.speech}</p>
    <div className="tutorial-actions">{view.buttons.map((b) => <button type="button" className={b.action === 'onboarding_skip' ? 'btn' : 'btn green'} key={b.action} onClick={() => void act(b.action)}>{b.label}</button>)}</div>
  </aside>;
}
