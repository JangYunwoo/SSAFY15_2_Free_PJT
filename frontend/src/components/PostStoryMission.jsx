import { MasteryList } from './FinalePanel.jsx';
import { i18n, useI18n } from '../i18n.js';
import { localizeFinale, localizeMastery } from '../i18n/storyContent.js';

// 6장을 끝낸 뒤의 메인 미션 (표시만): 서버 막 코드 ACT3 → ACT4 → ACT5 → FINALE 를 6장 다음 '7막 · 서울의 부자가 되다' 의 세 단계로 보여 준다.
// 콘텐츠 스탬프 · 나만의 사업은 7막 최종 조건 7개 중 두 칸이라 같은 막 안의 앞 단계로 둔다. 판정과 막 이동은 서버(FinaleService · BusinessService)가 한다.
// 글은 번역 키 (postStory*): 7막 = postStoryAct · 서울의 부자가 되다 = postStoryTitle

const STAGES = {
  ACT3: { stage: 1, name: 'postStoryStagePassport', title: 'postStoryStagePassportTitle', condition: 'PASSPORT', objective: 'postStoryStagePassportObjective' },
  ACT4: { stage: 2, name: 'postStoryStageBusiness', title: 'postStoryStageBusinessTitle', condition: 'BUSINESS', objective: 'postStoryStageBusinessObjective' },
  ACT5: { stage: 3, name: 'postStoryStageFinal', title: 'postStoryTitle', condition: null },
  FINALE: { stage: 3, name: 'postStoryStageFinal', title: 'postStoryTitle', condition: null },
};

/** 조건 칩을 누르면 할 수 있는 일: 길 안내 종류(engine.guideMainStoryJob) 또는 카드 안 패널 (label = 번역 키) */
export const CONDITION_ACTIONS = {
  PREMIUM_APARTMENT: { guide: 'realty', label: 'postStoryGuideRealty' },
  RACING_MASTERY: { guide: 'game:racing', label: 'postStoryGuideRacing' },
  GAME_MASTERY: { guide: 'minigame', label: 'postStoryFindMinigame' },
  BATTLE_ROYALE: { guide: 'game:battleroyale', label: 'postStoryGuideBattle' },
  PASSPORT: { panel: 'passport', label: 'postStoryOpenPassport' },
  BUSINESS: { panel: 'business', label: 'postStoryViewBusiness' },
};

const ratio = (current, target) => (target > 0 ? Math.min(1, Math.max(0, current / target)) : 0);
const amount = (c) => (c.unit === 'Lv' ? `Lv ${c.current}/${c.target}` : `${Number(c.current || 0).toLocaleString()}/${Number(c.target || 0).toLocaleString()}${c.unit}`);

/**
 * 서버 최종 자격(FinaleService.View) → 메인 미션 카드 모양.
 * { act, stage, eyebrow, title, objective, progress, conditions, action, done }
 */
export function postStoryView(raw) {
  const { t } = i18n;
  const data = localizeFinale(raw, i18n.get());
  const q = data?.qualification;
  const conditions = q?.conditions || [];
  const act = t('postStoryAct');
  const title = t('postStoryTitle');
  if (!data) return { act, stage: null, eyebrow: `${act} · ${title}`, title,
    objective: t('postStoryLoading'), progress: null, conditions, action: null, done: false };
  if (data.completed || q?.act === 'FREE_PLAY') return { act: t('postStoryFinaleAct'), stage: null, eyebrow: t('postStoryFinaleEyebrow'), title: t('finaleTitle'),
    objective: t('postStoryFreePlay'), progress: null, conditions, action: { kind: 'replay', label: t('finaleReplay') }, done: true };
  const meta = STAGES[q?.act] || STAGES.ACT3;
  const metCount = conditions.filter((c) => c.met).length;
  const eyebrow = t('postStoryEyebrow', { act, stage: meta.stage, name: t(meta.name) });
  if (meta.condition) {
    const c = conditions.find((item) => item.code === meta.condition);
    const action = CONDITION_ACTIONS[meta.condition];
    return { act, stage: meta.stage, eyebrow, title: t(meta.title), objective: t(meta.objective),
      progress: c ? { label: c.title, value: amount(c), ratio: ratio(c.current, c.target) } : null,
      conditions, action: { kind: 'panel', panel: action.panel, label: t(action.label) }, done: false };
  }
  const next = conditions.find((c) => !c.met);
  const progress = { label: t('postStoryStageFinal'), value: t('postStoryCount', { count: metCount, total: conditions.length }), ratio: ratio(metCount, conditions.length) };
  if (q?.qualified) return { act, stage: 3, eyebrow, title, progress, conditions, done: false,
    objective: t('postStoryQualified'),
    action: data.enabled ? { kind: 'complete', label: t('finaleComplete') } : null };
  return { act, stage: 3, eyebrow, title, progress, conditions, done: false,
    objective: next?.blocker || t('postStoryRemaining'),
    action: next ? conditionAction(next.code) : null };
}

function conditionAction(code) {
  const action = CONDITION_ACTIONS[code];
  if (!action) return null;
  const label = i18n.t(action.label);
  return action.panel ? { kind: 'panel', panel: action.panel, label } : { kind: 'guide', guide: action.guide, label };
}

/** 고른 조건 칩 → 카드에 보여 줄 조건 설명과 할 일 */
export function conditionDetail(raw, code) {
  const data = localizeFinale(raw, i18n.get());
  const c = data?.qualification?.conditions?.find((item) => item.code === code);
  if (!c) return null;
  return { code, title: c.title, met: c.met, value: amount(c), ratio: ratio(c.current, c.target),
    objective: c.met ? i18n.t('postStoryConditionMet') : c.blocker || i18n.t('postStoryConditionFill'), action: c.met ? null : conditionAction(code) };
}

/**
 * 6장 이후 메인 미션 본문: 지금 할 일 카드(최대 3줄 + 진행 바) + 조건 칩(누르면 그 조건 설명).
 * 채운 조건은 "✓ N개 완료" 칩 하나로 줄인다.
 */
export function PostStoryMission({ view, data, selected = null, onSelect = () => {} }) {
  const { language, t } = useI18n();
  const detail = selected ? conditionDetail(data, selected) : null;
  const card = detail
    ? { eyebrow: t('postStoryEyebrowFinal', { act: view.act }), title: detail.title, objective: detail.objective, progress: { label: detail.title, value: detail.value, ratio: detail.ratio } }
    : view;
  const conditions = view.conditions || [];
  const met = conditions.filter((c) => c.met);
  const games = (data?.qualification?.masteries || []).map((g) => localizeMastery(g, language));
  return <>
    <section className="main-story-objective" aria-label={t('postStoryObjectiveAria')}>
      <span>{card.eyebrow}</span>
      <strong>{card.title}</strong>
      <p className="main-story-objective-text">{card.objective}</p>
      {card.progress && <div className="main-story-progress" role="group" aria-label={card.progress.label}>
        <span>{card.progress.label} <b>{card.progress.value}</b></span>
        <progress max={1} value={card.progress.ratio} aria-valuetext={card.progress.value} />
      </div>}
      {detail?.code === 'GAME_MASTERY' && games.length > 0 && <MasteryList games={games} />}
      {detail && <button type="button" className="main-story-detail-back" onClick={() => onSelect(null)}>← {t('postStoryBackToNow')}</button>}
    </section>
    {conditions.length > 0 && <ol className="main-story-jobs main-story-conditions" aria-label={t('postStoryConditionsAria', { act: t('postStoryAct') })}>
      {met.length > 0 && <li className="done summary" title={met.map((c) => c.title).join(' · ')}><span>✓</span>{t('postStoryMetCount', { count: met.length })}</li>}
      {conditions.filter((c) => !c.met).map((c) => <li key={c.code} className={selected === c.code ? 'active' : ''}>
        <button type="button" aria-pressed={selected === c.code} onClick={() => onSelect(selected === c.code ? null : c.code)}>
          <span>{c.unit === 'Lv' ? 'Lv' : '○'}</span>{c.title}
        </button>
      </li>)}
    </ol>}
  </>;
}
