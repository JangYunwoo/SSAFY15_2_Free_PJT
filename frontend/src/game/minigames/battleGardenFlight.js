import * as THREE from 'three';
import { GARDEN_ARENA } from '../fps/garden-map.js';
import { createGardenView } from '../fps/garden-view.js';

const loop = points => new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), true);
const flight = loop([[12,45,116],[7,32,65],[26,30,14],[-16,39,-22],[-72,35,-56],[-120,39,-5],[-86,46,75]]);
const gaze = loop([[3,2,23],[4,2,-12],[2,3,-46],[-65,3,-40],[-104,4,-13],[-85,3,42],[-9,2,62]]);

export function showGardenFlight({state, multiplayerScreen, workshopView, entryLoading, presentation}) {
  return !entryLoading && presentation.ready &&
    (state === 'multiplayer' && multiplayerScreen === 'entry' ||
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
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.elapsed = 0;
  }
  render(renderer, aspect, now) {
    if (document.hidden) { this.previous = undefined; return; }
    const dt = this.previous === undefined ? 0 : Math.min(.1,(now-this.previous)/1000);
    this.previous = now;
    if (!this.motion.matches) this.elapsed += dt;
    const phase = this.motion.matches ? 0 : this.elapsed / 100 % 1;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    flight.getPointAt(phase,this.camera.position);
    gaze.getPointAt(phase,this.target);
    this.camera.lookAt(this.target);
    renderer.render(this.scene,this.camera);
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
