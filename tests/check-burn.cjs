// Real Edge compositing and an independent DOM observer. No page screenshots,
// synthetic ad assets or test hooks are included in the extension package.
const {chromium} = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const http = require("node:http");
const {once} = require("node:events");
const {PNG} = require(path.resolve(require.resolve("playwright-core"),"../lib/utilsBundle.js"));
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"stick-burn-"));
const ext = path.join(temp,"StickBlock");
fs.cpSync(process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock"),ext,
  {recursive:true,filter:p=>path.basename(p)!=="_metadata"});
const requests = [];
let finishImage;
const server = http.createServer((req,res)=>{
  requests.push(req.url);
  if (req.url.startsWith("/photo")) {
    res.setHeader("Content-type","image/svg+xml");
    const send = ()=>res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200">
      <path fill="#009cb9" d="M0 0h360v200H0z"/><circle fill="#593fbe" cx="90" cy="100" r="74"/>
      <path fill="#fff" d="M34 134l55-77 18 42 23-24 18 59z"/>
      <text fill="white" x="181" y="111" font-family="Arial" font-size="29">SKY TOURS</text></svg>`);
    if (req.url==="/photo-late.svg") finishImage=send;
    else send();
    return;
  }
  res.setHeader("Content-type","text/html;charset=utf-8");
  if (req.url==="/frame") return res.end(`<body style="margin:0"><div class="ad-banner"
    style="position:absolute;left:20px;top:18px;width:170px;height:80px;background:#009cb9">In-frame sale</div></body>`);
  res.end(`<!doctype html><style>
    body{margin:0;background:#fff;height:2100px}
    #original{position:absolute;left:465px;top:102px;width:360px;height:200px}
    .tile{position:absolute;left:780px;top:360px;background:#234579;color:white;width:210px;height:100px}
    </style><body><img id="original" class="ad-banner" src="/photo.svg">
    <div class="ad-slot tile">Second offer <strong>save 30%</strong></div>
    <div data-ad-slot="never-filled" style="width:240px;height:46px;background:#acf">广告</div>
    <div class="ad-unit tile" id="later" style="top:682px">At the bottom</div>
    <script>
    window.originalImage = document.querySelector("#original");
    window.hideTimes = [];
    new MutationObserver(changes=>{
      for(const c of changes) if (c.target.style.display==="none")
        hideTimes.push({time:performance.now(),id:c.target.id||c.target.className});
    }).observe(document.body,{subtree:true,attributes:true,attributeFilter:["style"]});
    </script>`);
});

async function observe(tabId) {
  await chrome.scripting.executeScript({target:{tabId},func:()=>{
    const log=globalThis.liveShots=[];
    const draw=StickEffects.prototype.draw;
    StickEffects.prototype.draw=function(i,...args) {
      draw.call(this,i,...args);
      const {x,y,w,h}=this.box;
      if(!this.testShot) {
        this.testShot={box:this.box,frames:[]};
        log.push(this.testShot);
      }
      const frame={i,time:performance.now()};
      this.testShot.frames.push(frame);
      const original=document.querySelector("#original");
      if (original) {
        frame.underlying=original.getBoundingClientRect().width;
        frame.loaded=original.complete && original.naturalWidth===360;
      }
      if(i!==8 && i!==11 && i!==13 && i!==17) return;
      const data=this.layer.getContext("2d").getImageData(x,y,w,h).data;
      let black=0,fire=0,alpha=0;
      for(let j=0;j<data.length;j+=4) {
        if (data[j+3]===255 && data[j]<15 && data[j+1]<15 && data[j+2]<15) black++;
        if (data[j+3]>180 && data[j]>180 && data[j]-data[j+2]>80) fire++;
        if (data[j+3]===255) alpha++;
      }
      Object.assign(frame,{black,fire,alpha});
    };
    const paintShot=StickPerformer.prototype.paintShot;
    globalThis.popups=0;
    StickPerformer.prototype.paintShot=function(...args) {
      globalThis.popups++;
      return paintShot.apply(this,args);
    };
  }});
}

function counts(raw) {
  const a=PNG.sync.read(raw).data;
  const out={source:0,fire:0,black:0};
  for (let j=0;j<a.length;j+=4) {
    if ((a[j]===0 && a[j+1]===156 && a[j+2]===185) ||
        (a[j]===89 && a[j+1]===63 && a[j+2]===190)) out.source++;
    if (a[j]>175 && a[j]-a[j+2]>80 && a[j+1]>45) out.fire++;
    if (a[j]<15 && a[j+1]<15 && a[j+2]<15) out.black++;
  }
  return out;
}

async function check(ctx) {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  const page = await ctx.newPage();
  const tab = await sw.evaluate(async()=>(await chrome.tabs.query({active:true,currentWindow:true}))[0].id);
  const inspect = ()=>sw.evaluate(async tabId=>(await chrome.scripting.executeScript({
    target:{tabId},func:()=>({shots:globalThis.liveShots,popups:globalThis.popups})
  }))[0].result,tab);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(`http://fixture.test:${server.address().port}/`);
  await page.waitForSelector("html>div");
  await sw.evaluate(observe,tab);
  const clip={x:465,y:102,width:360,height:200};
  const samples=[];
  const capture=async()=>{
    const png=await page.screenshot({clip});
    samples.push({...counts(png),png});
  };
  await capture();
  assert(samples[0].source>61000);
  assert(await page.evaluate(()=>originalImage===document.querySelector("#original") && originalImage.naturalWidth===360));
  const started=Date.now();
  do {
    await capture();
  } while(Date.now()-started<7000 && await page.locator("#original").isVisible());
  await page.locator("body>.ad-slot").waitFor({state:"hidden",timeout:6000});
  await capture();
  const {shots,popups}=await inspect();
  assert.equal(popups,0);
  assert.equal(shots.length,2,JSON.stringify(shots.map(s=>s.box)));
  assert.deepEqual(shots[0].box,{x:465,y:102,w:360,h:200});
  assert.deepEqual(shots[1].box,{x:780,y:360,w:210,h:100});
  const frames=shots[0].frames;
  const f=i=>frames.find(frame=>frame.i===i);
  const times=await page.evaluate(()=>hideTimes);
  const hidden=times.find(t=>t.id==="original").time;
  assert(frames.filter(s=>s.i<=13).every(s=>s.loaded && s.underlying===360));
  assert(f(8).fire>500 && f(13).alpha===72000 && f(13).black>69000);
  assert(f(13).time<hidden && hidden<=f(15).time,JSON.stringify({black:f(13),hidden,break:f(15)}));
  assert(f(17).underlying===0 && f(17).black>500 && f(17).black<69000);
  assert(samples.some(s=>s.fire>500 && s.source>1000),"no screenshot of original pixels and fire together");
  assert.equal(samples.at(-1).source,0);
  assert.equal(requests.filter(p=>p==="/photo.svg").length,1);
  assert.equal(await page.locator("#later").isVisible(),true);
  console.log("PASS: same live image and flames in a composited Edge screenshot; two original elements hit, no film popup");
  console.log("Source retained through frame 13, fully opaque:",f(13).alpha,"pixels. Hidden after black (ms):",
    Math.round(hidden-f(13).time),"shards in original bounds:",f(17).black);
  if(process.env.STICK_PROOF) {
    const proof=path.resolve(process.env.STICK_PROOF);
    fs.mkdirSync(proof,{recursive:true});
    const flame=samples.filter(s=>s.source>1000).sort((a,b)=>b.fire-a.fire)[0];
    fs.writeFileSync(path.join(proof,"before.png"),samples[0].png);
    fs.writeFileSync(path.join(proof,"impact.png"),flame.png);
    fs.writeFileSync(path.join(proof,"after.png"),samples.at(-1).png);
  }
  await page.evaluate(()=>scrollTo(0,450));
  await page.locator("#later").waitFor({state:"hidden",timeout:6000});
  assert.equal((await inspect()).shots.length,3);
  console.log("PASS: 18-pixel sliver remains until scrolled into view and burned");
  await page.evaluate(()=>{
    scrollTo(0,0);
    const img=new Image(360,200);
    img.alt="广告";
    img.id="slow";
    img.style.cssText="position:absolute;left:420px;top:45px";
    img.src="/photo-late.svg";
    document.body.append(img);
  });
  await page.locator("#slow[inert]").waitFor();
  await page.waitForTimeout(2950);
  assert.equal((await inspect()).shots.length,3,"fired before image load");
  assert(await page.locator("#slow").isVisible());
  finishImage();
  await page.locator("#slow").waitFor({state:"hidden",timeout:4500});
  assert.deepEqual((await inspect()).shots[3].box,{x:420,y:45,w:360,h:200});
  console.log("PASS: slow independent <img> keeps its original src and waits for real image data");
  await page.evaluate(port=>{
    const frame=document.createElement("iframe");
    frame.style.cssText="position:absolute;top:140px;left:321px;border:3px solid";
    frame.src=`http://127.0.0.2:${port}/frame`;
    document.body.append(frame);
  },server.address().port);
  const child=page.frameLocator("iframe").locator(".ad-banner");
  await child.waitFor({state:"visible",timeout:4500});
  await child.waitFor({state:"hidden",timeout:6000});
  assert.deepEqual((await inspect()).shots[4].box,{x:344,y:161,w:170,h:80});
  console.log("PASS: cross-origin iframe ad burned at its position, with one actor");
  await page.evaluate(()=>{
    originalImage.src="/photo.svg?second";
    originalImage.style.display="block";
  });
  await page.locator("#original").waitFor({state:"hidden",timeout:6000});
  const repeat=(await inspect()).shots[5];
  assert.deepEqual(repeat.box,{x:465,y:102,w:360,h:200});
  assert(repeat.frames.some(f=>f.i===8 && f.loaded && f.underlying===360 && f.fire>500));
  assert(repeat.frames.some(f=>f.i===13 && f.underlying===360 && f.black>69000));
  assert.equal(requests.filter(p=>p==="/photo.svg?second").length,1);
  console.log("PASS: a page reusing the same image slot triggers another burn before hiding");
  assert.deepEqual(errors,[]);
}

(async()=>{
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const ctx=await chromium.launchPersistentContext("",{
    channel:"msedge",headless:true,viewport:{width:1120,height:700},
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--headless=new","--disable-extensions-except="+ext,"--load-extension="+ext,
      "--no-first-run","--disable-background-networking","--host-resolver-rules=MAP 127.0.0.2 127.0.0.1,MAP fixture.test 127.0.0.1"]
  });
  try {await check(ctx)} finally {await ctx.close()}
})().finally(()=>{server.close();fs.rmSync(temp,{recursive:true,force:true})});
