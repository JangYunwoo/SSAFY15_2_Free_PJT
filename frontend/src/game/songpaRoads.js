// 두 주거 건물 사이 빈 띠로 단지 연결로만 정렬한다. 다른 도로 생성 순서는 유지한다.
export function alignSongpaResidentialRoads(roads) {
  const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.05;
  const lane=roads.find(r=>r.name==='실제 하위 도로'&&near(r.points[0],[129.5,120])&&near(r.points.at(-1),[132.208,108.528]));
  const north=roads.find(r=>r.name==='석촌호수로'&&near(r.points[0],[132.208,108.528])&&near(r.points[1],[130.3,108]));
  if(!lane||!north)return roads;
  lane.points=[[130.3,120],[130.3,108]];
  north.points=north.points.slice(1);
  return roads;
}
