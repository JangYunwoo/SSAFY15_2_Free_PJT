uniform float dashLength;
uniform float gapLength;
uniform float opacity;
varying float arcDistance;
varying float across;
void main(){
 if(mod(arcDistance,dashLength+gapLength)>dashLength)discard;
 float edge=smoothstep(.24,.42,abs(across-.5));
 vec3 color=mix(vec3(.96,.92,.82),vec3(.08,.11,.13),edge);
 gl_FragColor=vec4(color,opacity);
}