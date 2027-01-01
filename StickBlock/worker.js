importScripts("filters/ghostery.js");
const dnr = chrome.declarativeNetRequest;
const rulesets = chrome.runtime.getManifest().declarative_net_request.rule_resources.map(r => r.id);

async function setProtection(enabled) {
  await dnr.updateEnabledRulesets(enabled
    ? { enableRulesetIds: rulesets }
    : { disableRulesetIds: rulesets });
  await chrome.storage.local.set({ enabled });
}

async function restoreProtection() {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await setProtection(enabled);
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  // Static content scripts only run on new navigations. Do not reload tabs
  // (which could discard a form or interrupt a video) when the extension updates.
  const tabs = await chrome.tabs.query({url: scripts.matches, discarded: false});
  await Promise.allSettled(tabs.map(tab => inject(tab.id)));
}

const scripts = chrome.runtime.getManifest().content_scripts[0];
function inject(tabId) {
  return chrome.scripting.executeScript({
    target: {tabId, allFrames: true}, files: scripts.js, injectImmediately: true
  });
}

async function toPage(tabId, type) {
  const send = () => chrome.tabs.sendMessage(tabId, {type}, {frameId: 0});
  try { return await send(); }
  catch {
    await inject(tabId);
    return send();
  }
}

chrome.commands?.onCommand?.addListener((command, tab) => {
  if (command === "toggle-picker" && tab?.id != null) {
    toPage(tab.id, "togglePicker").catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(restoreProtection);
chrome.runtime.onStartup.addListener(restoreProtection);

// Keep the large hostname index in the worker. Nothing from the lists is
// injected as JS or CSS: matching returns candidates for the burn queue.
let cosmetic;
async function loadFilters() {
  const read = async (file, format) => {
    const response = await fetch(chrome.runtime.getURL(`filters/${file}`));
    if (!response.ok) throw Error(`${file}: ${response.status}`);
    return response[format]();
  };
  const [bytes, {special, generic, css}] = await Promise.all([
    read("sites.bin","arrayBuffer"),read("cosmetic.json","json")
  ]);
  const engine = StickFilterEngine.FiltersEngine.deserialize(new Uint8Array(bytes));
  const exceptions = special.map(line=>StickFilterEngine.CosmeticFilter.parse(line)).filter(Boolean);
  return {engine, exceptions, generic, css};
}

async function frameFilters(url) {
  cosmetic ??= loadFilters().catch(error=>{ cosmetic = null; throw error; });
  const {engine, exceptions, generic, css} = await cosmetic;
  const {hostname,domain} = StickFilterEngine.Request.fromRawDetails({url,type:"main_frame"});
  const {matches,allowGenericHides} = engine.matchCosmeticFilters({
    url, hostname, domain, getRulesFromDOM:false, getInjectionRules:false, getExtendedRules:true
  });
  const hide = [], extended = [], except = [];
  for (const {filter,exception} of matches) {
    if (!filter || exception) continue;
    (filter.isExtended() ? extended : hide).push(filter.selector);
  }
  // The local generic class/id index must obey site exceptions too.
  for (const rule of exceptions) {
    if (!rule.match(hostname, domain)) continue;
    if (rule.isUnhide()) except.push(rule.selector);
    else if (allowGenericHides) (rule.isExtended() ? extended : hide).push(rule.selector);
  }
  return {generic:allowGenericHides ? generic : "", css:allowGenericHides ? css : [],
    hide, extended, except, skipGeneric:!allowGenericHides};
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  let result;
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (msg.type === "ensure" && Number.isInteger(msg.tabId)) {
      result = toPage(msg.tabId, "pickerState");
    }
  } else if (sender.tab) {
    // Keep element references in their own documents. Route a completed
    // burn back to the exact document which submitted the slot.
    const send = (message, route) => chrome.tabs.sendMessage(sender.tab.id, message, route);
    if (msg.type === "filters") {
      // Edge can still report the document's initial URL after pushState.
      // Accept an updated path only within the verified frame origin.
      let url = sender.url || sender.origin || "about:blank";
      if (msg.url && msg.url !== url && /^https?:/.test(url)) {
        const next = new URL(msg.url, url);
        if (next.origin === new URL(url).origin && /^https?:$/.test(next.protocol)) url = next.href;
      }
      result = frameFilters(url);
    } else if (sender.frameId === 0) {
      if (msg.type === "syncPicker") {
        result = send({type:"setPicker", active:msg.active});
      } else if (msg.type === "frameHit") {
        result = send({type:"frameHit",token:msg.token}, {documentId:msg.documentId});
      } else if (msg.type === "restoreFrame") {
        result = send({type:"restorePick", token:msg.token}, {documentId:msg.documentId});
      }
    } else if (["pickerState", "exitPicker", "undoPick", "picked", "frameSlots", "frameTarget"].includes(msg.type)) {
      result = send({...msg, documentId:sender.documentId}, {frameId:0});
    }
  }
  if (!result) return;
  result.then(reply, () => reply(false));
  return true;
});

// In unpacked extensions Chromium reports actual matches, including blocked
// scripts that never made a DOM ad. Only send the count to the affected tab.
const batches = new Map();
dnr.onRuleMatchedDebug?.addListener(({ rule, request }) => {
  const { tabId, frameId, documentId } = request;
  // rules.mjs numbers all allow/allowAllRequests exceptions above one million.
  if (!rulesets.includes(rule.rulesetId) || rule.ruleId >= 1000000 || tabId < 0) return;
  const doc = frameId === 0 && documentId ? documentId : "";
  const key = `${tabId}:${doc}`;
  const pending = batches.get(key);
  if (pending) {
    pending.count++;
    return;
  }
  const batch = { type: "blocked", count: 1 };
  batches.set(key, batch);
  setTimeout(() => {
    batches.delete(key);
    const route = doc ? { documentId: doc } : { frameId: 0 };
    chrome.tabs.sendMessage(tabId, batch, route).catch(() => {});
  }, 120);
});
