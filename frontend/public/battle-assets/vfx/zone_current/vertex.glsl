uniform vec2 centerXZ;
uniform float radius;
uniform float wallHeight;
attribute float groundHeight;
varying vec2 arenaUV;
varying float arcDistance;
void main(){
 arenaUV=uv;
 arcDistance=uv.x*6.28318530718*radius;
 vec3 p=vec3(centerXZ.x+position.x*radius,groundHeight+(position.y+.5)*wallHeight,centerXZ.y+position.z*radius);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}