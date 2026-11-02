import { MasteryList } from './FinalePanel.jsx';

// 6장을 끝낸 뒤의 메인 미션 (표시만): 서버 막 코드 ACT3 → ACT4 → ACT5 → FINALE 를 6장 다음 '7막 · 서울의 부자가 되다' 의 세 단계로 보여 준다.
// 콘텐츠 스탬프 · 나만의 사업은 7막 최종 조건 7개 중 두 칸이라 같은 막 안의 앞 단계로 둔다. 판정과 막 이동은 서버(FinaleService · BusinessService)가 한다.
export const POST_STORY_ACT = '7막';
export const POST_STORY_TITLE = '서울의 부자가 되다';

const STAGES = {
  ACT3: { stage: 1, name: '콘텐츠 스탬프', title: '콘텐츠 스탬프 채우기', condition: 'PASSPORT', unit: '칸',
    objective: '아직 안 해 본 서울섬 콘텐츠를 체험해 스탬프 필수 칸을 모두 채우면 나만의 사업이 열려요.' },
  ACT4: { stage: 2, name: '나만의 사업', title: '나만의 사업 흑자 내기', condition: 'BUSINESS', unit: '회',
    objective: '한 업종으로 주간 정산 3번 중 2번 흑자를 내면 마지막 최종 조건 단계로 넘어가요.' },
  ACT5: { stage: 3, name: '최종 조건', title: POST_STORY_TITLE, condition: null, unit: '개' },
  FINALE: { stage: 3, name: '최종 조건', title: POST_STORY_TITLE, condition: null, unit: '개' },
};

/** 조건 칩을 누르면 할 수 있는 일: 길 안내 종류(engine.guideMainStoryJob) 또는 카드 안 패널 */
export const CONDITION_ACTIONS = {
  PREMIUM_APARTMENT: { guide: 'realty', label: '부동산으로 길 안내' },
  RACING_MASTERY: { guide: 'game:racing', label: '레이싱 센터로 길 안내' },
  GAME_MASTERY: { guide: 'minigame', label: '미니게임 찾기' },
  BATTLE_ROYALE: { guide: 'game:battleroyale', label: '배틀로얄로 길 안내' },
  PASSPORT: { panel: 'passport', label: '콘텐츠 스탬프 열기' },
  BUSINESS: { panel: 'business', label: '사업 보기' },
};

const ratio = (current, target) => (target > 0 ? Math.min(1, Math.max(0, current / target)) : 0);
const amount = (c) => (c.unit === 'Lv' ? `Lv ${c.current}/${c.target}` : `${Number(c.current || 0).toLocaleString()}/${Number(c.target || 0).toLocaleString()}${c.unit}`);

/**
 * 서버 최종 자격(FinaleService.View) → 메인 미션 카드 모양.
 * { act, stage, eyebrow, title, objective, progress, conditions, action, done }
 */
export function postStoryView(data) {
  const q = data?.qualification;
  const conditions = q?.conditions || [];
  if (!data) return { act: POST_STORY_ACT, stage: null, eyebrow: `${POST_STORY_ACT} · ${POST_STORY_TITLE}`, title: POST_STORY_TITLE,
    objective: '다음 목표를 불러오는 중이에요.', progress: null, conditions, action: null, done: false };
  if (data.completed || q?.act === 'FREE_PLAY') return { act: '피날레', stage: null, eyebrow: '피날레 · 본편 완료', title: '서울에서 살아낸 나의 이야기',
    objective: '본편 완료! 이제 자유 플레이예요. 엔딩은 언제든 다시 볼 수 있어요.', progress: null, conditions, action: { kind: 'replay', label: '엔딩 다시 보기' }, done: true };
  const meta = STAGES[q?.act] || STAGES.ACT3;
  const metCount = conditions.filter((c) => c.met).length;
  const eyebrow = `${POST_STORY_ACT} · ${meta.stage}/3 ${meta.name}`;
  if (meta.condition) {
    const c = conditions.find((item) => item.code === meta.condition);
    const action = CONDITION_ACTIONS[meta.condition];
    return { act: POST_STORY_ACT, stage: meta.stage, eyebrow, title: meta.title, objective: meta.objective,
      progress: c ? { label: c.title, value: amount(c), ratio: ratio(c.current, c.target) } : null,
      conditions, action: { kind: 'panel', panel: action.panel, label: action.label }, done: false };
  }
  const next = conditions.find((c) => !c.met);
  const progress = { label: '최종 조건', value: `${metCount}/${conditions.length}개`, ratio: ratio(metCount, conditions.length) };
  if (q?.qualified) return { act: POST_STORY_ACT, stage: 3, eyebrow, title: POST_STORY_TITLE, progress, conditions, done: false,
    objective: '최종 조건을 모두 채웠어요! 본편을 완료하고 엔딩을 보세요.',
    action: data.enabled ? { kind: 'complete', label: '본편 완료하고 엔딩 보기' } : null };
  return { act: POST_STORY_ACT, stage: 3, eyebrow, title: POST_STORY_TITLE, progress, conditions, done: false,
    objective: next?.blocker || '아래 조건을 모두 채우면 본편을 완료할 수 있어요.',
    action: next ? conditionAction(next.code) : null };
}

function conditionAction(code) {
  const action = CONDITION_ACTIONS[code];
  if (!action) return null;
  return action.panel ? { kind: 'panel', panel: action.panel, label: action.label } : { kind: 'guide', guide: action.guide, label: action.label };
}

/** 고른 조건 칩 → 카드에 보여 줄 조건 설명과 할 일 */
export function conditionDetail(data, code) {
  const c = data?.qualification?.conditions?.find((item) => item.code === code);
  if (!c) return null;
  return { code, title: c.title, met: c.met, value: amount(c), ratio: ratio(c.current, c.target),
    objective: c.met ? '이 조건은 채웠어요.' : c.blocker || '조건을 채워 주세요.', action: c.met ? null : conditionAction(code) };
}

/**
 * 6장 이후 메인 미션 본문: 지금 할 일 카드(최대 3줄 + 진행 바) + 조건 칩(누르면 그 조건 설명).
 * 채운 조건은 "✓ N개 완료" 칩 하나로 줄인다.
 */
export function PostStoryMission({ view, data, selected = null, onSelect = () => {}, textOpen = false, onText = () => {} }) {
  const detail = selected ? conditionDetail(data, selected) : null;
  const card = detail
    ? { eyebrow: `${view.act} · 최종 조건`, title: detail.title, objective: detail.objective, progress: { label: detail.title, value: detail.value, ratio: detail.ratio } }
    : view;
  const conditions = view.conditions || [];
  const met = conditions.filter((c) => c.met);
  const games = data?.qualification?.masteries || [];
  return <>
    <section className="main-story-objective" aria-label="현재 메인 미션 목표">
      <span>{card.eyebrow}</span>
      <strong>{card.title}</strong>
      <p className={`main-story-objective-text${textOpen ? ' open' : ''}`} title={card.objective} onClick={onText}>{card.objective}</p>
      {card.progress && <div className="main-story-progress" role="group" aria-label={card.progress.label}>
        <span>{card.progress.label} <b>{card.progress.value}</b></span>
        <progress max={1} value={card.progress.ratio} aria-valuetext={card.progress.value} />
      </div>}
      {detail?.code === 'GAME_MASTERY' && games.length > 0 && <MasteryList games={games} />}
      {detail && <button type="button" className="main-story-detail-back" onClick={() => onSelect(null)}>← 지금 할 일 보기</button>}
    </section>
    {conditions.length > 0 && <ol className="main-story-jobs main-story-conditions" aria-label={`${POST_STORY_ACT} 최종 조건`}>
      {met.length > 0 && <li className="done summary" title={met.map((c) => c.title).join(' · ')}><span>✓</span>{met.length}개 완료</li>}
      {conditions.filter((c) => !c.met).map((c) => <li key={c.code} className={selected === c.code ? 'active' : ''}>
        <button type="button" aria-pressed={selected === c.code} onClick={() => onSelect(selected === c.code ? null : c.code)}>
          <span>{c.unit === 'Lv' ? 'Lv' : '○'}</span>{c.title}
        </button>
      </li>)}
    </ol>}
  </>;
}
