// 다리 접속부 외관만 다듬는다. 교통 그래프·상판·이동 판정은 변경하지 않는다.
import { HX, HZ } from './mapConst.js';
import { segDist, capDist } from './roadData.js';

export const TAPER_LEN = 5.5, TAPER_STEPS = 16, BRIDGE_FILLET = .9;
// 사용자가 선택한 진입부만 보정한다. 다른 진입부는 기존 알고리즘을 그대로 사용한다.
export const BRIDGE_APPROACH_EDITS = Object.freeze([
  {name:'양화대교',first:true,trimSide:1},
  {name:'반포대교',first:false,trimSide:1},
  {name:'성수대교',first:false,continuationName:'도산대로',preserveEdges:true},
  {name:'가양대교',first:true,length:5.5,maxAngle:105},
  {name:'가양대교',first:false,trimSide:-1},
]);
const editFor=(bridge,first)=>BRIDGE_APPROACH_EDITS.find(e=>e.name===bridge.name&&e.first===first);
const near = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])<.05;
const length = pts => pts.slice(1).reduce((s,p,i)=>s+Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]),0);
const source = r => r.points || r.curve;
function pointAt(pts,s){
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(l<1e-6)continue;
    if(s<=l)return {p:[a[0]+(b[0]-a[0])*s/l,a[1]+(b[1]-a[1])*s/l],dir:[(b[0]-a[0])/l,(b[1]-a[1])/l]};
    s-=l;
  }
  return {p:pts.at(-1).slice(),dir:[0,0]};
}
export function bridgeConnections(curves){
  const out=[];
  for(const bridge of curves.filter(r=>r.kind==='bridge'))for(const first of [true,false]){
    // 그리는 끝이 짧아져도 접속은 원래 앵커를 기준으로 찾는다.
    const original=source(bridge),end=first?original[0]:original.at(-1),other=first?original.at(-1):original[0];
    const len=Math.hypot(end[0]-other[0],end[1]-other[1]);if(len<1e-6)continue;
    const dir=[(end[0]-other[0])/len,(end[1]-other[1])/len];
    const branches=[];
    for(const road of curves){
      if(road===bridge||road.kind==='bridge')continue;
      const originalRoad=source(road),atStart=near(originalRoad[0],end);
      if(!atStart&&!near(originalRoad.at(-1),end))continue;
      const pts=(atStart?road.curve:[...road.curve].reverse()).map(p=>p.slice());
      const tangent=pointAt(pts,Math.min(1,length(pts))).dir;
      const angle=Math.acos(Math.max(-1,Math.min(1,tangent[0]*dir[0]+tangent[1]*dir[1])));
      branches.push({road,pts,angle});
    }
    const edit=editFor(bridge,first);
    const continuation=branches.filter(b=>(!edit?.continuationName||b.road.name===edit.continuationName)&&b.angle<=(edit?.maxAngle??70)*Math.PI/180&&b.road.halfWidth<bridge.halfWidth-.01&&length(b.pts)>1.2).sort((a,b)=>a.angle-b.angle)[0]||null;
    out.push({bridge,end,dir,first,branches,continuation,edit});
  }
  return out;
}
export function bridgeTapers(curves){
  const out=legacyBridgeTapers(curves);
  for(const join of bridgeConnections(curves)){
    const b=join.continuation;if(!join.edit||!b)continue;
    const span=Math.min(join.edit.length??TAPER_LEN,length(b.pts)*.45),target=pointAt(b.pts,span),lead=Math.min(join.edit.lead??1.2,span*.3);
    const a=join.end,d=target.p,p=[a[0]+join.dir[0]*lead,a[1]+join.dir[1]*lead],q=[d[0]-target.dir[0]*lead,d[1]-target.dir[1]*lead];
    const curve=[],halfWidths=[],arc=[0];
    for(let i=0;i<=TAPER_STEPS;i++){
      const t=i/TAPER_STEPS,u=1-t;
      const v=[0,1].map(k=>u*u*u*a[k]+3*u*u*t*p[k]+3*u*t*t*q[k]+t*t*t*d[k]);curve.push(v);
      halfWidths.push(join.bridge.halfWidth+(b.road.halfWidth-join.bridge.halfWidth)*t*t*(3-2*t));
      if(i)arc.push(arc.at(-1)+Math.hypot(v[0]-curve[i-1][0],v[1]-curve[i-1][1]));
    }
    out.push({kind:'connector',taper:true,name:'다리 곡선 진입부',bridgeName:join.bridge.name,bridgeEnd:join.first?'north':'south',halfWidth:join.bridge.halfWidth,halfWidths,lanes:2,curve,arc});
  }
  return out;
}

// 이전 버전의 단일 접속부 보정. 선택하지 않은 다리의 모양을 픽셀까지 보존한다.
function legacyBridgeTapers(curves){
  const out=[];
  for(const b of curves)if(b.kind==='bridge')for(const [first,E]of[[true,b.curve[0]],[false,b.curve.at(-1)]]){
    if(editFor(b,first))continue;
    const attached=curves.filter(r=>r!==b&&r.kind!=='bridge'&&(near(r.curve[0],E)||near(r.curve.at(-1),E)));
    if(attached.length!==1)continue;
    const r=attached[0],pts=near(r.curve[0],E)?r.curve:[...r.curve].reverse();
    for(let i=0;i<6;i++){
      const p=pointAt(pts,3*i/6).p,q=pointAt(pts,3*(i+1)/6).p,hw=b.halfWidth+(r.halfWidth-b.halfWidth)*(i+.5)/6;
      out.push({kind:'connector',taper:true,name:'다리 끝 깔때기',halfWidth:hw,lanes:2,curve:[p,q],arc:[0,Math.hypot(q[0]-p[0],q[1]-p[1])]});
    }
  }
  return out;
}

// T자·갈림길의 모서리만 최대 0.225칸 둥글린다. 길을 늘리거나 넓은 원형 교차로를 만들지 않는다.
export function roundBridgeJunctions(roads,e,W,H,P){
  const real=roads.filter(r=>!r.taper);
  for(const join of bridgeConnections(real)){
    const {bridge,end,branches,edit}=join;
    if(!edit||!branches.length)continue;
    const a=bridge.curve[0],b=bridge.curve.at(-1),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),radius=bridge.halfWidth+2;
    const x0=Math.max(0,Math.floor((end[0]+HX-radius)*P)),x1=Math.min(W-1,Math.ceil((end[0]+HX+radius)*P));
    const y0=Math.max(0,Math.floor((end[1]+HZ-radius)*P)),y1=Math.min(H-1,Math.ceil((end[1]+HZ+radius)*P));
    const clip=edit.trimSide&&join.continuation;
    const target=clip?pointAt(clip.pts,Math.min(edit.length??TAPER_LEN,length(clip.pts)*.45)).p:null;
    const rx=join.dir[1],rz=-join.dir[0],reach=target?(target[0]-end[0])*join.dir[0]+(target[1]-end[1])*join.dir[1]:0;
    const segments=[];
    if(clip)for(const r of real)for(let i=1;i<r.curve.length;i++){
      const a=r.curve[i-1],b=r.curve[i],pad=radius+r.halfWidth+.6;
      if(Math.max(a[0],b[0])<end[0]-pad||Math.min(a[0],b[0])>end[0]+pad||Math.max(a[1],b[1])<end[1]-pad||Math.min(a[1],b[1])>end[1]+pad)continue;
      segments.push({a,b,hw:r.halfWidth,cutA:r.caps==='flat'&&i===1,cutB:r.caps==='flat'&&i===r.curve.length-1});
    }
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const px=(x+.5)/P-HX,pz=(y+.5)/P-HZ,along=((px-a[0])*dx+(pz-a[1])*dz)/len;
      const u=Math.abs(along-len/2)-len/2,v=Math.abs(((px-a[0])*dz-(pz-a[1])*dx)/len)-bridge.halfWidth;
      const da=Math.hypot(Math.max(u,0),Math.max(v,0))+Math.min(Math.max(u,v),0);
      let db=Infinity;
      for(const c of branches)for(let i=1;i<c.pts.length;i++)db=Math.min(db,segDist(px,pz,...c.pts[i-1],...c.pts[i])-c.road.halfWidth);
      const h=Math.max(BRIDGE_FILLET-Math.abs(da-db),0)/BRIDGE_FILLET,k=y*W+x;
      // 잘라낸 다리 직사각형을 복원하지 않고 기존 윤곽만 둥글린다.
      // 성수대교는 곡선 진입부 자체의 윤곽을 유지해 양쪽에 둥글림 혹이 생기지 않게 한다.
      if(!edit.preserveEdges)e[k]-=h*h*BRIDGE_FILLET*.25;
      if(clip){
        const forward=(px-end[0])*join.dir[0]+(pz-end[1])*join.dir[1];
        if(forward>0&&forward<reach){
          const t=forward/reach,bound=bridge.halfWidth+(edit.trimSide*((target[0]-end[0])*rx+(target[1]-end[1])*rz)+clip.road.halfWidth-bridge.halfWidth)*t*t*(3-2*t);
          const cross=edit.trimSide*((px-end[0])*rx+(pz-end[1])*rz),edge=cross-bound;
          if(edge>e[k]){
            let original=.6;
            for(const s of segments)original=Math.min(original,capDist(px,pz,...s.a,...s.b,s.cutA,s.cutB)-s.hw);
            e[k]=Math.min(original,edge);
          }
        }
      }
    }
  }
}
