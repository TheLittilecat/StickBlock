// Run with Node + playwright-core. Uses a temporary Edge profile and a loopback fixture.
const {chromium} = require("playwright-core");
const {once} = require("node:events");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const {pathToFileURL} = require("node:url");

const source = process.env.TEST_EXTENSION || path.resolve(__dirname, "../StickBlock");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stick-rig-"));
const ext = path.join(tmp, "StickBlock");
fs.cpSync(source, ext, {recursive:true, filter:p => path.basename(p) !== "_metadata"});
const server = http.createServer((req, res) => {
  res.writeHead(200, {"Content-Type":"text/html;charset=utf-8"});
  res.end(`<!doctype html><style>body{margin:0;background:white}
  #wide{position:absolute;left:80px;top:85px;width:910px;height:52px;background:lime}
  #back{display:block;width:100vw;height:100vh}</style>
  <a href="#navigate" id="back"></a><button id="wide">click</button>
  <script>let hits=0;document.onclick=()=>hits++</script>`);
});

async function test(ctx) {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker",{timeout:10000});
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://fixture.test:${server.address().port}/`);
  const msg = type => sw.evaluate(async type => {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    return chrome.tabs.sendMessage(tab.id, {type}, {frameId:0});
  }, type);
  async function panel(active, available = true) {
    const ui = await ctx.newPage();
    ui.on("pageerror", e => errors.push(e.message));
    // A real extension popup opens over the current tab. Loading it as the
    // active tab first would start a second, competing query for popup.html.
    await page.bringToFront();
    await ui.goto(sw.url().replace("worker.js","popup.html"));
    await ui.waitForSelector("#pick[title]", {timeout:4000});
    const toggle = ui.getByRole("switch", {name:"手动拦截"});
    assert.equal(await ui.locator("button,select,input,a").count(),1);
    assert.equal(await toggle.count(),1);
    assert.equal(await toggle.getAttribute("aria-checked"), String(active));
    assert.equal(await toggle.isEnabled(), available);
    assert.equal((await ui.locator("body").innerText()).trim(), "手动拦截");
    return ui;
  }
  const hit = ([x,y]) => page.evaluate(([x,y]) => {
    const item = document.elementFromPoint(x,y);
    return item === document.querySelector("html>div");
  }, [x,y]);
  await page.waitForFunction(() => document.elementFromPoint(449,1041) === document.querySelector("html>div"));
  await page.waitForTimeout(350);
  assert(await hit([449,1041]));
  assert(!await hit([195,916]), "head should pass clicks through");
  assert(!await hit([342,1072]), "chain should pass clicks through");
  const waitAt = ([x,y]) => page.waitForFunction(([x,y])=>
    document.elementFromPoint(x,y)===document.querySelector("html>div"),[x,y],{timeout:3000});
  async function ground() {
    await page.waitForFunction(()=>{
      const host=document.querySelector("html>div");
      for (let x=4;x<innerWidth;x+=6)
        if (document.elementFromPoint(x,innerHeight-16)===host) return true;
    },null,{timeout:5000});
    // Locate the stationary ball without assuming a particular throw speed.
    return page.evaluate(async()=>{
      const host=document.querySelector("html>div");
      const start=performance.now();
      let since=start,last;
      while(performance.now()-start<5000) {
        const y=innerHeight-39*Math.min(innerWidth/1484,innerHeight/1080);
        let left,right;
        for(let x=0;x<innerWidth;x+=3) if (document.elementFromPoint(x,y)===host) {
          left??=x; right=x;
        }
        const now=performance.now(), x=(left+right)/2;
        if (last!==x) since=now;
        if (now-since>650) return [x,y];
        last=x;
        await new Promise(done=>setTimeout(done,35));
      }
      throw Error("weight did not settle");
    });
  }
  const drag = async (a,b) => {
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(...b, {steps:12});
    await waitAt(b);
    await page.waitForTimeout(230);
    await page.mouse.up();
    const end=await ground();
    assert(await hit(end) && !await hit(b), "weight did not fall after release");
    assert.equal(await page.evaluate(()=>hits),0);
    assert(!page.url().includes("#navigate"));
    return end;
  };
  let point=await drag([449,1041],[1095,440]);
  const open = await panel(false);
  await open.evaluate(()=>pick.click());
  await page.waitForFunction(()=>getComputedStyle(document.body).cursor==="crosshair");
  if (!open.isClosed()) await open.close();
  assert.deepEqual(await msg("pickerState"), {active:true,count:0});
  const close = await panel(true);
  await close.evaluate(()=>pick.click());
  await close.waitForFunction(()=>pick.ariaChecked==="false" && !pick.disabled);
  await close.close();
  assert.equal((await msg("pickerState")).active,false);
  assert.deepEqual(await msg("togglePicker"), {active:true,count:0});
  console.log("PASS: exactly one popup control, current-tab state, toggle on/off");
  point=await drag(point,[420,180]);
  point=await drag(point,[1220,910]);
  assert.deepEqual(await msg("pickerState"), {active:true,count:0});
  await page.click("#wide");
  await page.locator("#wide").waitFor({state:"hidden",timeout:1800});
  assert.equal((await msg("pickerState")).count,1);
  await page.keyboard.press("Control+z");
  await page.locator("#wide").waitFor({state:"visible",timeout:1800});
  await page.keyboard.press("Escape");
  assert(await hit(point));
  await page.setViewportSize({width:742,height:540});
  point=point.map(x=>x/2);
  await waitAt(point);
  await page.mouse.move(...point);
  await page.mouse.down();
  await page.mouse.move(330,230,{steps:6});
  await page.evaluate(()=>{
    const ad=document.createElement("div");
    ad.className="ad-unit";
    ad.textContent="Ad content while dragging";
    ad.style.cssText="position:fixed;left:0;top:0;width:400px;height:140px";
    document.body.append(ad);
  });
  await page.locator(".ad-unit[inert]").waitFor({state:"visible",timeout:1500});
  await page.mouse.move(520,190,{steps:5});
  await waitAt([520,190]);
  await page.mouse.up();
  await page.mouse.click(310,310);
  await page.waitForURL("**/#navigate",{timeout:1200});
  await page.locator(".ad-unit").waitFor({state:"hidden",timeout:3000});
  console.log("PASS: dragging, picker, undo, viewport scale, ads during drag, page clicks");

  await sw.evaluate(()=>setProtection(false));
  await page.waitForFunction(()=>!document.querySelector("html>div"));
  const restoredAd = page.locator(".ad-unit");
  assert(await restoredAd.isVisible());
  const paused = await panel(false);
  await paused.evaluate(()=>pick.click());
  await page.waitForFunction(()=>getComputedStyle(document.body).cursor==="crosshair");
  if (!paused.isClosed()) await paused.close();
  await restoredAd.click({timeout:2000});
  await restoredAd.waitFor({state:"hidden",timeout:2000});
  await page.keyboard.press("Control+z");
  await restoredAd.waitFor({state:"visible",timeout:2000});
  await page.keyboard.press("Escape");
  assert(await page.locator("#wide").isVisible());
  assert.deepEqual(await sw.evaluate(()=>chrome.declarativeNetRequest.getEnabledRulesets()),[]);
  await sw.evaluate(()=>setProtection(true));
  await page.goto("edge://extensions/");
  const protectedUi=await panel(false, false);
  await protectedUi.close();
  console.log("PASS: manual toggle independent of automatic filtering; protected tab disabled");

  if (await sw.evaluate(()=>chrome.extension.isAllowedFileSchemeAccess())) {
    for (const name of ["practice","replay"]) {
      await page.goto(pathToFileURL(path.join(ext, name+".html")).href);
      await sw.evaluate(()=>restoreProtection());
      assert.equal(await page.locator("html > div").count(),0);
      if (name==="practice") assert.equal(await page.locator("#scene > div").count(),1);
    }
    console.log("PASS: local practice and video have no duplicate overlay");
  }

  const options = await sw.evaluate(()=>chrome.runtime.getURL(chrome.runtime.getManifest().options_page));
  await page.goto(options);
  await page.keyboard.press("Escape");
  await page.getByRole("link",{name:"原片回放"}).click();
  await page.waitForFunction(()=>document.querySelector("#movie")?.readyState >= 2);
  const clip=await page.locator("#movie").evaluate(v=>{
    v.pause();
    v.currentTime=0;
    return [v.videoWidth,v.videoHeight,Math.round(v.duration*1000)];
  });
  assert.deepEqual(clip,[1484,1080,20020]);
  await page.waitForFunction(()=>!document.querySelector("#movie").seeking);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(()=>document.querySelector("#frame").value==="002 / 480");
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(()=>document.querySelector("#frame").value==="001 / 480");
  const muted=await page.locator("#movie").evaluate(v=>v.muted);
  await page.keyboard.press("m");
  assert.equal(await page.locator("#movie").evaluate(v=>v.muted),!muted);
  await page.keyboard.press("1");
  assert.equal(await page.locator("#native").innerText(),"适应");
  await page.getByRole("link",{name:"练习场"}).click();
  await page.waitForURL(options);
  console.log("PASS: options → offline replay, video decoding, frame stepping, mute, 1:1 and return");

  // Exercise the same classes with deterministic frame numbers in the practice page.
  await page.keyboard.press("Escape");
  await page.evaluate(()=>{
    const scene = document.getElementById("scene");
    scene.replaceChildren();
    scene.onclick = null;
    scene.style.background="white";
    document.getElementById("tools").remove();
    window.player = new StickPerformer(scene,1,false);
    window.rig = player.rig;
  });
  const read = () => page.evaluate(()=>{
    const r = rig.handle.getBoundingClientRect();
    return {ball:[r.left+r.width/2,r.top+r.height/2], x:rig.x, y:rig.y,
      chain:Math.hypot(rig.ball.x-rig.x-250,rig.ball.y-rig.y-275), radius:r.width/2,
      width:rig.canvas.width, dpr:devicePixelRatio, left:rig.left,
      found:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===player.host};
  });
  const start=await read();
  assert.equal(start.dpr,2);
  assert.equal(start.width,504);
  assert.equal(start.radius,19);
  await page.mouse.move(...start.ball);
  await page.mouse.down();
  await page.mouse.move(213,520);
  await page.waitForTimeout(180);
  assert(Math.abs((await read()).x)<1,"moving into slack should not move the foot");
  await page.mouse.move(622,380,{steps:6});
  await page.waitForFunction(()=>rig.sim && rig.x>500);
  assert((await read()).x>500);
  for(const p of [[19,19],[720,20],[720,520],[20,520],[354,180],[540,360]]) {
    await page.mouse.move(...p,{steps:5});
    await page.waitForFunction(([x,y])=>Math.hypot(rig.ball.x*.5-x,rig.ball.y*.5-y)<14,p);
    const data=await read();
    assert(data.chain<=206.001 && data.found, JSON.stringify(data));
  }
  await page.mouse.up();
  await page.waitForFunction(()=>!rig.raf);
  const resting=await read();
  assert(Math.abs(resting.ball[1]-520.5)<.1 && resting.chain<=206.001);
  console.log("PASS: 2× canvas, joints, slack and taut chain, corners and settling",resting);

  const samples = await page.evaluate(async()=>{
    const img=new Image();
    img.src="art/plume.webp";
    await img.decode();
    const result=[];
    for(const [w,h] of [[650,34],[36,435],[406,285],[20,20]]) {
      let hits=0, flames=0, shards=0;
      const fx=new StickEffects(player,img,()=>({left:22,top:35,width:w,height:h}),()=>hits++);
      const ctx=fx.layer.getContext("2d");
      const original=ctx.drawImage;
      ctx.drawImage=function(...args) {
        const {a,b,c,d}=this.getTransform();
        if(Math.abs(Math.hypot(a,b)-Math.hypot(c,d))>.00001 || Math.abs(a*c+b*d)>.00001 ||
           args[3]!==args[7] || args[4]!==args[8])
          throw Error("non-uniform fire transform");
        flames++;
        return original.apply(this,args);
      };
      for(let f=0;f<25;f++) {
        fx.pose(f+4,f<=8 ? 3 : 0);
        fx.draw(f);
        if(f===18) {
          const pixels=ctx.getImageData(0,0,fx.layer.width,fx.layer.height).data;
          for(let j=3;j<pixels.length;j+=4) if(pixels[j]) shards++;
        }
      }
      result.push({w,h,hits,flames,shards,adaptive:!!fx.pieces});
      fx.remove();
    }
    return result;
  });
  for(const sample of samples) {
    assert.equal(sample.hits,1);
    assert.equal(sample.flames,16);
    assert(sample.shards>0);
    assert.equal(sample.adaptive,sample.w!==406);
  }
  console.log("PASS: uniform flame transforms, source + adaptive shattering", samples);
  const aim = await page.evaluate(()=>{
    const shoulder = {x:(rig.x+(rig.left ? 331 : 169))*rig.s, y:(rig.y+179)*rig.s};
    return [[-250,0],[250,0],[0,-200],[0,200],[-36,0],[0,32]].map(([x,y])=>{
      const hand=rig.pointAt({x:shoulder.x+x-10,y:shoulder.y+y-10,w:20,h:20},4);
      return Math.abs(Math.hypot(hand.x-shoulder.x, hand.y-shoulder.y)-129*rig.s)<.1 &&
        Math.sign(x||y)===Math.sign(x? hand.x-shoulder.x : hand.y-shoulder.y);
    });
  });
  assert(aim.every(Boolean));
  console.log("PASS: four aim directions, constant arm length");
  await page.evaluate(()=>player.salvo(1));
  assert.deepEqual((await read()).ball,resting.ball);
  // Force all 75 frames through the actual rig, including held cels. Normal-speed
  // playback and mid-gesture interruption are covered by check-ads.cjs.
  const sequence = await page.evaluate(async()=>{
    const timeline=player.timeline, records=[];
    player.timeline=async(n,draw)=>{
      for(let f=0;f<n;f++) {
        draw(f);
        const {track,pose,visibleBall,handle}=rig;
        const r=handle.getBoundingClientRect();
        const found=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===player.host;
        records.push({f,track,pose,x:visibleBall.x,y:visibleBall.y,found,gesture:rig.motion?.gesture});
      }
    };
    await player.idle(true);
    await player.idle(false);
    await player.idle(false);
    player.timeline=timeline;
    return records;
  });
  assert.equal(sequence.length,75+71+32);
  assert(sequence.every(r=>r.found));
  assert.equal(sequence[9].pose,7);
  assert.equal(sequence[16].pose,7);
  assert(Math.abs(sequence[24].x-sequence[0].x-(resting.left?15:-15))<.01);
  assert(Math.abs(sequence[29].x-sequence[0].x-(resting.left?31:-31))<.01);
  assert.equal(sequence[62].pose,26);
  assert.equal(sequence[63].track,"poses");
  assert.equal(sequence[75].gesture,1254);
  assert.deepEqual(sequence.slice(102,123).map(r=>r.gesture),Array.from({length:21},(_,i)=>812+i));
  assert(Math.abs(sequence[157].x-sequence[146].x)>3);
  assert.deepEqual((await read()).ball,resting.ball);
  console.log("PASS: film pull, new rise and arm sweep, seated pull and no position drift");

  await page.evaluate(()=>{void player.idle(true)});
  await page.waitForFunction(()=>rig.track==="fall" && rig.pose===26);
  const mid=(await read()).ball;
  await page.mouse.move(...mid);
  await page.mouse.down();
  assert(await page.evaluate(()=>player.dragging && !player.idling && !player.finish));
  await page.mouse.move(95,400,{steps:6});
  await page.waitForTimeout(720);
  await page.mouse.up();
  await page.waitForFunction(()=>!rig.raf);
  const mirrored=await read();
  assert(await page.evaluate(()=>rig.left && rig.canStand()));
  await page.evaluate(()=>{void player.idle(true)});
  await page.waitForFunction(()=>rig.track==="fall" && rig.pose===26);
  assert(Math.abs((await read()).ball[0]-mirrored.ball[0]-15.5)<.1);
  await page.evaluate(()=>player.cancel());
  assert.deepEqual((await read()).ball,mirrored.ball);
  await page.mouse.move(...mirrored.ball);
  await page.mouse.down();
  await page.mouse.move(32,19,{steps:6});
  await page.waitForFunction(()=>rig.sim && rig.ball.y<90);
  await page.mouse.up();
  await page.waitForFunction(()=>!rig.raf);
  assert(await page.evaluate(()=>rig.canStand() && rig.ball.y===rig.h-39));
  await page.evaluate(()=>{player.shortPull=true});
  await page.evaluate(()=>{void player.idle(false)});
  await page.waitForFunction(()=>rig.motion?.strain>.5);
  assert((await read()).found);
  await page.evaluate(()=>player.dispose());
  assert(await page.evaluate(()=>!player.finish && !player.idleTimer && !player.host.isConnected));
  console.log("PASS: grab the moving weight, mirrored pull, corner fallback and cleanup");
  assert.deepEqual(errors,[]);
  console.log("PASS: firing from relocated position; no runtime errors");
}

(async()=>{
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const ctx=await chromium.launchPersistentContext("",{
    channel:"msedge", headless:true, viewport:{width:1484,height:1080},deviceScaleFactor:2,
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--headless=new","--disable-extensions-except="+ext,"--load-extension="+ext,
      "--no-first-run","--disable-background-networking","--host-resolver-rules=MAP fixture.test 127.0.0.1"]
  });
  try { await test(ctx); }
  finally { await ctx.close(); }
})().finally(()=>{
  server.close();
  fs.rmSync(tmp,{recursive:true,force:true});
});
