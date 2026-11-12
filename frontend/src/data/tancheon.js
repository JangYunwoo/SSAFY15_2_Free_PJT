// 섬 좌표의 기존 탄천 중심선. 하천과 강남 도심 포장이 같은 강둑 기준을 공유한다.
export const TANCHEON_POINTS = Object.freeze([
  [122.6,131.1],[114.5,114],[103.7,98.1],[95,88.3],[87,86.6],
  [84.2,84.6],[83.6,78],[83.2,70],[82.9,36.6],
].map(Object.freeze));

export function westOfTancheon(x,z){
  for(let i=1;i<TANCHEON_POINTS.length;i++){
    const [ax,az]=TANCHEON_POINTS[i-1],[bx,bz]=TANCHEON_POINTS[i];
    if(z>=Math.min(az,bz)&&z<=Math.max(az,bz))return x<ax+(bx-ax)*(z-az)/(bz-az);
  }
  return true;
}
