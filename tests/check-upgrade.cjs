// Verify an unpacked in-place upgrade without touching any daily Edge tabs.
const {chromium} = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const release = process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock");
const old = process.env.TEST_PREVIOUS || release;
const previous = process.env.TEST_PREVIOUS ? require(path.resolve(old,"manifest.json")).version : "0.0.1";
const version = require(path.join(release,"manifest.json")).version;
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"stick-update-"));
const ext = path.join(temp,"StickBlock");
const install = from => fs.cpSync(from,ext,{recursive:true,filter:f=>path.basename(f)!=="_metadata"});

async function check(ctx) {
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  assert.equal(await sw.evaluate(()=>chrome.runtime.getManifest().version),previous);
  const page = await ctx.newPage();
  await page.route("http://fixture.test/**",route=>route.fulfill({
    contentType:"text/html",body:`<!doctype html><input id="typed"><button>test</button>
      <div id="ad-banner" style="width:200px;height:80px">banner</div>`
  }));
  await page.goto("http://fixture.test/");
  await page.fill("#typed","unsaved");
  await page.locator("#ad-banner").waitFor({state:"hidden"});
  const id = await sw.evaluate(async()=>(await chrome.tabs.query({active:true,currentWindow:true}))[0].id);
  const msg = type=>sw.evaluate(({type,id})=>chrome.tabs.sendMessage(id,{type},{frameId:0}),{type,id});
  async function reload() {
    const next = ctx.waitForEvent("serviceworker",{timeout:12000});
    await sw.evaluate(()=>chrome.runtime.reload()).catch(()=>{});
    sw = await next;
    assert.equal(await sw.evaluate(()=>chrome.runtime.getManifest().version),version);
    await page.waitForFunction(()=>performance.getEntriesByType("navigation").length===1);
    // Wait for the newly installed worker's initialization and reinjection.
    const report = await sw.evaluate(async tabId=>{
      const end=Date.now()+5000;
      while (Date.now()<end) {
        const rules=await chrome.declarativeNetRequest.getEnabledRulesets();
        const stats=await chrome.tabs.sendMessage(tabId,{type:"status"},{frameId:0}).catch(()=>null);
        if (stats?.slots && rules.includes("easylist")) {
          const state=await chrome.scripting.executeScript({
            target:{tabId},func:()=>[typeof StickPerformer,typeof StickEffects,typeof StickMotion]
          });
          return {rules:rules.sort(),classes:state[0].result};
        }
        await new Promise(done=>setTimeout(done,50));
      }
    },id);
    assert.deepEqual(report,{rules:["ads","easylist"],classes:["function","function","function"]});
    assert.equal(await page.inputValue("#typed"),"unsaved");
    assert.equal(await page.locator("html > div").count(),1);
    assert.deepEqual(await msg("pickerState"),{active:false,count:0});
  }
  install(release);
  await reload();
  await msg("togglePicker");
  await page.click("button");
  await page.locator("button").waitFor({state:"hidden",timeout:2000});
  await reload();
  await page.locator("button").waitFor({state:"visible",timeout:2000});
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).cursor),"auto");
  console.log(`PASS: ${previous} → ${version}, two enabled rulesets, one actor, draft preserved, picker cleanup`);
}

(async()=>{
  install(old);
  // A clean checkout has no earlier releases. Exercise the version change
  // on a private clone, or pass TEST_PREVIOUS for a real upgrade.
  if (!process.env.TEST_PREVIOUS) {
    const file=path.join(ext,"manifest.json");
    fs.writeFileSync(file,JSON.stringify({...require(file),version:previous}));
  }
  const ctx=await chromium.launchPersistentContext("",{
    channel:"msedge",headless:true,ignoreDefaultArgs:["--disable-extensions"],
    args:["--headless=new","--disable-extensions-except="+ext,"--load-extension="+ext,
      "--no-first-run","--disable-background-networking"]
  });
  try { await check(ctx); } finally { await ctx.close(); }
})().finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
