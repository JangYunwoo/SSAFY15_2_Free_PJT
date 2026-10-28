import {AgXToneMapping,Group,Mesh,Vector4} from 'three';

async function prepareFirstPersonDraw(renderer,game,weapons,compile,yieldFrame){
  const view=game.viewmodel;
  if(!view?.root?.isObject3D||!view.camera?.isCamera||!renderer.getViewport||!renderer.getScissor||!renderer.getContext)return false;
  const root=new Group(),worldEffects=new Group();let state,gl,sync;
  for(const weapon of Object.values(weapons||{}))if(weapon){
    const copy=weapon.clone(true);copy.traverse(object=>{object.frustumCulled=false;});root.add(copy);
  }
  if(view.sightGeometry&&view.sightMaterial)root.add(new Mesh(view.sightGeometry,view.sightMaterial));
  // The world fog changes the first muzzle/tracer's mapped basic shader.
  // Prepare that variant and both shared plane buffers in their real scene.
  const effects=game.presentation?.fx,tracerMaterial=game.presentation?.bulletMaterial;
  if(tracerMaterial)for(const geometry of new Set([effects?.geometry,game.presentation?.bulletGeometry].filter(Boolean))){
    const effect=new Mesh(geometry,tracerMaterial);effect.frustumCulled=false;worldEffects.add(effect);
  }
  root.position.z=-1;root.scale.setScalar(.4);view.camera.add(root);
  try{
    await compile(root,view.camera,view.scene);
    if(worldEffects.children.length)await compile(worldEffects,game.camera,game.scene);
    if(game.presentation?.disposed)return false;
    state={viewport:renderer.getViewport(new Vector4()),scissor:renderer.getScissor(new Vector4()),scissorTest:renderer.getScissorTest(),target:renderer.getRenderTarget(),mapping:renderer.toneMapping,visible:view.root.visible,rigVisible:view.rig.visible};
    view.root.visible=true;view.rig.visible=true;
    // Use the normal drawing buffer: an offscreen target changes Three's tone
    // mapping program variant. The loading overlay covers this one-pixel draw.
    renderer.setRenderTarget(null);renderer.setViewport(0,0,1,1);renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
    renderer.toneMapping=AgXToneMapping;
    if(worldEffects.children.length){game.scene.add(worldEffects);renderer.render(game.scene,game.camera);}
    renderer.render(view.scene,view.camera);
    gl=renderer.getContext();sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
  }catch(error){
    if(sync)gl.deleteSync(sync);throw error;
  }finally{
    root.removeFromParent();worldEffects.removeFromParent();
    // Clones share the templates' geometry/materials: never dispose them here.
    if(state){view.root.visible=state.visible;view.rig.visible=state.rigVisible;renderer.toneMapping=state.mapping;renderer.setViewport(state.viewport);renderer.setScissor(state.scissor);renderer.setScissorTest(state.scissorTest);renderer.setRenderTarget(state.target);}
  }
  if(!sync)return false;
  try{
    const deadline=performance.now()+10000;
    while(!game.presentation?.disposed&&!gl.isContextLost()){
      const status=gl.clientWaitSync(sync,0,0);
      if(status===gl.ALREADY_SIGNALED||status===gl.CONDITION_SATISFIED)return true;
      if(status===gl.WAIT_FAILED||performance.now()>deadline)return false;
      await yieldFrame();
    }
    return false;
  }finally{gl.deleteSync(sync);}
}

// Only the authored arena is static. Supply hinges, actors, loot, effects and
// viewmodel rigs keep automatic transforms; tree LOD uses instance matrices.
function cacheArenaTransforms(game,world){
  const dynamic=game.presentation?.world?.supply;
  const cache=object=>{
    if(object===dynamic)return;
    if(object.updateMatrix){object.updateMatrix();object.matrixAutoUpdate=false;}
    for(const child of object.children||[])cache(child);
  };
  cache(world);
  // An automatically recomposed Scene forces all descendant world matrices on
  // every render, even when the fixed arena's local matrices are cached.
  if(game.scene.updateMatrix){game.scene.updateMatrix();game.scene.matrixAutoUpdate=false;}
}

/** Finish texture, shader and first-use preparation before enabling match entry. */
export async function prepareBattleGraphics(renderer,game,world,weapons,{yieldFrame=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
  if(!renderer?.compileAsync||!renderer.initTexture)return {prepared:false};
  await game.viewmodel?.ready;
  if(game.presentation?.disposed)return {prepared:false};
  game.daylight.prepare(renderer);
  const tracer=game.presentation?.bulletMaterial&&game.presentation?.bulletGeometry?new Mesh(game.presentation.bulletGeometry,game.presentation.bulletMaterial):null;
  const view=game.viewmodel,roots=[world,...Object.values(weapons||{}),game.scene,view?.scene,tracer].filter(Boolean),textures=new Set();
  for(const definition of Object.values(game.presentation?.fx?.definitions||{}))if(definition.texture)textures.add(definition.texture);
  if(view){view.scene.environment=game.scene.environment;view.scene.environmentIntensity=game.scene.environmentIntensity;}
  for(const root of roots)root.traverse(object=>{
    for(const material of [].concat(object.material||[]))for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
  });
  for(const texture of textures){
    if(game.presentation?.disposed)return {prepared:false};
    renderer.initTexture(texture);await yieldFrame();
  }
  let variants=0;
  const compile=async(...args)=>{
    const previous=renderer.toneMapping;let pending;
    try{renderer.toneMapping=AgXToneMapping;pending=renderer.compileAsync(...args);}
    finally{renderer.toneMapping=previous;}
    await pending;variants++;
  };
  // Three tracks a material's current program while polling readiness. Do not let a
  // second lighting variant replace it before the preceding compilation finishes.
  await compile(game.scene,game.camera);
  await compile(world,game.camera,game.scene);
  for(const weapon of Object.values(weapons||{}))if(weapon){
    if(game.presentation?.disposed)return {prepared:false};
    await compile(weapon,game.camera,game.scene);
    if(view)await compile(weapon,view.camera,view.scene);
  }
  if(view)await compile(view.scene,view.camera);
  // The first muzzle/tracer uses a fogged, mapped MeshBasicMaterial that is not
  // in either scene until combat. Compile its world variant before reflection.
  if(tracer)await compile(tracer,game.camera,game.scene);
  let programs=0;
  // Three r186 compileAsync waits for linking, but getUniforms/getAttributes
  // lazily run shader diagnostics and reflection on first use. In real drivers
  // getProgramInfoLog can block for >100ms. Keep error checks enabled and pay
  // that cost here while the loading screen is still shown, not on gun pickup.
  for(const program of renderer.info?.programs||[]){
    if(game.presentation?.disposed)return {prepared:false};
    if(typeof program.getUniforms==='function'){program.getUniforms();programs++;await yieldFrame();}
  }
  const gpuPrepared=await prepareFirstPersonDraw(renderer,game,weapons,compile,yieldFrame);
  if(game.presentation?.disposed)return {prepared:false};
  cacheArenaTransforms(game,world);
  return {prepared:true,textures:textures.size,variants,programs:renderer.info?.programs?.length??programs,gpuPrepared};
}
