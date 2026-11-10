// Shared triangle convention: (00,10,11) and (00,11,01); Y up.
let surface=null;
export function setBattleTerrain(data){
 if(!data||data.heights.length!==data.grid**2||!data.heights.every(Number.isFinite))throw new Error('지형 높이 데이터가 올바르지 않습니다.');
 surface=data;
}
export function battleHeight(x,z){
 return battleHeightAt(surface,x,z);
}
export function battleHeightAt(field,x,z){
 if(!field)return 0;
 const {grid:n,step_m:s,origin_xz:o,heights:h}=field;
 const gx=Math.max(0,Math.min(n-1.0000001,(x-o[0])/s)),gz=Math.max(0,Math.min(n-1.0000001,(z-o[1])/s));
 const ix=Math.floor(gx),iz=Math.floor(gz),u=gx-ix,v=gz-iz,i=iz*n+ix;
 return v>=u?h[i]+(h[i+n]-h[i])*v+(h[i+n+1]-h[i+n])*u:h[i]+(h[i+1]-h[i])*u+(h[i+n+1]-h[i+1])*v;
}
/** Exact piecewise-linear ray/heightfield intersection, split on grid and triangle edges. */
export function battleGroundHit(a,b){
 if(!surface){return a.y<=0?0:b.y<=0?a.y/(a.y-b.y):Infinity;}
 const {step_m:s,origin_xz:o}=surface,dx=b.x-a.x,dz=b.z-a.z,dy=b.y-a.y,ts=[0,1];
 for(const [start,delta,origin]of [[a.x,dx,o[0]],[a.z,dz,o[1]]])if(Math.abs(delta)>1e-10){
  const lo=Math.min(start,start+delta),hi=Math.max(start,start+delta);
  for(let k=Math.floor((lo-origin)/s)+1;k<=(hi-origin)/s;k++){const t=(origin+k*s-start)/delta;if(t>0&&t<1)ts.push(t);}
 }
 ts.sort((x,y)=>x-y);
 const clearance=t=>a.y+dy*t-battleHeight(a.x+dx*t,a.z+dz*t);
 for(let i=1;i<ts.length;i++){
  const lo=ts[i-1],hi=ts[i],mid=(lo+hi)/2,x=a.x+dx*mid,z=a.z+dz*mid;
  const cx=o[0]+Math.floor((x-o[0])/s)*s,cz=o[1]+Math.floor((z-o[1])/s)*s;
  const diagonal=Math.abs(dz-dx)>1e-10?(a.x-cx-a.z+cz)/(dz-dx):Infinity;
  const parts=diagonal>lo&&diagonal<hi?[lo,diagonal,hi]:[lo,hi];
  for(let j=1;j<parts.length;j++){const t0=parts[j-1],t1=parts[j],c0=clearance(t0),c1=clearance(t1);if(c0<=0)return t0;if(c1<=0)return t0+(t1-t0)*c0/(c0-c1);}
 }
 return Infinity;
}
