// 관리자 메인 스토리 차수 ON/OFF (ON = 깬 차수)
//  N을 켜면 1~N 모두 ON (다음 차수 처음으로) · N을 끄면 N~6 모두 OFF (N차 처음으로)
export const clearedChapters = (story) => (story.status === 'COMPLETED' ? 6 : Math.max(0, story.currentChapter - 1));
// 서버 재시작 차수: 1~6 = 그 차수 처음 · 7 = 1~6차 모두 깬 상태(완료)
export const chapterToggleTarget = (cleared, chapter) => (chapter <= cleared ? chapter : chapter + 1);
