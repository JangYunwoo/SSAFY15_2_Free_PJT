import {Group,MathUtils} from 'three';

/** Apply FPS posture to the entire rig, including its independent leg chains. */
export function animateFpsAvatar(avatar, pose, dt, time, motionEnabled=true) {
  if(!avatar.fpsPose){
    const group=new Group();for(const child of [...avatar.root.children])if(!child.userData.blobShadow)group.add(child);avatar.root.add(group);avatar.fpsPose=group;
    avatar.fpsHipHeight=avatar.joints.legL?.position.y||0;
    avatar.fpsThighLength=-(avatar.joints.kneeL?.position.y||-avatar.fpsHipHeight/2);
  }
  const moving=Math.hypot(pose.vx||0,pose.vz||0)>.05;
  avatar.animate(dt,time,{moving:motionEnabled&&moving,run:pose.stance==='standing'&&Math.hypot(pose.vx||0,pose.vz||0)>5});
  const target=pose.stance==='prone'?1:0,k=motionEnabled?1-Math.exp(-14*dt):1;
  avatar.fpsProne=MathUtils.lerp(avatar.fpsProne||0,target,k);
  avatar.fpsCrouch=MathUtils.lerp(avatar.fpsCrouch||0,pose.stance==='crouched'?1:0,k);
  const w=avatar.fpsProne,c=avatar.fpsCrouch,j=avatar.joints,lean=.9*c;
  const lower=avatar.fpsHipHeight-avatar.fpsThighLength*Math.cos(1.25*c)-(avatar.fpsHipHeight-avatar.fpsThighLength)*Math.cos(.75*c);
  avatar.root.rotation.y=Math.PI+pose.yaw;
  avatar.fpsPose.rotation.x=w*Math.PI/2;avatar.fpsPose.position.set(0,.3*w-lower,-.8*w);
  avatar.torso.rotation.x=lean;
  avatar.torso.position.set(0,avatar.fpsHipHeight*(1-Math.cos(lean)),-avatar.fpsHipHeight*Math.sin(lean));
  if(j.head)j.head.rotation.x=-1.1*w+pose.pitch*.25;
  for(const [side,phase] of [['L',0],['R',Math.PI]]){
    const crawl=motionEnabled&&moving?Math.sin(time*7+phase)*.12*w:0;
    if(j['arm'+side])j['arm'+side].rotation.x=-.7-.5*w+crawl;
    if(j['elbow'+side])j['elbow'+side].rotation.x=-.6*w;
    if(j['leg'+side])j['leg'+side].rotation.x=MathUtils.lerp(MathUtils.lerp(j['leg'+side].rotation.x,crawl,w),-1.25,c);
    if(j['knee'+side])j['knee'+side].rotation.x=.2*w+2*c;
  }
}
