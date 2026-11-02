// 관리자 메인 스토리 차수 ON/OFF (ON = 깬 차수)
//  N을 켜면 1~N 모두 ON (다음 차수 처음으로) · N을 끄면 N~6 모두 OFF (N차 처음으로)
export const clearedChapters = (story) => (story.status === 'COMPLETED' ? 6 : Math.max(0, story.currentChapter - 1));
// 서버 재시작 차수: 1~6 = 그 차수 처음 · 7 = 1~6차 모두 깬 상태(완료)
export const chapterToggleTarget = (cleared, chapter) => (chapter <= cleared ? chapter : chapter + 1);

// 단계 이동 (2번작업 9단계): 서버 inspect 의 moveTargets → 선택지 · 요청 본문. 값은 "장:단계" 또는 막 코드.
export const moveOptions = (targets) => {
  if (!targets) return [];
  const chapters = Object.keys(targets.chapters || {}).map(Number).sort((a, b) => a - b);
  return [
    ...chapters.flatMap((c) => targets.chapters[c].map((step) => ({ value: `${c}:${step}`, label: `${c}장 · ${step}` }))),
    ...(targets.acts || []).map((act) => ({ value: act, label: `6장 이후 · ${act}` })),
  ];
};
export const moveTarget = (value) => {
  if (!value) return null;
  const [chapter, step] = value.split(':');
  return step ? { chapter: Number(chapter), step } : { act: value };
};
