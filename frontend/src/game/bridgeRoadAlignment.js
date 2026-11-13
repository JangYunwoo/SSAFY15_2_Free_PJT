// 요청받은 두 진입로의 중심선. 그리는 도로와 차량 판정이 같은 곡선을 사용한다.
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.05;
function curve(a,b,c,d){
  return Array.from({length:17},(_,i)=>{const t=i/16,u=1-t;return [0,1].map(k=>u*u*u*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t*t*t*d[k]);});
}
function orient(roads,bridgeName,first,roadName){
  const bridge=roads.find(r=>r.kind==='bridge'&&r.name===bridgeName);if(!bridge)return null;
  const end=first?bridge.points[0]:bridge.points.at(-1),other=first?bridge.points.at(-1):bridge.points[0];
  const road=roads.find(r=>r!==bridge&&r.name===roadName&&(near(r.points[0],end)||near(r.points.at(-1),end)));if(!road)return null;
  const start=near(road.points[0],end),pts=start?road.points:[...road.points].reverse(),l=Math.hypot(end[0]-other[0],end[1]-other[1]);
  if(l<1e-6)return null;
  return {bridge,road,end,pts,start,dir:[(end[0]-other[0])/l,(end[1]-other[1])/l]};
}
function setPoints(o,pts){o.road.points=o.start?pts:pts.reverse();}
export function alignRequestedBridgeRoads(roads){
  const seongsu=orient(roads,'성수대교',false,'언주로');
  if(seongsu){
    const o=seongsu,index=o.pts.findIndex(p=>p[1]-o.end[1]>10);
    if(index>0&&index<o.pts.length-1){
      const old=o.pts[index],d=[old[0]+2.2,old[1]],next=o.pts[index+1],l=Math.hypot(next[0]-d[0],next[1]-d[1]);
      // 접속 앵커는 유지하되 좁은 도로의 오른쪽 경계를 다리 오른쪽 경계에 맞춘다.
      // 폭 차이만큼의 옆 이동은 다리 끝의 기존 노면 안에서 끝난다.
      const offset=Math.max(0,o.bridge.halfWidth-o.road.halfWidth);
      const edge=[o.end[0]+o.dir[1]*offset,o.end[1]-o.dir[0]*offset];
      const b=[edge[0]+o.dir[0]*3,edge[1]+o.dir[1]*3],c=[d[0]-(next[0]-d[0])/l*5,d[1]-(next[1]-d[1])/l*5];
      setPoints(o,[o.end.slice(),...curve(edge,b,c,d),...o.pts.slice(index+1)]);
    }
  }
  const gayang=orient(roads,'가양대교',true,'강변북로');
  if(gayang){
    const o=gayang;let left=10;
    for(let i=1;i<o.pts.length;i++){
      const a=o.pts[i-1],d=o.pts[i],l=Math.hypot(d[0]-a[0],d[1]-a[1]);
      if(l<1e-6)continue;
      if(left>l){left-=l;continue;}
      const q=[a[0]+(d[0]-a[0])*left/l,a[1]+(d[1]-a[1])*left/l];
      const b=[o.end[0]+o.dir[0]*3,o.end[1]+o.dir[1]*3],c=[q[0]-(d[0]-a[0])/l*3,q[1]-(d[1]-a[1])/l*3];
      setPoints(o,[...curve(o.end,b,c,q),...o.pts.slice(i)]);break;
    }
  }
  return roads;
}
