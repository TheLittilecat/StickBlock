// Exercise the shipped player under a single origin for canvas pixel readback.
const {chromium} = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const source = process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock");

async function check(browser) {
  const page = await browser.newPage({viewport:{width:1484,height:1080}});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("requestfailed", r => errors.push(r.url()));
  const base = "http://127.0.0.1/";
  await page.route(base+"**",route=>{
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!/^[\w.-]+$|^art\/(?:cels\/)?[\w.-]+$/.test(file)) return route.abort();
    return route.fulfill({path:path.join(source,file)});
  });
  await page.goto(base+"practice.html");
  await page.keyboard.press("Escape");
  for (const continuous of [true,false]) {
    await checkTake(page,continuous);
    assert.deepEqual(errors,[]);
  }
  await checkAim(page);
  assert.deepEqual(errors,[]);
  await page.close();
}

// Exercise the actual sound button and keyboard restart on a local copy.
async function checkLocal(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  await page.goto(pathToFileURL(path.join(source,"practice.html")).href);
  await page.keyboard.press("Escape");
  await page.evaluate(()=>{
    const play=StickPerformer.prototype.playSound, paint=StickPerformer.prototype.paintShot;
    window.log={sounds:[],frames:0};
    StickPerformer.prototype.playSound=function(...args) {
      play.apply(this,args);
      log.sounds.push(args[0]);
      window.subject=this;
    };
    StickPerformer.prototype.paintShot=function(...args) {
      paint.apply(this,args);
      log.frames++;
    };
  });
  await page.click("#sound");
  await page.keyboard.press("r");
  await page.waitForFunction(()=>window.subject && !subject.busy && !subject.idling,null,{timeout:26000});
  const result=await page.evaluate(()=>({...log,ended:subject.audio.ended,pose:subject.rig.pose}));
  assert.deepEqual(result,{sounds:["scene"],frames:170,ended:true,pose:10});
  await page.close();
  console.log("PASS: file:// practice page, R, continuous soundtrack, all 170 cels and seated finish");
}

async function checkTake(page,continuous) {
  const {cels, sounds, elapsed, stopped, chain, drift, cues, chainDrift, activeMs} = await page.evaluate(async continuous=>{
    const scene = document.getElementById("scene");
    scene.replaceChildren();
    const p = new StickPerformer(scene,1,true);
    const cels = [], sounds = [], chain = [], drift = [], cues = [], chainDrift = [];
    let firstMove;
    const sound = p.playSound, shot = p.paintShot, show = p.rig.show;
    const start = performance.now();
    p.playSound = function(name, f) {
      sounds.push({name,frame:f ?? 0,ms:performance.now()-start});
      sound.call(this,name,f);
    };
    p.rig.show = function(...args) {
      show.apply(this,args);
      if (this.track === "enter" && this.pose === 1) firstMove = performance.now();
      if (this.track === "fall") {
        chain.push([this.pose,this.visibleBall.x]);
        if (continuous) {
          const frame = [315,316,318,319,320,321,322,324,332,333,334,335,336,
            337,338,339,340,342,343,344,349,350,351,352,354,355,356][this.pose];
          chainDrift.push(Math.abs(p.audio.currentTime-(frame-19)*1001/24000));
        }
      }
    };
    p.paintShot = function(strip,i,image) {
      shot.call(this,strip,i,image);
      const k = strip.k, frame = [117,182,246][k]+i;
      const record = {k,i,frame,pose:this.rig.pose};
      if (!i) cues.push(this.audio.currentTime);
      if (this.audio && !this.audio.paused && this.audio.readyState >= 2 && i>=4)
        drift.push(Math.abs(this.audio.currentTime-(continuous ? frame-19 : i)*1001/24000));
      if ([141,207,283,156,220,295,161,225,302,169,233,310].includes(frame)) {
        const a = this.shot.getContext("2d").getImageData(0,0,1484,1080).data;
        let black=0, orange=0, opaque=0;
        for(let j=0;j<a.length;j+=4) {
          if(a[j+3] < 200) continue;
          opaque++;
          if(a[j]<45 && a[j+1]<45 && a[j+2]<45) black++;
          if(j/4 >= 740*1484 && a[j]>160 && a[j]-a[j+2]>50 && a[j+1]>48) orange++;
        }
        Object.assign(record,{black,orange,opaque});
      }
      cels.push(record);
    };
    if (!continuous) await p.enter();
    await p.salvo(3,undefined,0,continuous);
    const elapsed = performance.now() - start;
    const activeMs = performance.now()-firstMove+1001/24;
    const stopped = !p.busy && !p.finish && !p.fx && !p.shot && p.rig.pose===10;
    p.dispose();
    return {cels,sounds,chain,elapsed,stopped,drift,cues,chainDrift,activeMs};
  },continuous);
  assert.equal(cels.length,170);
  for (const [k,n] of [53,52,65].entries())
    assert.deepEqual(cels.filter(c=>c.k===k).map(c=>c.i),Array.from({length:n},(_,i)=>i));
  const at = f => cels.find(c=>c.frame===f);
  for (const [frame,pose] of [[138,11],[139,12],[140,13],[156,4],[157,5],[159,15],
      [204,1],[205,2],[206,3],[215,3],[216,4],[217,5],[222,9],[223,0],
      [278,0],[279,1],[280,2],[281,2],[282,3],[310,3]]) assert.equal(at(frame).pose,pose,`frame ${frame}`);
  for (const n of [141,207,283]) assert(at(n).orange>1000,JSON.stringify(at(n)));
  for (const [black,breakup,empty] of [[156,161,169],[220,225,233],[295,302,310]]) {
    assert(at(black).black>400000);
    assert(at(breakup).black>90000 && at(breakup).black<at(black).black);
    assert.equal(at(empty).opaque,0);
  }
  assert(stopped);
  assert.deepEqual(chain.map(c=>c[0]),Array.from({length:27},(_,i)=>i));
  assert.deepEqual([0,15,17,19,26].map(i=>chain[i][1]),[449,434,423,418,418]);
  if (continuous) {
    assert.deepEqual(sounds.map(s=>s.name),["scene"]);
    for (const [k,frame] of [98,163,227].entries())
      assert(Math.abs(cues[k]-frame*1001/24000)<.1,`scene ${k} started at ${cues[k]}`);
    assert.equal(chainDrift.length,27);
    assert(Math.max(...chainDrift)<.1,`chain drift: ${Math.max(...chainDrift)}`);
    assert(Math.abs(activeMs-371*1001/24)<350,`whole scene duration: ${activeMs}`);
  } else {
    assert.deepEqual(sounds.map(s=>s.name),["enter","strike0","strike1","strike2","chain"]);
    assert.deepEqual(sounds.map(s=>s.frame),[0,0,65,129,0]);
  }
  assert(drift.length>120,"no audio playback");
  const p95 = drift.sort((a,b)=>a-b)[Math.floor(drift.length*.95)];
  assert(p95 < .1,`audio out of sync: ${p95}`);
  console.log("PASS:", continuous?"continuous":"independent", "170 ordered frames, arm poses, visible fire, ash, clean exits and chain");
  console.log("Audio cues (ms)", continuous? cues.map(t=>Math.round(t*1000)):sounds.map(s=>Math.round(s.ms)),
    "p95 drift (ms)", Math.round(p95*1000), "active (ms)",Math.round(activeMs),
    "incl. startup (ms)",Math.round(elapsed),"ideal",Math.round(371*1001/24));
}

async function checkAim(page) {
  const result = await page.evaluate(async()=>{
    const p=new StickPerformer(document.getElementById("scene"),1,false);
    const rect={left:417,top:167,width:811,height:571};
    const frames=[],black=[];
    const draw=StickEffects.prototype.draw;
    let hit=-1, frame;
    StickEffects.prototype.draw=function(f) {
      const ctx=this.layer.getContext("2d");
      const orig=ctx.drawImage;
      ctx.drawImage=function(...args) {
        const m=ctx.getTransform(), [,,w,h,x,y]=StickFrames.fire[f];
        const [dx,dy]=[args[5],args[6]];
        const pt=m.transformPoint({x:dx,y:dy});
        frames.push([f,Math.round(pt.x)-x,Math.round(pt.y)-y,args[7]/w,args[8]/h]);
        orig.apply(this,args);
      };
      frame=f;
      draw.call(this,f);
      if (f>=6 && f<=14) black.push(ctx.getImageData(420,730,1,1).data[3]);
      ctx.drawImage=orig;
    };
    await p.aim(()=>rect,()=>{hit=frame});
    p.dispose();
    return {frames,black,hit};
  });
  assert.deepEqual(result.frames,Array.from({length:16},(_,i)=>[i,272,0,1,1]));
  assert.equal(result.hit,13);
  assert.deepEqual(result.black,[0,0,0,51,102,153,204,255,255]);
  console.log("PASS: 16 isolated fire cels match reference coordinates and size; burn opacity",result.black);
}

(async()=>{
  const browser=await chromium.launch({channel:"msedge",headless:true,
    args:["--autoplay-policy=no-user-gesture-required","--mute-audio"]});
  try {
    await checkLocal(browser);
    await check(browser);
  } finally {await browser.close()}
})();
