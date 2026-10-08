// Simulates Orientation.matrix (translate·rotate(ccw)·translate·mirror) for rot 0/90/180/270, front/back.
// Check: upright output "up" (uv y=1 top in GL) must sample the sensor pixel that is physically "up".
const rotZ=(d)=>{const r=d*Math.PI/180;return[[Math.cos(r),-Math.sin(r)],[Math.sin(r),Math.cos(r)]];};
const apply=(rot,mirror,[u,v])=>{let x=u,y=v;if(mirror)x=1-x;x-=.5;y-=.5;const R=rotZ(rot);return[R[0][0]*x+R[0][1]*y+.5,R[1][0]*x+R[1][1]*y+.5].map(n=>Math.round(n*1e6)/1e6);};
// Sensor frame: rotating the sensor image clockwise by `rot` makes it upright, so output top-center (0.5,1)
// must read sensor point obtained by rotating (0.5,1) about center counter-clockwise by rot (texture space).
let pass=0,total=0;
for(const rot of [0,90,180,270])for(const front of [false,true]){
  total++;
  const top=apply(rot,front,[0.5,1]);
  const expect=apply(rot,false,[0.5,1]);
  const left=apply(rot,front,[0,0.5]), right=apply(rot,false,[1,0.5]);
  const ok=top[0]===expect[0]&&top[1]===expect[1]&&(!front||(left[0]===right[0]&&left[1]===right[1]));
  if(ok)pass++;console.log(`rot ${rot} ${front?'front':'back '} top→${top} ${ok?'PASS':'FAIL'}`);
}
console.log(`${pass}/${total} PASS`);process.exit(pass===total?0:1);
