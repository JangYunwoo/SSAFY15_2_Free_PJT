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
