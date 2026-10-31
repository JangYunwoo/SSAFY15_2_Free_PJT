// 🎬 피날레 장면 그림 (따로 불러오는 묶음 = 엔딩 "영상" 자원). 불러오기에 실패하면 FinaleEnding 이 정적 요약으로 바꾼다.
//  검수된 고정 장면만 쓴다 (AI 생성 없음). 장면 키는 finaleEnding.buildEndingScenes 의 scene 값.
const ART = {
  arrival: { sky: 'dawn', props: ['🏯', '🚶', '🌳'], ground: '광화문광장' },
  firstMoney: { sky: 'day', props: ['🛵', '🎣', '🥕', '💰'], ground: '노량진 · 농부의마켓' },
  homeCar: { sky: 'day', props: ['🚗', '🏠', '🔑'], ground: '부릉이 매장 · 내 집' },
  montage: { sky: 'sunset', props: ['🏎️', '🏁', '🎯', '🦆', '🏗️', '🎰'], ground: '서울섬 곳곳' },
  business: { sky: 'sunset', props: ['🏢', '📈', '🧾'], ground: '나의 사업장' },
  penthouse: { sky: 'night', props: ['🌃', '🏙️', '🥂'], ground: '프리미엄 아파트' },
  records: { sky: 'night', props: ['📜', '⭐', '🏆'], ground: '나의 기록' },
  closing: { sky: 'night', props: ['✨', '🌉', '✨'], ground: '동글스울' },
};

export default function FinaleScene({ scene, n }) {
  const art = ART[scene] || ART.closing;
  return (
    <div className={`finale-scene sky-${art.sky}`} aria-hidden="true">
      <div className="finale-stars" />
      <div className="finale-skyline" />
      <div className="finale-props">
        {art.props.map((p, i) => <span key={`${n}-${i}`} style={{ animationDelay: `${0.25 + i * 0.35}s` }}>{p}</span>)}
      </div>
      <div className="finale-ground">{art.ground}</div>
    </div>
  );
}
