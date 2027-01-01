// Headless Edge, an isolated profile, and local fixtures only. No test hooks ship.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const {once} = require("node:events");
const {chromium} = require("playwright-core");

const dir = fs.mkdtempSync(path.join(os.tmpdir(),"stick-ads-"));
const ext = path.join(dir,"StickBlock");
fs.cpSync(process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock"),ext,
  {recursive:true,filter:f=>path.basename(f)!=="_metadata"});
const reached = [];
const server = http.createServer((req,res)=>{
  reached.push(req.url);
  res.setHeader("Cache-Control","no-store");
  if (req.url.startsWith("/ads/") || req.url.startsWith("/widgets/")) {
    res.setHeader("Content-Type","image/gif");
    res.end(Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==","base64"));
    return;
  }
  if (req.url.startsWith("/promo.js")) {
    res.setHeader("Content-Type","application/javascript");
    res.end("window.promoted = true");
    return;
  }
  res.setHeader("Content-Type","text/html;charset=utf-8");
  res.end(`<!doctype html><style>
    body{margin:0;background:#fff} .slot{position:absolute;top:70px;left:382px;
    background:#1266dd;width:470px;height:210px}
    </style><body>
    <main class="ad-banner"><article>广告行业新闻</article></main>
    <div class="ad-slot"><form><input type="password"></form></div>
    <div class="ad-unit" contenteditable="true">editor</div>
    <button aria-label="广告">广告设置</button>
    <div class="header address download shadow">Advertisement</div>
    <div class="ad">AD 2026</div><div class="ads">ordinary</div>
    <div class="idx_tonglan_ad">unrelated on other sites</div>
    <div id="item" class="slot">Summer offers</div>
    ${req.url==="/early"?'<img src="/ads/banners/early.gif" width="1" height="1">':""}
    ${req.url==="/except"?'<div id="exception" class="ad-unit">keep</div>':""}`);
});

// Observe actual canvas pixels and poses in the extension's isolated world.
// No changes to timing, rule matches, hit handling, DOM or drawing.
async function setObserver(tabId) {
  await chrome.scripting.executeScript({target:{tabId},func:observe});
  function observe() {
  const log = globalThis.samples = {fire:0,ash:0,effects:0,poses:[],popups:0,hits:0,fragments:0,launches:[]};
  // Read the endpoint of the actual front forearm path in CSS pixels. The
  // rendered pose is between physics ticks, so the raw particle is ahead of it.
  let wrist;
  const curve=CanvasRenderingContext2D.prototype.quadraticCurveTo;
  CanvasRenderingContext2D.prototype.quadraticCurveTo=function(cx,cy,x,y){
    const rig=globalThis.lastPlayer?.rig;
    if (rig?.sim && rig.canvas===this.canvas) {
      const p=this.getTransform().transformPoint({x,y});
      wrist={x:p.x/devicePixelRatio+parseFloat(this.canvas.style.left),
        y:p.y/devicePixelRatio+parseFloat(this.canvas.style.top)};
    }
    return curve.call(this,cx,cy,x,y);
  };
  const draw = StickEffects.prototype.draw;
  StickEffects.prototype.draw = function(i,burn) {
    draw.call(this,i,burn);
    const rig=this.player.rig, sim=rig.sim;
    if (!i && sim) {
      const {shoulder}=sim.view;
      const dx=wrist.x/rig.s-shoulder.x, dy=wrist.y/rig.s-shoulder.y;
      const tx=(this.box.x+this.box.w/2)/rig.s-shoulder.x;
      const ty=(this.box.y+this.box.h/2)/rig.s-shoulder.y;
      log.shot={x:this.hand.x,y:this.hand.y,held:sim.held,alignment:(dx*tx+dy*ty)/Math.hypot(dx,dy)/Math.hypot(tx,ty),
        gap:Math.hypot(this.hand.x-wrist.x,this.hand.y-wrist.y),drift:0,swing:0};
      log.launches.push(log.shot);
    }
    if (log.shot && sim && i>0 && i<=8) {
      const shot=log.shot;
      shot.drift=Math.max(shot.drift,Math.hypot(this.hand.x-shot.x,this.hand.y-shot.y));
      shot.swing=Math.max(shot.swing,Math.hypot(wrist.x-shot.x,wrist.y-shot.y));
    }
    if (!this.layer.isConnected || !this.layer.width || !this.layer.height) return;
    if (!this.seen) { this.seen=true; log.effects++; log.box=this.box; }
    if (this.burned && !this.hitObserved) {
      this.hitObserved=true; log.hits++; log.hitFrame=i;
      log.heldOnImpact=!!sim?.held;
    }
    if (i<4 || (i<13 && this.seenFire) || (i>=13 && i<16) || i>21 || (i>=16 && this.seenAsh)) return;
    const ctx=this.layer.getContext("2d");
    const px=ctx.getImageData(0,0,this.layer.width,this.layer.height).data;
    let orange=0, black=0;
    for(let k=0;k<px.length;k+=4) {
      if(px[k+3]<170) continue;
      if(px[k]>160 && px[k]-px[k+2]>50 && px[k+1]>48) orange++;
      if(px[k]<32 && px[k+1]<32 && px[k+2]<32) black++;
    }
    if (i<13) {
      this.seenFire=orange;
      log.fire=Math.max(log.fire,orange);
      if (sim && log.shot) log.shot.fire=orange;
    } else {
      this.seenAsh=black;
      log.ash=Math.max(log.ash,black);
      if (sim && log.shot) log.shot.ash=black;
    }
  };
  const film = StickPerformer.prototype.paintShot;
  StickPerformer.prototype.paintShot = function(strip,i,flame) {
    film.call(this,strip,i,flame);
    if(i===[44,43,54][strip.k]) {
      const ctx=this.shot.getContext("2d"), a=ctx.getImageData(0,0,1484,1080).data;
      for(let j=0;j<a.length;j+=4) if(a[j+3]>200 && a[j]<35 && a[j+1]<35 && a[j+2]<35) log.fragments++;
    }
  };
  const pose=StickRig.prototype.draw;
  StickRig.prototype.draw = function() {
    pose.call(this);
    globalThis.lastPlayer=this.player;
    if (this.track==="enter") log.lastDrop=performance.now();
    if(this.track==="fall") log.poses.push(this.pose);
    if(this.player.shot && !this.player.shot.tested && this.player.shot.isConnected) {
      this.player.shot.tested = true;
      log.popups++;
      log.entranceOver = !this.player.landing && this.track!=="enter";
      log.seatedMs = performance.now()-log.lastDrop;
    }
  };
  }
}

async function check(ctx) {
  const sw=ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker",{timeout:13000});
  const page=await ctx.newPage();
  const failed=[], errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("requestfailed",r=>{
    if (r.failure().errorText.includes("ERR_BLOCKED_BY_CLIENT")) failed.push(r.url());
  });
  const port=server.address().port;
  const base=`http://fixture.test:${port}`;
  const tab=await sw.evaluate(async()=>(await chrome.tabs.query({active:true,currentWindow:true}))[0].id);
  const status=()=>sw.evaluate(tabId=>chrome.tabs.sendMessage(tabId,{type:"status"},{frameId:0}),tab);
  const inspect=()=>sw.evaluate(async tabId=>(await chrome.scripting.executeScript({
    target:{tabId},func:()=>{
      const p=globalThis.lastPlayer;
      return {...globalThis.samples, track:p?.rig.track, pose:p?.rig.pose, busy:p?.busy,
        popupWidth:p?.shot?.width, idle:p?.idling, drag:p?.dragging, done:p && !p.fx && !p.shot && !p.busy};
    }
  }))[0].result,tab);
  const waitFor=async(predicate,timeout=5500)=>{
    const end=Date.now()+timeout;
    let result;
    do {
      result=await inspect();
      if(predicate(result)) return result;
      await page.waitForTimeout(45);
    } while(Date.now()<end);
    throw Error("Timed out: "+predicate+" "+JSON.stringify(result));
  };
  const watch=async(url)=>{
    await page.goto(url);
    await page.waitForSelector("html>div");
    await sw.evaluate(setObserver,tab);
  };
  assert.deepEqual(await sw.evaluate(()=>chrome.declarativeNetRequest.getEnabledRulesets().then(l=>l.sort())),["ads","easylist"]);
  const outcomes=await sw.evaluate(async()=>{
    const check=(url,type)=>chrome.declarativeNetRequest.testMatchOutcome({url,type,initiator:"https://fixture.test/"})
      .then(r=>r.matchedRules.map(x=>x.ruleId));
    return Promise.all([check("https://atm.youku.com/banner","script"),
      check("https://atm.youku.com/banner","main_frame"),
      check("https://fixture.test/ads/banners/test.gif","image"),
      check("https://fixture.test/ads/banners/test.gif","script"),
      check("https://amazon-adsystem.com/widgets/q?test","image")]);
  });
  assert(outcomes[0][0]<1000000 && !outcomes[1].length && outcomes[2][0]<1000000 &&
    !outcomes[3].length && outcomes[4][0]>1000000,JSON.stringify(outcomes));
  console.log("PASS: host, resource type, top-level navigation and allow priorities");

  await watch(base+"/");
  await page.evaluate(()=>{const img=new Image();img.src="http://amazon-adsystem.com/widgets/q?test"});
  await waitFor(s=>s.track==="fall" && s.pose>=15 && s.idle,9000);
  assert(reached.includes("/widgets/q?test"),"allowlisted image should reach server");
  assert.deepEqual(await status(),{slots:0,requests:0});
  assert.equal((await inspect()).popups,0);
  assert.equal(await page.locator("body > :visible").count(),9);
  await page.locator("#item").evaluate(n=>n.classList.add("ad-container-300x250"));
  await page.locator("#item").waitFor({state:"hidden",timeout:1500});
  const first=await waitFor(s=>s.ash>0 && s.done);
  assert(first.fire>250 && first.ash>250 && first.poses.includes(7) && !first.idle, JSON.stringify(first));
  assert.equal(first.effects,1);
  assert.equal(first.hits,1);
  assert.equal(first.hitFrame,13);
  assert.deepEqual(first.box,{x:382,y:70,w:470,h:210});
  assert.deepEqual(await status(),{slots:1,requests:0});
  console.log("PASS: no false shots; visible ad interrupts idle; rendered fire + debris",first.fire,first.ash);
  await page.locator("#item").evaluate(n=>n.className="slot");
  await page.locator("#item").waitFor({state:"visible",timeout:1000});
  await page.evaluate(()=>{
    document.getElementById("item").setAttribute("aria-label","广告");
    const el=document.createElement("div");
    el.style.cssText="position:absolute;left:20px;top:20px;width:80px;height:40px";
    el.setAttribute("data-ad-unit-id","slot");
    el.innerHTML="<ins class='adsbygoogle'>Local offer</ins>";
    document.body.append(el);
  });
  const second=await waitFor(s=>s.effects===3 && s.done);
  assert.equal(second.hits,3);
  assert.deepEqual(await status(),{slots:3,requests:0});
  assert.equal(await page.locator("#item:visible,[data-ad-unit-id]:visible").count(),0);
  console.log("PASS: dynamic labels, nested slot deduplication and reused node restoration");

  await watch(base+"/early");
  await waitFor(s=>s.track==="poses" && s.done);
  await page.waitForTimeout(2700);
  const early=await inspect();
  assert.equal(early.popups,0);
  assert.equal(early.effects,0);
  assert.deepEqual(await status(),{slots:0,requests:1});
  assert(failed.some(r=>r.endsWith("early.gif")) && !reached.includes("/ads/banners/early.gif"));
  console.log("PASS: network-only block remains silent; no replacement artwork");

  await watch(base+"/drag");
  await waitFor(s=>s.track==="poses");
  await page.mouse.move(449,1041);
  await page.mouse.down();
  await page.mouse.move(700,210,{steps:8});
  await page.evaluate(port=>{
    const el=document.createElement("script");
    el.src=`http://atm.youku.com:${port}/promo.js`;
    document.body.append(el);
    document.getElementById("item").classList.add("ad-unit");
  },port);
  await waitFor(s=>s.shot);
  assert((await inspect()).drag);
  assert.equal((await inspect()).popups,0);
  assert.deepEqual(await status(),{slots:1,requests:1});
  assert(await page.locator("#item").isVisible());
  assert(failed.some(r=>r.endsWith("/promo.js")) && !reached.includes("/promo.js"));
  // Queue a second element while the first projectile is in flight.
  await page.evaluate(()=>{
    const el=document.createElement("div");
    el.id="drag-two";
    el.className="ad-unit";
    el.textContent="Second ad while still dragging";
    el.style.cssText="position:fixed;right:30px;top:250px;width:220px;height:120px";
    document.body.append(el);
  });
  await page.mouse.move(1100,440,{steps:12});
  const moved=await waitFor(s=>s.hits===1);
  assert(moved.heldOnImpact && moved.drag && moved.hitFrame===13);
  assert(await page.locator("#drag-two").isVisible());
  await waitFor(s=>s.launches.length===2);
  await page.mouse.move(600,185,{steps:12});
  const secondDrag=await waitFor(s=>s.done && s.hits===2);
  assert(secondDrag.drag && secondDrag.heldOnImpact && secondDrag.hitFrame===13);
  assert.equal(secondDrag.launches.length,2);
  for(const shot of secondDrag.launches) {
    assert(shot.held && shot.alignment>.9999 && shot.gap<.002 && shot.drift<.001 && shot.swing>10,JSON.stringify(shot));
    assert(shot.fire>0 && shot.ash>0);
  }
  assert(!await page.locator("#drag-two").isVisible());
  await page.mouse.up();
  assert(!secondDrag.popups);
  assert.deepEqual(moved.box,{x:382,y:70,w:470,h:210});
  assert(!await page.locator("#item").isVisible());
  console.log("PASS: two queued shots during one drag, both leave the drawn wrist and stay on course",secondDrag.launches);

  await watch(base+"/frames");
  await page.evaluate(()=>{
    const f=document.createElement("iframe");
    f.style.cssText="position:absolute;top:250px;left:550px;border:2px solid";
    f.srcdoc="<div data-ad-unit='frame' style='height:100px;width:140px'>Frame offer</div>";
    document.body.append(f);
  });
  const frame=await waitFor(s=>s.hits===1 && s.done);
  assert.deepEqual(frame.box,{x:560,y:260,w:140,h:100});
  assert.equal(frame.popups,0);
  assert.deepEqual(await status(),{slots:1,requests:0});
  assert.equal(await page.frames()[1].locator("[data-ad-unit]").isVisible(),false);
  console.log("PASS: original child-frame element burned at its projected screen coordinates");

  for (const host of ["127.0.0.1","embed.wcostream.com"]) {
    await watch(`http://${host}:${port}/except`);
    await page.waitForTimeout(400);
    assert(await page.locator("#exception").isVisible());
    assert.deepEqual(await status(),{slots:0,requests:0});
  }
  await sw.evaluate(()=>setProtection(false));
  await page.waitForFunction(()=>!document.querySelector("html>div"));
  await page.evaluate(port=>{
    const el=document.createElement("script");
    el.src=`http://atm.youku.com:${port}/promo.js`;
    document.body.append(el);
  },port);
  await page.waitForFunction(()=>window.promoted);
  assert(reached.includes("/promo.js"));
  assert.deepEqual(errors,[]);
  console.log("PASS: cosmetic exception, disabling both rule sets, no runtime errors");
}

(async()=>{
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const port=server.address().port;
  const ctx=await chromium.launchPersistentContext("",{
    channel:"msedge",headless:true,viewport:{width:1484,height:1080},
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--headless=new","--disable-extensions-except="+ext,"--load-extension="+ext,
      "--no-first-run","--disable-background-networking",
      `--host-resolver-rules=MAP fixture.test 127.0.0.1,MAP amazon-adsystem.com 127.0.0.1:${port},MAP atm.youku.com 127.0.0.1,MAP embed.wcostream.com 127.0.0.1`]
  });
  try {await check(ctx)} finally {await ctx.close()}
})().finally(()=>{
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
});
