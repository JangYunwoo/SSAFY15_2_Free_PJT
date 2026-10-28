import * as THREE from 'three';

const clamp=THREE.MathUtils.clamp;
const directionScratch=new THREE.Vector3(),bendScratch=new THREE.Vector3(),poleScratch=new THREE.Vector3(),aimScratch=new THREE.Vector3(),hipPosition=new THREE.Vector3(.22,-.28,-.58);
/** Analytic, bounded two-bone reach. The pole fixes elbow orientation at straight reach. */
export function twoBoneElbow(root,target,pole,upper,lower,result=new THREE.Vector3()){
  const direction=directionScratch.subVectors(target,root),distance=clamp(direction.length(),.00001,upper+lower-.00001);
  if(direction.lengthSq()<1e-12)direction.set(0,0,-1);else direction.normalize();
  const bend=bendScratch.subVectors(pole,root).addScaledVector(direction,-poleScratch.subVectors(pole,root).dot(direction));
  if(bend.lengthSq()<1e-10){bend.set(1,0,0);bend.addScaledVector(direction,-bend.dot(direction));if(bend.lengthSq()<1e-10)bend.set(0,1,0);}
  bend.normalize();
  const along=clamp((upper*upper+distance*distance-lower*lower)/(2*distance),-upper,upper);
  return result.copy(root).addScaledVector(direction,along).addScaledVector(bend,Math.sqrt(Math.max(0,upper*upper-along*along)));
}

export const VIEWMODEL_TIMING=Object.freeze({pistol:.17,rifle:.20,shotgun:.22});
export function dampViewmodel(value,target,seconds,dt){
  return THREE.MathUtils.damp(value,target,4/seconds,Math.max(0,Math.min(.1,dt)));
}

export function viewmodelAimPosition(sight,scale,ads,result=new THREE.Vector3()){
  const aim=aimScratch.set(sight.x*scale,-sight.y*scale,-.55+sight.z*scale);
  return result.copy(hipPosition).lerp(aim,ads);
}

// Scratch is owned by one chain, never shared between concurrently rendered skeletons.
export class ViewmodelArm {
  constructor(upper,lower,wrist,socket){
    this.upper=upper;this.lower=lower;this.wrist=wrist;this.socket=socket;
    this.rest=[upper,lower,wrist].map(b=>b.quaternion.clone());
    this.shoulderRest=upper.position.clone();
    this.a=new THREE.Vector3();this.b=new THREE.Vector3();this.c=new THREE.Vector3();
    this.elbow=new THREE.Vector3();this.target=new THREE.Vector3();this.from=new THREE.Vector3();this.to=new THREE.Vector3();
    this.q=new THREE.Quaternion();this.parentQ=new THREE.Quaternion();this.worldQ=new THREE.Quaternion();
    this.desired=new THREE.Quaternion();this.localQ=new THREE.Quaternion();this.inverseRest=new THREE.Quaternion();this.twistQ=new THREE.Quaternion();this.axis=new THREE.Vector3();this.localAxis=new THREE.Vector3();
    upper.getWorldPosition(this.a);lower.getWorldPosition(this.b);wrist.getWorldPosition(this.c);
    this.lengthA=this.a.distanceTo(this.b);this.lengthB=this.b.distanceTo(this.c);
    this.bindWrist=wrist.getWorldQuaternion(new THREE.Quaternion());
    this.socketOffset=socket.getWorldPosition(new THREE.Vector3()).sub(this.c).applyQuaternion(this.bindWrist.clone().invert());
  }
  rotateToward(bone,end,point){
    bone.getWorldPosition(this.a);end.getWorldPosition(this.b);
    this.from.subVectors(this.b,this.a).normalize();this.to.subVectors(point,this.a).normalize();
    this.q.setFromUnitVectors(this.from,this.to);
    bone.getWorldQuaternion(this.worldQ);bone.parent.getWorldQuaternion(this.parentQ).invert();
    bone.quaternion.copy(this.parentQ).multiply(this.q).multiply(this.worldQ);bone.updateWorldMatrix(false,false);end.updateWorldMatrix(true,false);
  }
  solve(grip,pole,orientation){
    this.desired.copy(orientation);this.inverseRest.copy(this.rest[2]).invert();
    for(let pass=0;pass<8;pass++){
      this.upper.position.copy(this.shoulderRest);this.upper.quaternion.copy(this.rest[0]);this.lower.quaternion.copy(this.rest[1]);this.wrist.quaternion.copy(this.rest[2]);this.wrist.updateWorldMatrix(true,false);
      this.target.copy(this.socketOffset).applyQuaternion(this.desired).negate().add(grip);this.upper.getWorldPosition(this.a);
      this.to.subVectors(this.target,this.a);let distance=this.to.length();const reach=this.lengthA+this.lengthB-.00001;
      if(this.socket!==this.wrist&&distance>reach){
        // A bounded clavicle reach keeps the palm on the magazine without stretching the forearm.
        this.a.addScaledVector(this.to,Math.min(.02,distance-reach)/distance);this.upper.parent.worldToLocal(this.upper.position.copy(this.a));this.upper.updateWorldMatrix(false,false);
        this.upper.getWorldPosition(this.a);this.to.subVectors(this.target,this.a);distance=this.to.length();
      }
      if(distance>reach)this.target.copy(this.a).addScaledVector(this.to,reach/distance);
      twoBoneElbow(this.a,this.target,pole,this.lengthA,this.lengthB,this.elbow);
      this.rotateToward(this.upper,this.lower,this.elbow);this.rotateToward(this.lower,this.wrist,this.target);
      if(this.socket!==this.wrist){
        // Put pronation in the forearm instead of folding/twisting the wrist through 180 degrees.
        this.lower.getWorldPosition(this.a);this.wrist.getWorldPosition(this.b);this.axis.subVectors(this.b,this.a).normalize();
        this.wrist.parent.getWorldQuaternion(this.parentQ).invert();this.localAxis.copy(this.axis).applyQuaternion(this.parentQ);
        this.localQ.copy(this.parentQ).multiply(this.desired).multiply(this.inverseRest);
        const dot=this.localQ.x*this.localAxis.x+this.localQ.y*this.localAxis.y+this.localQ.z*this.localAxis.z;
        const raw=2*Math.atan2(dot,this.localQ.w),angle=THREE.MathUtils.clamp(THREE.MathUtils.euclideanModulo(raw+Math.PI,2*Math.PI)-Math.PI,-Math.PI/2,Math.PI/2);
        this.twistQ.setFromAxisAngle(this.axis,angle);this.lower.getWorldQuaternion(this.worldQ);this.lower.parent.getWorldQuaternion(this.parentQ).invert();
        this.lower.quaternion.copy(this.parentQ).multiply(this.twistQ).multiply(this.worldQ);this.lower.updateWorldMatrix(false,false);
      }
      this.wrist.parent.getWorldQuaternion(this.worldQ);this.parentQ.copy(this.worldQ).invert();this.localQ.copy(this.parentQ).multiply(this.desired);
      const angle=this.localQ.angleTo(this.rest[2]),limit=this.socket===this.wrist?Math.PI:1.65;
      if(angle>limit){
        this.localQ.slerpQuaternions(this.rest[2],this.localQ,limit/angle);this.desired.copy(this.worldQ).multiply(this.localQ);
        if(pass<7)continue;
      }
      this.wrist.quaternion.copy(this.localQ);this.wrist.updateWorldMatrix(false,true);this.wristAngle=this.wrist.quaternion.angleTo(this.rest[2]);break;
    }
  }
}
