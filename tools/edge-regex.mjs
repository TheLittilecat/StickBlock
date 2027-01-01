// Use the real Chromium validator for the converter's browser-only API.
import {chromium} from "playwright-core";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export async function withRegexCompiler(convert) {
  const dir = await mkdtemp(path.join(os.tmpdir(),"stick-regex-"));
  let ctx;
  try {
    await writeFile(path.join(dir,"manifest.json"), JSON.stringify({
      name:"StickBlock build", version:"1", manifest_version:3,
      permissions:["declarativeNetRequest"], background:{service_worker:"rules.js"}
    }));
    await writeFile(path.join(dir,"rules.js"), "chrome.runtime.onInstalled.addListener(()=>{});");
    ctx = await chromium.launchPersistentContext("", {
      channel:"msedge", headless:true, ignoreDefaultArgs:["--disable-extensions"],
      args:["--headless=new","--disable-background-networking","--disable-extensions-except="+dir,
        "--load-extension="+dir]
    });
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
    const check = options => sw.evaluate(opts=>chrome.declarativeNetRequest.isRegexSupported(opts),options);
    if (!(await check({regex:"^test$"})).isSupported) throw Error("DNR validator unavailable");
    let failure;
    globalThis.chrome = {runtime:{}, declarativeNetRequest:{
      isRegexSupported(opts, callback) {
        check(opts).then(callback, error=>{
          failure = error;
          callback({isSupported:false, reason:error.message});
        });
      }
    }};
    const result = await convert();
    if (failure) throw failure;
    return result;
  } finally {
    delete globalThis.chrome;
    await ctx?.close();
    await rm(dir,{recursive:true,force:true});
  }
}
