import * as THREE from 'three';
import { GARDEN_ARENA } from '../fps/garden-map.js';
import { createGardenView } from '../fps/garden-view.js';

const loop = points => new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), true);
const flight = loop([[12,45,116],[7,32,65],[26,30,14],[-16,39,-22],[-72,35,-56],[-120,39,-5],[-86,46,75]]);
const gaze = loop([[3,2,23],[4,2,-12],[2,3,-46],[-65,3,-40],[-104,4,-13],[-85,3,42],[-9,2,62]]);

export function showGardenFlight({state, multiplayerScreen, workshopView, entryLoading, presentation,menuReady}) {
  return !entryLoading && (presentation.ready||menuReady===true) &&
    (state === 'multiplayer' && multiplayerScreen === 'entry' ||
      state === 'lobby' && multiplayerScreen === 'lobby' && workshopView === 'multiplayer' ||
      ['choose','multiplayer'].includes(state) && ['catalog','workshop','history'].includes(workshopView));
}

export class BattleGardenFlight {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#dceef2');
    this.scene.fog = new THREE.Fog('#dfeddf', 155, 390);
    this.scene.add(new THREE.HemisphereLight('#fff9eb','#91ad78',1.8));
    const sun = new THREE.DirectionalLight('#fff1d4',2);
    sun.position.set(-60,90,45);
    this.scene.add(sun);
    createGardenView(this.scene,GARDEN_ARENA);
    this.camera = new THREE.PerspectiveCamera(52,1,.5,430);
    this.target = new THREE.Vector3();
    this.elapsed = 0;
  }
  render(renderer, aspect, now, motionEnabled=true) {
    if (document.hidden) { this.previous = undefined; return; }
    const dt = this.previous === undefined ? 0 : Math.min(.1,(now-this.previous)/1000);
    this.previous = now;
    if (motionEnabled) this.elapsed += dt;
    const phase = this.elapsed / 100 % 1;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    flight.getPointAt(phase,this.camera.position);
    gaze.getPointAt(phase,this.target);
    this.camera.lookAt(this.target);
    renderer.render(this.scene,this.camera);
  }
  async prepare(renderer,aspect=1){
    this.camera.aspect=aspect;this.camera.updateProjectionMatrix();
    flight.getPointAt(0,this.camera.position);gaze.getPointAt(0,this.target);this.camera.lookAt(this.target);
    await renderer.compileAsync(this.scene,this.camera);
    renderer.render(this.scene,this.camera);
    const gl=renderer.getContext(),sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
    if(!sync)throw new Error('배경 화면을 준비하지 못했어요.');
    try{const deadline=performance.now()+30000;for(;;){const status=gl.clientWaitSync(sync,0,0);if(status===gl.ALREADY_SIGNALED||status===gl.CONDITION_SATISFIED){this.prepared=true;return;}if(status===gl.WAIT_FAILED||gl.isContextLost()||performance.now()>deadline)throw new Error('배경 화면 준비 시간이 초과됐어요.');await new Promise(resolve=>requestAnimationFrame(resolve));}}
    finally{gl.deleteSync(sync);}
  }
  dispose() {
    const resources = new Set();
    this.scene.traverse(object => {
      if (object.isInstancedMesh) resources.add(object);
      if (object.geometry) resources.add(object.geometry);
      for (const mat of [].concat(object.material || [])) {
        resources.add(mat);
        if (mat.map) resources.add(mat.map);
      }
    });
    for (const resource of resources) resource.dispose();
  }
}
