import * as THREE from 'three';
import { readVisual } from './visualEdit.js';
import { seatBounds } from './seatEdit.js';

const states = new WeakMap();
const validId = id => typeof id === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(id);
export function editRole(object, role) {
  const tag = object?.userData?.seoulislandEdit;
  return tag?.schemaVersion === 1 && tag.role === role && validId(tag.id) ? tag : null;
}
/** Capture original seat bounds and node transforms before any visual scaling. */
export function registerVisualModel(root) {
  if (states.has(root)) return;
  const bounds=seatBounds(root);
  const wheels = [], parts = [];
  root.traverse(node => {
    if (!node.isMesh || node.children.length) return;
    if (editRole(node,'wheel')) {
      node.geometry.computeBoundingBox();
      if (!node.geometry.boundingBox || node.geometry.boundingBox.isEmpty()) return;
      wheels.push({node, position:node.position.clone(),scale:node.scale.clone(),quaternion:node.quaternion.clone(),center:node.geometry.boundingBox.getCenter(new THREE.Vector3())});
    }
    const tag = editRole(node,'part');
    if (tag) parts.push({node,id:tag.id,visible:node.visible});
  });
  states.set(root,{wheels,parts,top:bounds?bounds.origin.y+bounds.size.y:null});
}
export function originalVisualTop(root) {
  const state=states.get(root);
  return state && (state.wheels.length || state.parts.length) ? state.top : null;
}
export function applyVisualModel(root, raw) {
  if (!root) return false;
  registerVisualModel(root);
  const {wheels,parts}=states.get(root), visual=readVisual(raw), scale=visual?.wheelScale ?? 1;
  for(const saved of wheels) {
    const offset=saved.center.clone().multiply(saved.scale).applyQuaternion(saved.quaternion).multiplyScalar(1-scale);
    saved.node.position.copy(saved.position).add(offset);
    saved.node.scale.copy(saved.scale).multiplyScalar(scale);
    saved.node.quaternion.copy(saved.quaternion);
    saved.node.updateMatrix();
  }
  for(const saved of parts) saved.node.visible=saved.visible && !(visual?.hiddenParts.includes(saved.id));
  return wheels.length>0 || parts.length>0;
}
export function surfaceVisible(node, root) {
  for(let current=node;current;current=current.parent) { if(!current.visible)return false; if(current===root)return true; }
  return false;
}
