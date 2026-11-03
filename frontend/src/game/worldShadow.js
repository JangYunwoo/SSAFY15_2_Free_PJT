export function configureWorldShadow(mesh, flat) {
  mesh.receiveShadow = true;
  if (!flat && mesh.castShadow) mesh.userData.castable = true;
}
