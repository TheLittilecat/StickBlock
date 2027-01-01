// Local fixtures only. Host names select the real site rules; all navigation
// is fulfilled from memory. testMatchOutcome never makes a network request.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {chromium} = require("playwright-core");

const fixture = "https://fixture.test/";
const requests = [
  ["ad host","https://atm.youku.com/banner","script"],
  ["image","https://fixture.test/ads/banners/test.gif","image"],
  ["third party","https://shilian168.cn/widget.js","script"],
  ["scoped frame","https://kunpeng-sc.csdnimg.cn/?timestamp=123","sub_frame","https://blog.csdn.net/"],
  ["regex","https://kikar.co.il/a/987/123","sub_frame","https://kikar.co.il/"]
];
const allowed = [
  ["navigation","https://atm.youku.com/banner","main_frame"],
  ["other type","https://fixture.test/ads/banners/test.gif","script"],
  ["same site","https://shilian168.cn/widget.js","script","https://www.shilian168.cn/"],
  ["other site","https://kunpeng-sc.csdnimg.cn/?timestamp=123","sub_frame"],
  ["other path","https://kikar.co.il/a/abc/123","sub_frame","https://kikar.co.il/"],
  ["exception","https://amazon-adsystem.com/widgets/q?test","image"]
];
const cases = [
  ["fixture.test",`
    <div class="ad-banner" data-hit="banner">Offer</div>
    <div class="ad-container-300x250" data-hit="slot">Product</div>
    <div class="gg-box" data-hit="class">Offer</div>
    <a href="https://adm.beimg.com/link" data-hit="link">Discount</a>
    <a href="https://example.org/" data-keep>Read</a>
    <div class="ad-banner" data-keep><input></div>
    <div class="index-list-item" data-keep><span class="tip-time">广告</span></div>`],
  ["news.baidu.com",`
    <div class="index-list-item" data-hit="badge">Offer<span class="tip-time">广告</span></div>
    <div class="index-list-item" data-keep>广告行业动态<span class="tip-time">昨天</span></div>`],
  ["www.bilibili.com",`<div class="container">
    <div class="bili-feed-card" data-hit="external"><div class="bili-video-card">
      <div class="bili-video-card__info--no-interest"></div><h3><a target="_blank" href="https://shop.test/">Offer</a></h3>
    </div></div>
    <div class="bili-feed-card" data-keep><div class="bili-video-card">
      <div class="bili-video-card__info--no-interest"></div><h3><a target="_blank" href="https://www.bilibili.com/video/BV1">Video</a></h3>
    </div></div></div>`],
  ["www.zhihu.com",`
    <section class="TopstoryItem" data-hit="child">Offer<div class="Popover"><button class="TopstoryItem-advertButton">More</button></div></section>
    <section class="TopstoryItem" data-keep>Answer<div class="Popover"><button>More</button></div></section>`],
  ["weibo.com",`
    <div class="vue-recycle-scroller__item-view" data-hit="feed">Product<span class="wbpro-ad-tag">广告</span></div>
    <div class="vue-recycle-scroller__item-view" data-keep>News<span class="wbpro-ad-tag">置顶</span></div>`],
  ["filecr.com",`<div class="ad-unit" data-keep>Exception</div>`],
  ["127.0.0.1",`<div class="ad-banner" data-keep>Developer fixture</div>`]
];

async function test(from, baseline) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),"stick-engine-"));
  const ext = path.join(temp,"StickBlock");
  let ctx;
  try {
    fs.cpSync(from,ext,{recursive:true,filter:f=>path.basename(f)!=="_metadata"});
    ctx = await chromium.launchPersistentContext("",{
      channel:"msedge",headless:true,ignoreDefaultArgs:["--disable-extensions"],
      args:["--headless=new","--disable-extensions-except="+ext,"--load-extension="+ext,
        "--no-first-run","--disable-background-networking"]
    });
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
    const version = await sw.evaluate(async()=>{
      await chrome.storage.local.set({mode:"off"});
      return chrome.runtime.getManifest().version;
    });
    const network = await sw.evaluate(async ({tests,fixture})=>{
      const blocked = [];
      for(const [name,url,type,initiator=fixture] of tests) {
        const {matchedRules} = await chrome.declarativeNetRequest.testMatchOutcome({url,type,initiator});
        if(matchedRules.some(rule=>rule.ruleId<1000000)) blocked.push(name);
      }
      return blocked;
    },{tests:[...requests,...allowed],fixture});
    const page = await ctx.newPage();
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    let body;
    await page.route("**/*",r=>r.request().isNavigationRequest() ?
      r.fulfill({contentType:"text/html; charset=utf-8",body:`<!doctype html><body>${body}`}) : r.abort());
    const hits=[],lost=[],missed=[];
    for(const [host,markup] of cases) {
      body = markup;
      await page.goto(`https://${host}/`);
      await page.waitForTimeout(400);
      const result=await page.evaluate(()=>{
        const hidden = node=>!node.getClientRects().length;
        const ads=[...document.querySelectorAll("[data-hit]")];
        return {matched:ads.filter(hidden).map(n=>n.dataset.hit),missed:ads.filter(n=>!hidden(n)).map(n=>n.dataset.hit),
          lost:[...document.querySelectorAll("[data-keep]")].filter(hidden).length};
      });
      hits.push(...result.matched);
      missed.push(...result.missed);
      if(result.lost) lost.push([host,result.lost]);
    }
    console.log(version,JSON.stringify({network,hits,missed,lost,errors}));
    if (baseline) return;
    assert.deepEqual(errors,[]);
    assert.deepEqual(network,requests.map(([name])=>name));
    assert.deepEqual(missed,[]);
    assert.deepEqual(lost,[]);

    // Observe mutations of existing nodes (no inserted element for a new scan).
    body=`<div class="index-list-item">Story<span class="tip-time">昨天</span></div>`;
    await page.goto("https://news.baidu.com/");
    await page.waitForTimeout(300);
    const badge=page.locator(".tip-time"),card=page.locator(".index-list-item");
    await badge.evaluate(n=>n.firstChild.data="广告");
    await card.waitFor({state:"hidden",timeout:2000});
    await badge.evaluate(n=>n.firstChild.data="今天");
    await card.waitFor({state:"visible",timeout:2000});
    body=cases[2][1];
    await page.goto("https://www.bilibili.com/");
    const item=page.locator("[data-keep]");
    await page.locator("[data-hit]").waitFor({state:"hidden",timeout:2000});
    await item.locator("a").evaluate(n=>n.href="https://shop.test/other");
    await item.waitFor({state:"hidden",timeout:2000});
    await item.locator("a").evaluate(n=>n.href="https://www.bilibili.com/video/BV2");
    await item.waitFor({state:"visible",timeout:2000});
    console.log("PASS: live badge and link changes hide and restore the containing cards");
    body=`<div class="activity-slider" style="width: 1220px;">Offer</div><div id="other">Other</div>`;
    await page.goto("https://www.bilibili.com/");
    const slider=page.locator(".activity-slider");
    await slider.waitFor({state:"hidden",timeout:2000});
    await page.locator("#other").evaluate(n=>n.className="changed");
    await page.waitForTimeout(250);
    assert.equal(await slider.getAttribute("style"),"width: 1220px;");
    assert.equal(await slider.isVisible(),false);
    await slider.evaluate(n=>n.style.width="600px");
    await slider.waitFor({state:"visible",timeout:2000});
    console.log("PASS: exact style selector survives hiding, normal layout restored after resizing");
    body=`<div class="ad-banner">First</div>`;
    await page.goto("https://weibo.com/home");
    const slot=page.locator(".ad-banner");
    await slot.waitFor({state:"hidden",timeout:2000});
    await slot.evaluate(n=>{n.textContent="Second";n.style.display="block"});
    await slot.waitFor({state:"hidden",timeout:2000});
    await page.evaluate(()=>history.pushState({},"","/share/share.php"));
    await slot.waitFor({state:"visible",timeout:2000});
    await page.evaluate(()=>history.back());
    await slot.waitFor({state:"hidden",timeout:2000});
    assert.deepEqual(errors,[]);
    console.log("PASS: repainted ad, route-specific generic exception and back navigation");
  } finally {
    await ctx?.close();
    fs.rmSync(temp,{recursive:true,force:true});
  }
}

(async()=>{
  if(process.env.TEST_PREVIOUS) await test(process.env.TEST_PREVIOUS,true);
  await test(process.env.TEST_EXTENSION || path.resolve(__dirname,"../StickBlock"),false);
})();
