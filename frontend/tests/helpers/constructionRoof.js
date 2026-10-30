import assert from 'node:assert/strict';
import {labInteract,labPad,labLockRoof} from '../../src/game/constructionLabRules.js';
import {moveRoofPiece,rotateRoofPiece,ROOF_BOARD} from '../../src/game/constructionRoofAssembly.js';
export function finishRoofAssembly(s){
  if(s.stage!==3||s.roofAssembly?.ready)return;
  s.player={...labPad(s)};s.operating=false;
  if(!s.roofAssembly)assert.equal(labInteract(s),true);
  for(const [i,p]of s.roofAssembly.pieces.entries()){
    moveRoofPiece(s.roofAssembly,i,p.targetX,p.targetY);
    rotateRoofPiece(s.roofAssembly,i,p.targetAngle-p.angle);
    assert.equal(labLockRoof(s,i),true);
  }
  assert.equal(labInteract(s),true);
}
