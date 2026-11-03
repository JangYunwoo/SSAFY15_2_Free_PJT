import source from '../../src/game/engine.js?raw';
import { InteriorView } from '../../src/game/interiorCamera.js';
const expression = source.match(/const fp = (.+);\r?\n\s*interior\?\.view\?\.start\(\{ fp \}\)/)[1];
const entryView = new Function('prev', 'interior', 'ui', `return ${expression};`);
const room = { kind: 'casino', yaw: 0, player: { position: { x: 0, y: 0, z: 0 } }, cameraRoom: () => ({halfX:8,halfZ:8,wallH:4}) };
room.view = new InteriorView(room);
room.view.start({fp:entryView('world',room,{get:()=>({firstPerson:true})})});
const output = document.querySelector('#view');
function show(){ output.textContent = room.view.fp ? '1인칭' : '3인칭'; }
document.querySelector('#toggle').onclick = () => { room.view.setFirstPerson(!room.view.fp); show(); };
show();
