import { Euler, Quaternion, Vector3 } from 'three';
import { WHEEL_ORDER } from '../../game/casinoLounge/rules.js';

export const DIE_NORMALS = {1:[0,1,0],6:[0,-1,0],2:[1,0,0],5:[-1,0,0],3:[0,0,1],4:[0,0,-1]};
export const clamp = n => Math.max(0, Math.min(1, n));
const smooth = n => {const t=clamp(n);return t*t*(3-2*t);};
const easeOut = n => 1-(1-clamp(n))**3;
const radians = degrees => degrees*Math.PI/180;
const hash = text => [...String(text)].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);

export function dicePose(value,index,progress,roundId='idle') {
  const p=clamp(progress), seed=hash(`${roundId}-${index}`), yaw=(index-1)*.18;
  const landing=new Quaternion().setFromUnitVectors(new Vector3(...DIE_NORMALS[value]),new Vector3(0,1,0));
  landing.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw));
  const remaining=1-smooth(p/.9), turns=(seed%2)+2;
  const spin=new Quaternion().setFromEuler(new Euler(remaining*Math.PI*2*turns,remaining*Math.PI*(2+index),remaining*Math.PI*(1.5+index*.3)));
  const rotation=spin.multiply(landing);
  const up=new Vector3(0,1,0).applyQuaternion(rotation.clone().invert());
  const extent=.5*(Math.abs(up.x)+Math.abs(up.y)+Math.abs(up.z));
  const flight=p<.55?Math.sin(Math.PI*clamp(p/.55))*1.15:0;
  const bounce=p>=.55&&p<.92?Math.abs(Math.sin((p-.55)/.37*Math.PI*3))*.25*(1-(p-.55)/.37):0;
  return {position:[(index-1)*1.7+Math.sin(p*Math.PI*3+index)*.25*(1-p),extent+.02+flight+bounce,Math.cos(p*Math.PI*2+index)*.2*(1-p)],quaternion:rotation.toArray()};
}

export function wheelPose(number,progress,roundId='idle') {
  const p=clamp(progress), variation=hash(roundId)%120, targetWheel=1440+variation;
  const wheelAngle=targetWheel*easeOut(p);
  const pocket=WHEEL_ORDER.indexOf(number)*360/37-90;
  const atCapture=targetWheel*easeOut(.84)+pocket;
  const targetBall=atCapture-360*Math.ceil((atCapture+90+1800)/360);
  let ballAngle, radius, height;
  if(p<.84){
    const t=p/.84;
    ballAngle=-90+(targetBall+90)*easeOut(t);
    const drop=smooth((p-.58)/.26);
    radius=169-53*drop;
    height=Math.sin(drop*Math.PI)*6+Math.abs(Math.sin(drop*Math.PI*4))*3*(1-drop);
  }else{
    const t=clamp((p-.84)/.16);
    const settling=Math.sin(t*Math.PI*4)*(1-t)**2*1.6;
    ballAngle=wheelAngle+pocket-360*Math.ceil((atCapture+90+1800)/360)+settling;
    radius=116+Math.abs(Math.sin(t*Math.PI*3))*(1-t)*2;
    height=Math.abs(Math.sin(t*Math.PI*3))*(1-t)*2;
  }
  return {wheelAngle,ballAngle,radius,height,pocket,progress:p};
}

export function cardPose(progress,order,total,{alreadyVisible=false,hidden=false}={}) {
  if(progress>=1)return {deal:1,flip:hidden?0:1,visible:!hidden};
  if(alreadyVisible)return {deal:1,flip:1,visible:true};
  const span=.82/Math.max(1,total), start=order*span;
  const deal=smooth((progress-start)/Math.min(.14,span*.6));
  const flip=hidden?0:smooth((progress-start-Math.min(.13,span*.5))/Math.min(.16,span*.7));
  return {deal,flip,visible:!hidden&&flip>=.5};
}
