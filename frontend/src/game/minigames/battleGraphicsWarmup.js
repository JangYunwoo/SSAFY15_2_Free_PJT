import {AgXToneMapping} from 'three';

/** Upload shared textures and compile both world/viewmodel variants before enabling match entry. */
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
  return {prepared:true,textures:textures.size,variants};
}
