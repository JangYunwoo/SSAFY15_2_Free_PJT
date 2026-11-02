export const CRANE_PIVOT = {x:4,z:1,height:7};
export function createCrane(goal) {
  const x=goal.x+1.6-CRANE_PIVOT.x,z=goal.z-CRANE_PIVOT.z;
  return {angle:Math.atan2(z,x),radius:Math.hypot(x,z),height:1.1,
    turn:0,travel:0,hoist:0,swayX:0,swayZ:0,swayVX:0,swayVZ:0,loaded:false};
}
export function cranePose(c) {
  const x=CRANE_PIVOT.x+Math.cos(c.angle)*c.radius,z=CRANE_PIVOT.z+Math.sin(c.angle)*c.radius;
  return {x:x+c.swayX,z:z+c.swayZ,trolleyX:x,trolleyZ:z,height:c.height,
    speed:Math.hypot(c.turn*c.radius,c.travel,c.hoist,c.swayVX,c.swayVZ),sway:Math.hypot(c.swayX,c.swayZ)};
}
export function stepCrane(c,dt,input={},stabilized=false,speed=1) {
  if(!Number.isFinite(dt)||dt<=0)return;
  speed=Number.isFinite(speed)?Math.max(1,Math.min(1.3,speed)):1;
  // 작은 고정 상한으로 적분하여 긴 프레임에서도 관성과 흔들림이 폭주하지 않는다.
  const steps=Math.ceil(Math.min(dt,.05)*120),h=Math.min(dt,.05)/steps;
  for(let i=0;i<steps;i++){
    const turn=c.turn,travel=c.travel;
    const approach=(v,target)=>v+(target-v)*(1-Math.exp(-h*3.2));
    c.turn=approach(c.turn,Math.max(-1,Math.min(1,input.turn||0))*.38*speed);
    c.travel=approach(c.travel,Math.max(-1,Math.min(1,input.travel||0))*1.6*speed);
    c.hoist=approach(c.hoist,Math.max(-1,Math.min(1,input.hoist||0))*1.2*speed);
    c.angle+=c.turn*h;
    const radius=c.radius+c.travel*h;c.radius=Math.max(1.2,Math.min(12,radius));if(c.radius!==radius)c.travel=0;
    const height=c.height+c.hoist*h;c.height=Math.max(.4,Math.min(6.1,height));if(c.height!==height)c.hoist=0;
    const accelX=(Math.cos(c.angle)*c.travel-Math.sin(c.angle)*c.radius*c.turn-(Math.cos(c.angle)*travel-Math.sin(c.angle)*c.radius*turn))/h;
    const accelZ=(Math.sin(c.angle)*c.travel+Math.cos(c.angle)*c.radius*c.turn-(Math.sin(c.angle)*travel+Math.cos(c.angle)*c.radius*turn))/h;
    const spring=9.81/Math.max(1,CRANE_PIVOT.height-c.height),damping=stabilized?3.4:1.15,coupling=stabilized?.16:.45;
    c.swayVX+=(-spring*c.swayX-damping*c.swayVX-accelX*coupling)*h;
    c.swayVZ+=(-spring*c.swayZ-damping*c.swayVZ-accelZ*coupling)*h;
    c.swayX=Math.max(-1.2,Math.min(1.2,c.swayX+c.swayVX*h));c.swayZ=Math.max(-1.2,Math.min(1.2,c.swayZ+c.swayVZ*h));
  }
}
