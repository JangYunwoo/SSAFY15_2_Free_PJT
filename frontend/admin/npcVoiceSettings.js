export const NAMES = {
  seohyun: '민서현', yujin: '한유진', dohyun: '강도현', woojoo: '신우주', seoa: '윤서아', jinuk: '하진욱',
  actor: '나은재', catchball: '강민', chicken: '고판석', claw: '도태훈', fish: '마도윤',
  fruit: '오복순', garden: '한새봄', gunner: '권태풍', locks: '서하늘', parade: '라온',
};
export const OPTIONS = {
  gender: [['male', '남성'], ['female', '여성']],
  age: [['child', '어린이'], ['teenager', '청소년'], ['young_adult', '청년'], ['middle_aged', '중년'], ['elderly', '노년']],
  tone: [['very_low', '매우 낮음'], ['low', '낮음'], ['moderate', '보통'], ['high', '높음'], ['very_high', '매우 높음']],
  style: [['normal', '보통'], ['whisper', '속삭임']],
};
export const LABELS = { gender: '성별', age: '나이대', tone: '음높이 / 음색', style: '발성' };
export function validSettings(s) {
  return !!s && Object.entries(OPTIONS).every(([key, choices]) => choices.some(([value]) => value === s[key]))
    && typeof s.speed === 'number' && Number.isFinite(s.speed) && s.speed >= 0.5 && s.speed <= 2
    && Number.isInteger(s.seed) && s.seed >= 0 && s.seed <= 2147483647;
}
export function settingsChanged(saved, draft) {
  return ['gender', 'age', 'tone', 'style', 'speed', 'seed'].some((key) => saved[key] !== draft[key]);
}

export function candidateBatch(existing) {
  return existing.every(Boolean) ? [null, null, null] : [...existing];
}

export async function generateMissingCandidates(existing, request, onCandidate, isActive = () => true) {
  const candidates = [...existing];
  let failed = false;
  for (let variant = 0; variant < 3 && isActive(); variant++) {
    if (candidates[variant]) continue;
    try {
      const result = await request(variant);
      if (!result || typeof result.id !== 'string' || !result.id || typeof result.text !== 'string' || typeof result.audio !== 'string' || !result.audio) throw new Error('Invalid candidate');
      candidates[variant] = result;
      if (isActive()) onCandidate([...candidates]);
    } catch { failed = true; }
  }
  return failed;
}
