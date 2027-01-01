// Deterministic dynamics checks; run separately from the real pointer tests.
const assert = require("node:assert/strict");
const path = require("node:path");
const source = process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock");
require(path.join(source,"motion.js"));
require(path.join(source,"art/gestures.js"));
require(path.join(source,"art/frames.js"));
require(path.join(source,"rig.js"));
const make = () => new StickMotion(1484,1080,{x:449,y:1041},{x:250,y:1067},false,0);
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
let maxLength=0, maxError=0;
function lengths(sim) {
  const {ball,ankle,knee,hip,shoulder,head,limbs,w,h} = sim;
  const error = (a,b,expected)=> {
    maxError=Math.max(maxError,Math.abs(dist(a,b)-expected));
    assert(maxError<.001,`bone stretched by ${maxError}`);
  };
  for (const limb of limbs) {
    error(limb.root,limb.mid,limb.upper);
    error(limb.mid,limb.end,limb.lower);
  }
  error(hip,knee,114);
  error(knee,ankle,64);
  error(hip,shoulder,Math.hypot(24,115));
  error(head,shoulder,Math.hypot(25,34));
  maxLength=Math.max(maxLength,dist(ball,ankle));
  assert(maxLength<=206.001);
  for(const p of [ball,ankle,head]) {
    assert(p.x>=p.r-.001 && p.x<=w-p.r+.001 && p.y>=p.r-.001 && p.y<=h-p.r+.001,
      JSON.stringify(p));
  }
}

const sim=make();
sim.advance(17,{x:950,y:290});
assert(sim.ball.x>449 && sim.ball.x<700 && sim.ball.y<1041 && sim.ball.y>800);
const v=sim.ball.vx;
assert(v>0);
sim.release(17,true);
assert.equal(sim.ball.vx,v);
sim.advance(50);
const before=sim.ball.x, speed=sim.ball.vx;
sim.grab(50);
assert.equal(sim.ball.x,before);
assert.equal(sim.ball.vx,speed);
for(let i=1;i<=450;i++) sim.advance(50+i*16,{x:730,y:250});
assert(sim.head.y>sim.hip.y && sim.hip.y>sim.ankle.y && sim.ankle.y>sim.ball.y);
assert(dist(sim.back.end,sim.front.end)>65);
assert(sim.ball.y>250 && sim.ball.y<260,"chain tension should pull back on held weight");
const old=sim.head.vx;
sim.aim({x:1,y:0,weight:1});
assert.equal(sim.front.end.x,sim.shoulder.x+129);
sim.recoil(1,0);
assert(sim.head.vx<old);
sim.aim(null);
const start=sim.time;
sim.release(start,false);
let bounced=false;
for(let i=1; i<=240 && !sim.done;i++) {
  sim.advance(start+i*16);
  lengths(sim);
  if (sim.ball.y>970 && sim.ball.vy<-45) bounced=true;
}
assert(bounced && sim.landed && sim.done);
console.log("PASS: spring lag, retained velocity, re-grab, suspended skeleton, kickback, floor bounce and rest");

// Read the displayed ball at the instant of pointerdown, before the film
// timeline is interrupted. Test both orientations and a taller viewport.
const rig = Object.create(StickRig.prototype);
let pickups=0;
for (const h of [1080,1520]) {
  for (const track of ["enter","fall"]) {
    for (const left of track==="enter" ? [false] : [false,true]) {
      for (const [pose,[,,x,y]] of StickFrames[track].entries()) {
        Object.assign(rig,{track,pose,w:1484,h,s:1,x:left?984:0,y:h-288,left});
        const ball={x:left?1484-x:x,y:h-(track==="enter"?736:288)+y};
        const s=rig.pickup(ball,0);
        assert(dist(s.ball,ball)<.001,`${track} ${pose} pickup displaced the ball`);
        lengths(s);
        s.advance(16,ball);
        assert(dist(s.ball,ball)<1);
        s.release(16,true);
        for(let t=32;t<5000 && !s.done;t+=16) {
          s.advance(t);
          lengths(s);
        }
        assert(s.done);
        pickups++;
      }
    }
  }
}
for (const x of [448,426,360]) {
  const s=make();
  for(let t=16;t<=640;t+=16) s.advance(t,{x,y:1041});
  s.release(640,true);
  for(let t=656;t<4000 && !s.done;t+=16) s.advance(t);
  assert(s.done && s.dir===1 && Math.abs(s.ankle.x-250)<.1 && Math.abs(s.ball.x-x)<.5);
}
rig.sim=make();
for(const [dx,dy] of [[-25,0],[15,-20],[0,-25],[25,0]]) {
  const {shoulder,front}=rig.sim;
  rig.aim={box:{x:shoulder.x+dx-5,y:shoulder.y+dy-5,w:10,h:10},frame:3};
  rig.sim.aim(rig.plan());
  lengths(rig.sim);
  assert(dist(front.end,{x:shoulder.x+.8*dx,y:shoulder.y+.8*dy})<.001);
}
console.log("PASS:",pickups,"in-motion pickups, slack after release, bent-elbow aim at close range");

let seed=8391, longest=0;
const random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
for (const hz of [30,60,90,120,165]) {
  for(let i=0;i<60;i++){
    const s=make();
    let t=0;
    for(let j=0;j<3;j++){
      const pointer={x:random()*1750-130,y:random()*1380-150};
      for(let k=0;k<hz/5;k++) {
        s.advance(t+=1000/hz,pointer);
        lengths(s);
      }
    }
    s.release(t,true);
    const began=t;
    for(let k=0;k<5*hz && !s.done;k++){
      s.advance(t+=1000/hz);
      lengths(s);
    }
    assert(s.done && s.ball.y===1041 && s.ankle.y===1067,"failed to settle");
    longest=Math.max(longest,t-began);
  }
}
console.log("PASS: 300 throws at 30/60/90/120/165 Hz; peak chain, bone error, longest settle (ms)",
  maxLength.toFixed(4),maxError.toFixed(6),Math.round(longest));
const frames = Object.entries(StickGestures);
assert.equal(frames.length,50);
for(const [n,cel] of frames){
  const drawing=typeof cel==="number" ? StickGestures[cel] : cel;
  assert(drawing[0].startsWith("M") && drawing[0].endsWith("Z") && drawing[1]>0 && drawing[2]>0, n);
}
console.log("PASS: 50 source frames including held poses, ankle anchors and closed outlines");

// Replay real pose and render calls on a deterministic high-refresh clock.
// Edge tests separately measure the forearm endpoint drawn to the canvas.
globalThis.devicePixelRatio=1;
globalThis.Path2D=class {};
const noop=()=>{};
const ctx={resetTransform:noop,setTransform:noop,clearRect:noop,translate:noop,rotate:noop,
  scale:noop,save:noop,restore:noop,beginPath:noop,moveTo:noop,quadraticCurveTo:noop,
  stroke:noop,fill:noop,arc:noop,roundRect:noop,createRadialGradient:()=>({addColorStop:noop})};
for(const hz of [60,144,165]) {
  const s=make();
  const r=Object.assign(Object.create(StickRig.prototype),{sim:s,s:1,player:{live:true},
    canvas:{style:{},getContext:()=>ctx},handle:{style:{}}});
  let previous,hand,lastFrame=-1,peak=0,count=0,repeats=0,shots=0;
  for(let i=1;i<=hz*5;i++) {
    const t=i*1000/hz;
    s.advance(t,{x:690+Math.sin(t*.003)*300,y:190+Math.cos(t*.004)*90});
    if(t<1000)continue;
    const f=Math.floor((t-1000)*24/1001)%29;
    if(f===lastFrame) r.draw();
    else if(f>=1 && f<=14) {
      r.pointAt({x:920,y:50,w:300,h:170},f<3||f>=13?f:3,f===4);
      if(f===4){ r.fire(); shots++; }
    } else r.show(0);
    lastFrame=f;
    if(previous) {
      count++;
      if(dist(previous,r.visibleBall)<1e-6) repeats++;
      peak=Math.max(peak,dist(hand,r.hand));
    }
    previous=r.visibleBall;
    hand=r.hand;
  }
  assert(shots>=4 && repeats===0 && peak*hz<6700,JSON.stringify({shots,hz,repeats,peak}));
  console.log(`PASS: ${hz} Hz, ${shots} shots, ${repeats}/${count} repeated weight positions, peak wrist step ${peak.toFixed(1)} px`);
}
