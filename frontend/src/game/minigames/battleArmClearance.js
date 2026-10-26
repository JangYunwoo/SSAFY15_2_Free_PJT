import * as THREE from 'three';

export function segmentHitsBox(start,end,box,radius=0){
  let low=0,high=1;
  for(const axis of ['x','y','z']){
    const delta=end[axis]-start[axis],min=box.min[axis]-radius,max=box.max[axis]+radius;
    if(Math.abs(delta)<1e-10){if(start[axis]<min||start[axis]>max)return false;continue;}
    let a=(min-start[axis])/delta,b=(max-start[axis])/delta;if(a>b)[a,b]=[b,a];
    low=Math.max(low,a);high=Math.min(high,b);if(low>high)return false;
  }
  return true;
}
const clamp=THREE.MathUtils.clamp;
function segmentDistanceSq(a,b,c,d,scratch){
  const [u,v,r]=scratch;u.subVectors(b,a);v.subVectors(d,c);r.subVectors(a,c);
  const aa=u.dot(u),ee=v.dot(v),ff=v.dot(r);let s=0,t=0;
  if(aa<1e-12&&ee<1e-12)return a.distanceToSquared(c);
  if(aa<1e-12)t=clamp(ff/ee,0,1);
  else{const cc=u.dot(r);if(ee<1e-12)s=clamp(-cc/aa,0,1);else{
    const bb=u.dot(v),denom=aa*ee-bb*bb;s=denom>1e-12?clamp((bb*ff-cc*ee)/denom,0,1):0;
    t=(bb*s+ff)/ee;if(t<0){t=0;s=clamp(-cc/aa,0,1);}else if(t>1){t=1;s=clamp((bb-cc)/aa,0,1);}
  }}
  return r.addScaledVector(u,s).addScaledVector(v,-t).lengthSq();
}
export function segmentTriangleDistanceSq(a,b,triangle,scratch={vectors:[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()],point:new THREE.Vector3(),ray:new THREE.Ray()}){
  const {point,ray,vectors}=scratch;ray.origin.copy(a);ray.direction.subVectors(b,a).normalize();
  if(ray.intersectTriangle(triangle.a,triangle.b,triangle.c,false,point)&&point.distanceToSquared(a)<=a.distanceToSquared(b)+1e-12)return 0;
  triangle.closestPointToPoint(a,point);let distance=point.distanceToSquared(a);triangle.closestPointToPoint(b,point);distance=Math.min(distance,point.distanceToSquared(b));
  for(const [c,d]of [[triangle.a,triangle.b],[triangle.b,triangle.c],[triangle.c,triangle.a]])distance=Math.min(distance,segmentDistanceSq(a,b,c,d,vectors));
  return distance;
}
export class ArmClearance {
  constructor(weapon){
    this.weapon=weapon;this.boxes=[];this.inverse=new THREE.Matrix4();this.matrix=new THREE.Matrix4();
    this.a=new THREE.Vector3();this.b=new THREE.Vector3();this.direction=new THREE.Vector3();
    this.scratch={vectors:[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()],point:new THREE.Vector3(),ray:new THREE.Ray()};this.colliders=[];
    weapon.mesh.updateWorldMatrix(true,true);this.inverse.copy(weapon.mesh.matrixWorld).invert();
    weapon.mesh.traverse(object=>{
      if(!object.geometry||/magazine|shell|viewmodel-iron|charging|pump/.test(object.name)||object.parent?.name==='viewmodel-iron-sights')return;
      object.geometry.computeBoundingBox();this.matrix.multiplyMatrices(this.inverse,object.matrixWorld);
      this.boxes.push(object.geometry.boundingBox.clone().applyMatrix4(this.matrix));
      // A Kenney receiver may be one mesh with empty space inside its AABB.
      // Refine against its actual triangle surfaces before moving an elbow.
      const position=object.geometry.attributes.position,index=object.geometry.index,triangles=[];
      for(let i=0;i<(index?.count??position.count);i+=3){
        const points=[0,1,2].map(n=>new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i+n):i+n).applyMatrix4(this.matrix));
        const triangle=new THREE.Triangle(...points);triangles.push({triangle,box:new THREE.Box3().setFromPoints(points)});
      }
      this.colliders.push(triangles);
    });
  }
  count(arm){
    const mesh=this.weapon.mesh;mesh.updateWorldMatrix(true,false);this.inverse.copy(mesh.matrixWorld).invert();
    arm.lower.getWorldPosition(this.a);arm.wrist.getWorldPosition(this.b);this.direction.subVectors(this.b,this.a);
    const length=this.direction.length();if(length<=.075)return 0;
    // The final 7cm belongs to intentional palm/grip contact, not the forearm.
    this.b.addScaledVector(this.direction,-.07/length);this.a.applyMatrix4(this.inverse);this.b.applyMatrix4(this.inverse);
    const scale=Math.max(.01,mesh.getWorldScale(this.direction).x),radius=.014/scale;
    let count=0;for(let i=0;i<this.boxes.length;i++)if(segmentHitsBox(this.a,this.b,this.boxes[i],radius)){
      if(this.colliders[i].some(({triangle,box})=>segmentHitsBox(this.a,this.b,box,radius)&&segmentTriangleDistanceSq(this.a,this.b,triangle,this.scratch)<=radius*radius))count++;
    }
    return count;
  }
}
