uniform vec2 centerXZ;
uniform float radius;
uniform float time;
uniform float opacity;
uniform float effectStrength;
varying vec2 arenaUV;
varying float arcDistance;
void main(){
 bool outside=distance(cameraPosition.xz,centerXZ)>radius;
 if(outside&&!gl_FrontFacing)discard;
 float stripe=1.-smoothstep(.035,.085,abs(fract(arcDistance/2.5)-.5));
 float fade=1.-smoothstep(.04,1.,arenaUV.y);
 float movement=mix(1.,.86+.14*sin(time*1.6+arenaUV.y*5.),effectStrength);
 float a=opacity*(.12+.45*stripe)*fade*movement*clamp(effectStrength,.15,1.);
 gl_FragColor=vec4(vec3(.19,.40,.44),a);
}