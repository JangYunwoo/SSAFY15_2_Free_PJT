// 맵 외관과 자연물 배치가 함께 사용하는 공사장 위치·보행로 범위.
export const ARENA_SITE={siteId:'gwanghwa-site',name:'서울아레나 건설 현장',x:83,z:-111,zoneRadius:10,reach:1.2};
export const ARENA_ENTRY={x:0,z:6.2};
export const ARENA_MAP_SCALE=1.65;
const FLOWER_CLEAR={x0:-8.25,x1:7,z0:-6,z1:6.7};

export function insideArenaFlowerClearance(x,z){
  const dx=x-ARENA_SITE.x,dz=z-ARENA_SITE.z,pad=.4;
  return dx>=FLOWER_CLEAR.x0-pad&&dx<=FLOWER_CLEAR.x1+pad
    &&dz>=FLOWER_CLEAR.z0-pad&&dz<=FLOWER_CLEAR.z1+pad;
}
