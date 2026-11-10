import * as THREE from 'three';
import { createHealPack } from './heal-pack.js';

function supplyCrate(type) {
  if(type==='gun')return createTreasureChest();
  const root=new THREE.Group();
  const base=new THREE.Mesh(new THREE.BoxGeometry(.4,.22,.38),new THREE.MeshStandardMaterial({color:'#405e6a'}));
  base.position.y=.12;root.add(base);
  const stripe=new THREE.Mesh(new THREE.BoxGeometry(.1,.23,.39),new THREE.MeshStandardMaterial({color:'#89dce2'}));
  stripe.position.set(.08,.12,0);root.add(stripe);
  return root;
}

export function createTreasureChest(){
  const chest=new THREE.Group();chest.name='battle-treasure-chest';
  const wood=new THREE.MeshStandardMaterial({color:'#885d37',roughness:.8}),gold=new THREE.MeshStandardMaterial({color:'#c7a45f',metalness:.55,roughness:.4});
  const part=(geometry,material,x,y,z,rotate=0)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.rotation.z=rotate;mesh.castShadow=mesh.receiveShadow=true;chest.add(mesh);};
  part(new THREE.BoxGeometry(.98,.42,.62),wood,0,.23,0);
  // Flat direct children keep the existing instanced loot renderer and disposal path.
  part(new THREE.CylinderGeometry(.31,.31,.98,12,1,false,0,Math.PI),wood,0,.44,0,Math.PI/2);
  for(const x of [-.34,.34]){
    part(new THREE.BoxGeometry(.065,.43,.64),gold,x,.23,0);
    part(new THREE.TorusGeometry(.315,.033,5,12,Math.PI),gold,x,.44,0,Math.PI/2);
    chest.children.at(-1).rotation.y=Math.PI/2;
  }
  part(new THREE.BoxGeometry(.15,.21,.045),gold,0,.43,.335);
  part(new THREE.BoxGeometry(.035,.065,.05),new THREE.MeshStandardMaterial({color:'#423625'}),0,.43,.36);
  return chest;
}

export function createCoverKit() {
  const kit = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color:'#899e7b' });
  const strap = new THREE.MeshStandardMaterial({ color:'#caa66f' });
  for (let i = 0; i < 3; i++) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(.68,.09,.34), material);
    plate.position.y = .06 + i * .1;
    kit.add(plate);
  }
  for (const x of [-.2,.2]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(.055,.31,.35), strap);
    band.position.set(x,.16,0);
    kit.add(band);
  }
  return kit;
}

export class BattleFieldView {
  constructor(scene) {
    this.scene=scene;this.pool=new Map();this.prototypes={gun:supplyCrate('gun'),ammo:supplyCrate('ammo'),wallKit:createCoverKit(),heal:createHealPack()};
    this.position=new THREE.Matrix4();this.transform=new THREE.Matrix4();
    this.zone=new THREE.Mesh(new THREE.CylinderGeometry(1,1,20,96,1,true),new THREE.MeshBasicMaterial({color:'#659dd8',transparent:true,opacity:.18,depthWrite:false,side:THREE.DoubleSide}));
    this.zone.name='battle-safe-zone';this.zone.visible=false;scene.add(this.zone);
  }
  sync(room) {
    if(this.room===room)return;
    this.room=room;
    const {zone,loot=[]}=room;
    this.zone.visible=Boolean(zone&&zone.radius>0);
    if(this.zone.visible){this.zone.position.set(zone.x,10,zone.z);this.zone.scale.set(zone.radius,1,zone.radius);}
    const signature=loot.map(item=>item.id).join(',');
    if(this.lootSignature===signature)return;
    this.lootSignature=signature;
    for(const [type,prototype] of Object.entries(this.prototypes)){
      const items=loot.filter(item=>item.type===type);
      let batch=this.pool.get(type);
      if(!batch||batch.capacity<items.length){
        for(const mesh of batch?.meshes||[]){mesh.removeFromParent();mesh.dispose();}
        const capacity=Math.max(1,items.length);
        const meshes=prototype.children.map(part=>{
          part.updateMatrix();
          const mesh=new THREE.InstancedMesh(part.geometry,part.material,capacity);
          mesh.name='battle-loot-'+type;this.scene.add(mesh);return mesh;
        });
        batch={capacity,meshes};this.pool.set(type,batch);
      }
      for(const [part,mesh] of batch.meshes.entries()){
        mesh.count=items.length;mesh.visible=items.length>0;
        items.forEach((item,i)=>{
          this.position.makeTranslation(item.x,item.y||0,item.z);
          mesh.setMatrixAt(i,this.transform.multiplyMatrices(this.position,prototype.children[part].matrix));
        });
        mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
      }
    }
  }
  dispose() {
    const resources=new Set();
    for(const prototype of Object.values(this.prototypes))prototype.traverse(node=>{if(node.geometry)resources.add(node.geometry);if(node.material)resources.add(node.material);});
    for(const {meshes} of this.pool.values())for(const mesh of meshes){mesh.removeFromParent();mesh.dispose();}
    this.zone.removeFromParent();resources.add(this.zone.geometry);resources.add(this.zone.material);
    for(const resource of resources)resource.dispose();
  }
}
