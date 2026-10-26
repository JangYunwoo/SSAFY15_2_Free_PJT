uniform vec2 nextCenterXZ;
uniform float nextRadius;
uniform float lineWidth;
attribute float groundHeight;
varying float arcDistance;
varying float across;
void main(){
 arcDistance=uv.x*6.28318530718*nextRadius;
 across=uv.y;
 vec2 p=nextCenterXZ+position.xz*(nextRadius+(uv.y-.5)*lineWidth);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p.x,groundHeight+.035,p.y,1.);
}