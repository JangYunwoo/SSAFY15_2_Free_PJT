export function solidSurfaceHeight(solid, x, z) {
  if (Math.abs(x-solid.x)>solid.width/2 || Math.abs(z-solid.z)>solid.depth/2) return null;
  if (!solid.geometry) return solid.y+solid.height/2;
  const { vertices:v, indices } = solid.geometry;
  let top = null;
  for (let i=0;i<indices.length;i+=3) {
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const denominator=(v[b+2]-v[c+2])*(v[a]-v[c])+(v[c]-v[b])*(v[a+2]-v[c+2]);
    if (Math.abs(denominator)<1e-8) continue;
    const u=((v[b+2]-v[c+2])*(x-v[c])+(v[c]-v[b])*(z-v[c+2]))/denominator;
    const w=((v[c+2]-v[a+2])*(x-v[c])+(v[a]-v[c])*(z-v[c+2]))/denominator;
    if (u>=-1e-6 && w>=-1e-6 && u+w<=1+1e-6) {
      const y=u*v[a+1]+w*v[b+1]+(1-u-w)*v[c+1];
      top=top===null?y:Math.max(top,y);
    }
  }
  return top;
}
