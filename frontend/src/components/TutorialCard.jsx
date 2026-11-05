import { useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';
import { useI18n } from '../i18n.js';

// 🧭 첫 산책 안내 카드 · 처음 보는 기능 사용법 카드 (tutorial.js 가 ui.tutorial · ui.howto 를 채움)
//  창(지도 · 가방 · 폰 · 퀘스트 수첩 …)이 열려 있는 동안은 가리지 않게 숨김
export default function TutorialCard({ engine }) {
  const { t } = useI18n();
  const step = useUi((s) => s.tutorial);
  const howto = useUi((s) => s.howto);
  const story = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const requiredByStory = story?.enrolled && story.currentStep === 'LEARN_CONTROLS';
  const covered = useUi((s) => s.mapBig || !!s.bag || !!s.questLog || !!s.npcBook || !!s.phone || !!s.shop || !!s.garage || !!s.casino || !!s.photo || s.touring || !!s.propertyPanel);
  if (covered) return null;

  if (howto) return <aside className="tutorial-card howto" aria-live="polite" aria-label={t('tutorialCardHowtoAria', { title: howto.title })}>
    <h2>{howto.title}</h2>
    <ul>{howto.lines.map((line) => <li key={line}>{line}</li>)}</ul>
    <div className="tutorial-actions"><button type="button" className="btn green" onClick={() => engine?.closeHowto()}>{t('tutorialCardGotIt')}</button></div>
  </aside>;

  if (!step) return null;
  return <aside className={`tutorial-card${step.done ? ' done' : ''}`} aria-live="polite" aria-label={t('tutorialCardAria')}>
    <details className="world-walkthrough" key={step.step}>
      <summary><span className="world-walkthrough-step">{t('tutorialCardWalkStep', { step: step.step, total: step.total })}</span><span>{step.done ? t('tutorialCardWellDone') : step.title}</span><span className="world-walkthrough-more">{t('tutorialCardGuide')}</span></summary>
      <div className="world-walkthrough-content">
    <div className="tutorial-head">
      <p className="tutorial-progress">{t(requiredByStory ? 'tutorialCardStoryProgress' : 'tutorialCardAria')} <b>{step.step}</b>/{step.total}</p>
      {!step.done && !requiredByStory && <button type="button" className="tutorial-quit" onClick={() => engine?.tutorialQuit()}>{t('tutorialCardQuit')}</button>}
    </div>
    <h2><kbd>{step.key}</kbd>{step.done ? t('tutorialCardWellDone') : step.title}</h2>
    {!step.done && <p className="tutorial-text">{step.text}</p>}
    {!step.done && <div className="tutorial-actions">
      {step.act && <button type="button" className="btn green" onClick={() => engine?.tutorialAct()}>{step.act}</button>}
      {!requiredByStory && <button type="button" className="btn" onClick={() => engine?.tutorialSkip()}>{t(step.step === step.total ? 'tutorialCardFinish' : 'tutorialCardSkip')}</button>}
    </div>}
      </div>
    </details>
  </aside>;
}
