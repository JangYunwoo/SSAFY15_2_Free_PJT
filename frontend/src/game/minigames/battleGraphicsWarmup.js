import {AgXToneMapping} from 'three';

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
  const view=game.viewmodel,roots=[world,...Object.values(weapons||{}),game.scene,view?.scene].filter(Boolean),textures=new Set();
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
  let programs=0;
  // Three r186 compileAsync waits for linking, but getUniforms/getAttributes
  // lazily run shader diagnostics and reflection on first use. In real drivers
  // getProgramInfoLog can block for >100ms. Keep error checks enabled and pay
  // that cost here while the loading screen is still shown, not on gun pickup.
  for(const program of renderer.info?.programs||[]){
    if(game.presentation?.disposed)return {prepared:false};
    if(typeof program.getUniforms==='function'){program.getUniforms();programs++;await yieldFrame();}
  }
  cacheArenaTransforms(game,world);
  return {prepared:true,textures:textures.size,variants,programs};
}
