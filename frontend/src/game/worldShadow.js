export function configureWorldShadow(mesh, flat) {
  mesh.receiveShadow = true;
  if (!flat && mesh.castShadow) mesh.userData.castable = true;
}

export function setWorldSunShadows(scene, sun, enabled) {
  sun.castShadow = enabled;
  scene.traverse((object) => {
    if (object.userData.blobShadow) object.visible = enabled;
  });
}

// 해 그림자를 켠/끈 반대쪽 셰이더를 멈추지 않게 미리 컴파일 (KHR_parallel_shader_compile · renderer.compileAsync)
//  three 는 그림자 켬/끔이 셰이더 조건이라 재질마다 프로그램을 따로 만듦 → 해가 뜨고 질 때 섬 재질 셰이더를 통째로 새로 만들며 멈춤
//  object 아래 재질만 · 빛 · 안개는 scene 것 · compile 은 부르는 순간의 빛 상태로 프로그램을 고르므로 그 자리에서 바로 되돌림 (화면에 그리는 프레임은 바뀐 상태를 못 봄)
export function precompileOtherSunShadow(renderer, object, scene, sun, camera) {
  const on = sun.castShadow;
  sun.castShadow = !on;
  try { return Promise.resolve(renderer.compileAsync(object, camera, scene)).catch(() => {}); }
  catch { return Promise.resolve(); }
  finally { sun.castShadow = on; }
}
