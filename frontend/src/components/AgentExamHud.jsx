import { useUi } from '../game/ui.js';
import '../styles/agentExam.css';

const SECTIONS = ['일시정지', '신호 지키기', '직각주차', 'S자 코스', '속도 제한', '종료선', '완주'];
export default function AgentExamHud({ engine }) {
  const state = useUi((s) => s.agentExams);
  const own = useUi((s) => s.licenseTest);
  if (own || !state?.items?.length) return null;
  const item = state.items.find((item) => item.playerId === state.selected);
  const exam = item?.exam;
  return <aside className="agent-exam-hud" aria-label="주민 면허시험">
    <label>주민 면허시험 <select value={state.selected ?? ''} onChange={(e) => engine?.selectAgentExam?.(e.target.value)}>
      <option value="">시험 안내 선택 ({state.items.length}명)</option>
      {state.items.map((item) => <option key={item.playerId} value={item.playerId}>{item.nickname}</option>)}
    </select></label>
    {exam && <div aria-live="polite"><strong>{SECTIONS[exam.mission] ?? '채점 중'}</strong>
      <span>{exam.score}점 · 남은 시간 {Math.max(0, Math.ceil(180 - exam.t))}초</span>
      <span>속도 {Math.round((exam.speed ?? 0) * 9)}km/h</span>
      {exam.mission === 1 && <span>{exam.light === 'green' ? '🟢 출발' : '🔴 정지'}</span>}
      {exam.mission === 2 && <span>지정 {exam.bay + 1}번 칸</span>}
      {exam.retry && <span>구간 재시도</span>}
      {exam.events?.filter((e) => e.state === 'now').map((e) => <span key={e.id}>{e.id === 'crosswalk' ? '횡단보도 양보' : e.id === 'hazard' ? '돌발 정지' : `${e.dir === 'left' ? '왼쪽' : '오른쪽'} 길로 진행`}</span>)}
      {exam.marks?.length > 0 && <small>최근 감점: {exam.marks.at(-1).why}</small>}
    </div>}
  </aside>;
}
