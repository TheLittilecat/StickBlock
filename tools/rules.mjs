// npm run rules uses checked snapshots. --update fetches the upstream lists.
// The converter uses an isolated Edge profile to validate regular expressions.
import assert from "node:assert/strict";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {Filter, FilterConverter} from "@adguard/dnr-converter";
import {compileCosmetics, bundle} from "./cosmetic.mjs";
import {withRegexCompiler} from "./edge-regex.mjs";

const lists = new URL("../lists/", import.meta.url);
const out = new URL("../StickBlock/filters/", import.meta.url);
const names = [["base",2,"Base"], ["chinese",224,"Chinese"]];
await Promise.all([mkdir(lists, {recursive:true}), mkdir(out, {recursive:true})]);
const sources = await Promise.all(names.map(async ([name,id,label]) => {
  const file = new URL(`adguard-${name}.txt`, lists);
  const url = `https://filters.adtidy.org/extension/chromium/filters/${id}.txt`;
  const update = process.argv.includes("--update");
  let text;
  if (update) {
    const response = await fetch(url, {signal:AbortSignal.timeout(60000)});
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    text = await response.text();
  } else text = await readFile(file, "utf8");
  const version = text.match(/^! Version: ([\d.]+)/m)?.[1];
  const title = text.match(/^! Title: (.+)/m)?.[1];
  const checksum = text.match(/^! Checksum: (\S+)/)?.[1];
  assert(text.length > 250000 && version && title === `AdGuard ${label} filter`);
  assert.equal(createHash("md5").update(text.replaceAll("\r","").split("\n").slice(1).join("\n"))
    .digest("base64").replace(/=+$/,""),checksum);
  return {title, version, url, text, checksum, file};
}));

const [{ruleset, errors, limitations}] = await withRegexCompiler(()=>new FilterConverter().convert(
  sources.map(({text}, i) => new Filter(i+1, text)),
  {combine:true, withSourceMap:true, excludeCspRules:true}
));
assert.equal(limitations.length, 0);
const converted = await ruleset.getDeclarativeRules();
const rules = [], groups = new Map();
let domains = 0, blocks = 0, allows = 0, regex = 0;
for (const {action, condition, priority} of converted) {
  if (!["allow", "allowAllRequests", "block"].includes(action.type)) continue;
  const c = {...condition};
  if (action.type === "block") {
    // Never prevent top-level navigation, including for lists using $document.
    if (c.resourceTypes) {
      c.resourceTypes = c.resourceTypes.filter(t => t !== "main_frame");
      if (!c.resourceTypes.length) continue;
    } else if (!c.excludedResourceTypes?.includes("main_frame")) {
      c.excludedResourceTypes = [...(c.excludedResourceTypes || []), "main_frame"];
    }
  }
  // Header conditions require Chromium 128. Do not broaden a rule by dropping one.
  if (c.responseHeaders || c.excludedResponseHeaders || /[^\x20-\x7e]/.test(c.urlFilter || c.regexFilter || "")) continue;
  if (c.regexFilter) regex++;
  // Only coalesce exact ||hostname^ filters with identical scope, types and priority.
  const host = c.urlFilter?.match(/^\|\|([a-z0-9-]+(?:\.[a-z0-9-]+)+)\^$/i)?.[1];
  if (host && !c.requestDomains && !c.isUrlFilterCaseSensitive && !/^\d+(\.\d+)+$/.test(host)) {
    delete c.urlFilter;
    const key = JSON.stringify([action, c, priority]);
    if (!groups.has(key)) groups.set(key, {action, condition:c, priority, hosts:new Set()});
    groups.get(key).hosts.add(host.toLowerCase());
  } else rules.push({action, condition:c, priority});
}
for (const {hosts, condition, action, priority} of groups.values()) {
  const sorted = [...hosts].sort();
  domains += sorted.length;
  for (let i=0; i<sorted.length; i+=500) {
    rules.push({action, priority, condition:{...condition, requestDomains:sorted.slice(i,i+500)}});
  }
}
// Keep exceptions out of animation and request counts.
for (const rule of rules) rule.id = rule.action.type === "block" ? ++blocks : 1000000 + ++allows;
assert(rules.length < 29990 && domains > 60000 && allows > 1000 && regex > 0 && regex <= 1000);
const cosmetic = await compileCosmetics(sources,out);
await bundle(out);
const report = {
  lists:sources.map(({title,version,url,checksum}) => ({title, version, url, checksum})),
  blocks, allows, domainEntries:domains, regex, ...cosmetic,
  skippedByConverter:errors.length
};
await Promise.all([
  ...sources.map(({file,text})=>process.argv.includes("--update") && writeFile(file,text)),
  writeFile(new URL("network.json", out), "[\n"+rules.map(r=>JSON.stringify(r)).join(",\n")+"\n]\n"),
  writeFile(new URL("sources.json", out), JSON.stringify(report,null,2)+"\n")
]);
console.log(report);
