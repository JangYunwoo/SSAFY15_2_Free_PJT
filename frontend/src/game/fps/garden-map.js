const solid = (id, x, y, z, width, height, depth, kind, color, extra = {}) => ({ id, x, y, z, width, height, depth, kind, color, destructible: false, ...extra });

function roundSolid(id,x,y,z,radius,height,kind,color) {
  const vertices=[],indices=[],segments=32;
  for(const side of [-1,1]){
    vertices.push(x,y+side*height/2,z);
    for(let i=0;i<segments;i++)vertices.push(x+Math.cos(i/segments*Math.PI*2)*radius,y+side*height/2,z+Math.sin(i/segments*Math.PI*2)*radius);
  }
  for(let i=0;i<segments;i++){
    const a=i+1,b=(i+1)%segments+1,c=a+segments+1,d=b+segments+1;
    indices.push(0,a,b,segments+1,d,c,a,c,b,b,c,d);
  }
  return solid(id,x,y,z,radius*2,height,radius*2,kind,color,{geometry:{vertices,indices}});
}

function hill(id, x, z, radius, height, color) {
  const vertices = [], indices = [], rings = 8, segments = 40;
  for (let ring = 0; ring <= rings; ring++) {
    const distance = radius * ring / rings;
    const y = height * Math.min(1, (radius - distance) / (radius * .72));
    for (let segment = 0; segment <= segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      vertices.push(x + Math.cos(angle) * distance, y, z + Math.sin(angle) * distance);
    }
  }
  for (let ring = 0; ring < rings; ring++) for (let segment = 0; segment < segments; segment++) {
    const a = ring * (segments + 1) + segment, b = a + segments + 1;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return solid(id, x, height / 2, z, radius * 2, height, radius * 2, 'hill', color, { radius, geometry: { vertices, indices } });
}

function bridge(id, x) {
  const width = 6, z = 83, vertices = [], indices = [];
  const sections = [[-11, 0], [-7, .2], [7, .2], [11, 0]];
  for (const [offset, y] of sections) vertices.push(x - width / 2, y, z + offset, x + width / 2, y, z + offset);
  for (let i = 0; i < sections.length - 1; i++) { const a = i * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  return solid(id, x, .1, z, width, .2, 22, 'bridge', '#b98a56', { geometry: { vertices, indices } });
}

const hills = [hill('garden-hill-3m', -35, -111, 30, 3, '#8fbc69'), hill('garden-hill-5m', 65, -114, 33, 5, '#9bc16d')];
const buildings = [
  solid('garden-townhall', 5, 1.65, -48, 38, 3.3, 20, 'building', '#efcf9e', { label: '동글 정원', roofColor: '#7964ba', facade: 'south' }),
  solid('garden-bakery', -112, 4, -48, 20, 8, 19, 'building', '#edbc81', { label: '동글 빵집', roofColor: '#ee94a4', facade: 'east' }),
  solid('garden-flower-shop', -90, 2.4, -7, 15, 4.8, 14, 'building', '#f0d59a', { label: '꽃과 하루', roofColor: '#6d9e88', facade: 'east' }),
  solid('garden-cafe', -88, 2.8, 36, 19, 5.6, 16, 'building', '#eac5a0', { label: '동글 다방', roofColor: '#80afaa', facade: 'east' }),
  solid('garden-cottage', -121, 3, 60, 20, 6, 17, 'building', '#e2c38c', { label: '숲속 쉼터', roofColor: '#55766b', facade: 'south' }),
  solid('garden-east-shop', 102, 2.8, -46, 22, 5.6, 16, 'building', '#edd5a2', { label: '정원 상점', roofColor: '#e59aa4', facade: 'south' }),
  solid('garden-information', 88, 2.6, 16, 12, 5.2, 10, 'building', '#ae7e46', { label: '안내소', roofColor: '#6a7357', facade: 'south' }),
  solid('garden-east-kiosk', 120, 2.2, 45, 13, 4.4, 12, 'building', '#e8c496', { label: '산책 매점', roofColor: '#a38271', facade: 'south' }),
  solid('garden-south-cottage', 119, 2.5, 110, 15, 5, 13, 'building', '#e7c89a', { label: '나무 공방', roofColor: '#6f8871', facade: 'south' }),
];
const covers = [
  ...[
    [-39,-18,2,9,2.1],[42,-18,2,10,2.1],[-25,-29,12,2,1.2],[31,-29,12,2,1.2],
    [-34,3,2,10,1.2],[38,23,2,11,1.2],[-25,46,13,2,1.2],[16,49,13,2,1.2],
    [-53,-58,2,10,1.3],[-53,-1,2,8,1.2],[-102,17,11,2,1.2],[-115,-28,12,2,1.2],
    [-115,43,11,2,1.2],[-93,59,10,2,1.2],[85,-31,9,2,1.2],[119,-25,2,10,1.2],
    [92,43,10,2,1.2],[120,25,2,9,1.2],[52,57,10,2,1.2],[-53,66,9,2,1.2],
    [-89,-98,2,10,1.2],[111,-111,12,2,1.2],[-52,-91,8,2,1.2],[34,-92,8,2,1.2],
  ].map(([x,z,width,depth,height],i) => solid(`garden-bed-wall-${i}`,x,height/2,z,width,height,depth,'planter','#d7c49e')),
  solid('garden-central-cover-west', -24, .6, -1, 12, 1.2, 2.2, 'planter', '#dcc39b'),
  solid('garden-central-cover-east', 34, .6, 40, 12, 1.2, 2.2, 'planter', '#dcc39b'),
  solid('garden-plaza-cover', 60, .6, -9, 9, 1.2, 2, 'planter', '#dcc39b'),
  solid('garden-west-planter', -59, .55, 37, 2.2, 1.1, 10, 'planter', '#d9bd92'),
  roundSolid('garden-fountain',5,.38,15,3.75,.76,'fountain','#ead9b0'),
  solid('garden-east-panel-1', 103, 1.2, -10, 5, 2.4, .35, 'wall', '#e7b99a', { destructible: true }),
  solid('garden-east-panel-2', 107, 1.2, 65, 5, 2.4, .35, 'wall', '#e7b99a', { destructible: true }),
];
const paths = [
  { id: 'garden-main-north', points: [[-141,-56],[-113,-78],[-77,-91],[-36,-78],[8,-85],[57,-76],[110,-88],[137,-52]], width: 7, color: '#e7d5b4' },
  { id: 'garden-main-center', points: [[-143,24],[-113,6],[-73,15],[-43,11],[-21,32],[15,34],[30,12],[64,2],[103,-1],[136,14]], width: 7, color: '#e6d2ad' },
  { id: 'garden-main-south', points: [[-139,62],[-112,70],[-80,64],[-42,70],[0,69],[43,71],[77,63],[116,71],[137,60]], width: 6, color: '#e8d5b1' },
  { id: 'garden-west-alley', points: [[-72,-81],[-68,-41],[-66,2],[-62,49],[-65,73]], width: 8, color: '#e6ceaa' },
  { id: 'garden-east-alley', points: [[72,-78],[70,-43],[69,-12],[69,27],[69,66]], width: 8, color: '#e6ceaa' },
  { id: 'garden-townhall-walk', points: [[5,-37],[5,-13],[5,10]], width: 10, color: '#dcb595' },
  { id: 'garden-forest-trail', points: [[-133,111],[-102,126],[-58,119],[-21,136],[15,118],[52,129],[92,115],[137,132]], width: 5, color: '#dec8a4' },
  ...[-95,0,95].map(x => ({ id: `garden-bridge-path-${x}`, points: [[x,63],[x,72],[x,94],[x,121]], width: 6, color: '#e5cfac' })),
];
const trees = [];
for (let i = 0; i < 32; i++) {
  const x = -144 + i % 16 * 19.2, z = i < 16 ? 145 : -147;
  trees.push({ id: `garden-edge-tree-${i}`, x, z, trunkRadius: .6, height: 8 + i % 3, crownRadius: 4.3, color: i % 5 === 0 ? '#efa7bd' : '#76aa60' });
}
for (let i = 0; i < 22; i++) {
  const x = -143 + i % 11 * 27, z = i < 11 ? 104 : 132;
  if (Math.abs(x - 119) < 17 && z < 120 || [-95,0,95].some(bridgeX => Math.abs(x - bridgeX) < 6)) continue;
  trees.push({ id: `garden-forest-tree-${i}`, x, z, trunkRadius: .6, height: 7 + i % 4, crownRadius: 4 + i % 2, color: i % 4 === 0 ? '#efacbf' : i % 3 === 0 ? '#d7c665' : '#81af68' });
}
for (const [i,[x,z]] of [[-139,-105],[-126,-20],[-143,8],[-43,-48],[-40,48],[40,-41],[49,41],[126,-110],[134,-19],[138,43],[-18,-76],[26,-77],[-111,-112]].entries()) {
  trees.push({ id: `garden-courtyard-tree-${i}`, x, z, trunkRadius: .55, height: 7.5, crownRadius: 4.2, color: i % 3 ? '#87b46e' : '#f0adbf' });
}
const benches = [[-36,20],[39,9],[-108,-78],[81,43],[-48,121],[47,115]].map(([x,z],i) => solid(`garden-bench-${i}`,x,.34,z,3,.68,1,'bench','#a87f54'));
const bridges = [-95,0,95].map((x,i) => bridge(`garden-bridge-${i}`,x));
const flowers = [[-24,-5,13,3],[34,44,13,3],[-31,-25,7,5],[36,-23,7,5],[-42,54,12,4],[46,54,13,4],[59,-12,10,2],[-20,110,10,4],[58,105,9,3]].map(([x,z,width,depth],i) => ({x,z,width,depth,color:['#ef91a9','#f2d170','#f5b4c2'][i%3]}));
const spawns = [
  { id: 'spawn-1', x: -110, y: 0, z: -95, yaw: -Math.PI / 2 },
  { id: 'spawn-2', x: 112, y: 0, z: -95, yaw: Math.PI / 2 },
  { id: 'spawn-3', x: -75, y: 0, z: -18, yaw: -Math.PI / 2 },
  { id: 'spawn-4', x: 75, y: 0, z: -18, yaw: Math.PI / 2 },
  { id: 'spawn-5', x: -75, y: 0, z: 62, yaw: -Math.PI / 2 },
  { id: 'spawn-6', x: 75, y: 0, z: 62, yaw: Math.PI / 2 },
  { id: 'spawn-7', x: -112, y: 0, z: 119, yaw: 0 },
  { id: 'spawn-8', x: 112, y: 0, z: 119, yaw: Math.PI / 2 },
];
function pathDistance(x,z,points) {
  return Math.min(...points.slice(1).map(([bx,bz],i) => {
    const [ax,az]=points[i],dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-ax-t*dx,z-az-t*dz);
  }));
}
for (let row=0;row<24;row++) for (let column=0;column<24;column++) {
  const x=-145+column*12.5+Math.sin(row*7+column*3)*3,z=-144+row*12.4+Math.cos(column*5+row)*3;
  if (Math.abs(x)<52 && z>-78 && z<73 || z>71 && z<98) continue;
  if (spawns.some(spawn=>Math.hypot(x-spawn.x,z-spawn.z)<11)) continue;
  if (paths.some(path=>pathDistance(x,z,path.points)<path.width/2+5)) continue;
  if (hills.some(hill=>Math.hypot(x-hill.x,z-hill.z)<hill.radius+4)) continue;
  if ([...buildings,...covers,...benches].some(item=>Math.abs(x-item.x)<item.width/2+5 && Math.abs(z-item.z)<item.depth/2+5)) continue;
  if (trees.some(tree=>Math.hypot(x-tree.x,z-tree.z)<9)) continue;
  const i=trees.length;
  trees.push({id:`garden-grove-tree-${row}-${column}`,x,z,trunkRadius:.55,height:7+i%3,crownRadius:4,color:i%5===0?'#edacca':i%4===0?'#c3bd61':'#77a562'});
}
const solids = [
  solid('garden-ground-north',0,-.4,-39.25,311,.8,232.5,'ground','#a5bf79'),
  solid('garden-ground-south',0,-.4,122.25,311,.8,66.5,'ground','#9db973'),
  solid('garden-canal-bed',0,-.85,83,311,.6,12,'ground','#b8aa7e'),
  ...[-155.5,155.5].map((x,i) => solid(`garden-boundary-x-${i}`,x,2,0,1,4,311,'hedge','#719457',{boundary:true})),
  ...[-155.5,155.5].map((z,i) => solid(`garden-boundary-z-${i}`,0,2,z,311,4,1,'hedge','#719457',{boundary:true})),
  ...hills, ...buildings, ...covers, ...benches, ...bridges,
  ...trees.map(tree => solid(tree.id,tree.x,tree.height/2,tree.z,tree.trunkRadius*2,tree.height,tree.trunkRadius*2,'tree','#8d7956')),
];

export const GARDEN_ARENA = {
  id: 'garden', label: '동글스울 골목 정원', size: 311, theme: 'garden',
  bounds: { minX: -155.5, maxX: 155.5, minZ: -155.5, maxZ: 155.5 },
  spawn: { x: 0, y: 0, z: 34, yaw: 0 }, spawns, duelSpawns: [spawns[2],spawns[3]], solids,
  zones: [{id:'A',label:'중앙 정원',x:0,z:15},{id:'B',label:'상점 골목',x:-85,z:0},{id:'C',label:'북쪽 언덕',x:10,z:-110},{id:'D',label:'동쪽 광장',x:85,z:20},{id:'E',label:'남쪽 숲길',x:0,z:110}],
  scenery: { paths,buildings,trees,benches,flowers,bridges,hills,water:[{id:'garden-canal',x:0,y:-.24,z:83,width:310,depth:12},{id:'garden-water-strip',x:-34,y:.04,z:55,width:3.5,depth:27}] },
  targets: [[-12,8],[21,-6],[80,33],[-64,5],[103,-19]].map(([x,z],i) => ({id:`garden-target-${i}`,x,y:.95,z,width:.9,height:1.8,depth:.7,maxHp:100,label:'정원 연습 표적'})),
};

const smallBounds = { minX: -78, maxX: 123, minZ: -67, maxZ: 72 };
export const GARDEN_SMALL_ARENA = {
  ...GARDEN_ARENA, id:'garden-small', label:'골목 정원 · 소규모', bounds:smallBounds,
  spawns:spawns.filter(point => point.x>smallBounds.minX && point.x<smallBounds.maxX && point.z>smallBounds.minZ && point.z<smallBounds.maxZ),
  solids:[...solids,
    ...[smallBounds.minX,smallBounds.maxX].map((x,i)=>solid(`garden-small-edge-x-${i}`,x,2,2.5,1,4,139,'hedge','#688e59',{boundary:true})),
    ...[smallBounds.minZ,smallBounds.maxZ].map((z,i)=>solid(`garden-small-edge-z-${i}`,22.5,2,z,201,4,1,'hedge','#688e59',{boundary:true})),
  ],
};
