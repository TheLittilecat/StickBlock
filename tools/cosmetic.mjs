import {build} from "esbuild";
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {CosmeticFilter, FiltersEngine, NetworkFilter} from "@ghostery/adblocker";

export async function compileCosmetics(sources,out) {
  const lines = new Set(sources.flatMap(({text})=>text.split(/\r?\n/)));
  const tokens = new Set(), css = new Set(), special = new Set();
  const sites = new Map(), exceptions = new Map();
  const disabled = new Set([...lines].filter(l=>l.startsWith("@@") && l.includes(",badfilter"))
    .map(l=>l.replace(",badfilter","")));
  for (const line of lines) {
    if (!line || line[0]==="!") continue;
    if (line.startsWith("@@") && /\b(generichide|elemhide|specifichide|document)\b/.test(line)) {
      if (disabled.has(line) || line.includes("badfilter")) continue;
      // $genericblock is independent of the element-hiding part of a rule.
      const raw = line.replace(/(\$|,)genericblock,/,"$1").replace(/,genericblock$/,"")
        .replace(/(\$|,)document(?=,|$)/,"$1elemhide");
      const rule = NetworkFilter.parse(raw);
      if (rule && (rule.isGenericHide() || rule.isSpecificHide())) exceptions.set(raw,rule);
      continue;
    }
    // Positive selection only: no JS, redirects, CSS declarations, HTML
    // rewriting, :remove(), XPath or list-provided actions.
    const parts = /^([\w.*~,>-]*)#(@?)\??#(.+)$/.exec(line);
    if (!parts) continue;
    const [,scope,unhide,raw] = parts;
    const selector = raw.replaceAll(":contains(",":has-text(").replaceAll(":-abp-contains(",":has-text(")
      .replaceAll(":-abp-has(",":has(");
    if (selector.length>1024 || /^[+^]/.test(selector) ||
        /[{}]|:(?:remove|style|xpath|remove-attr|remove-class|watch-attr)\(/i.test(selector)) continue;
    const text = `${scope}#${unhide}#${selector}`;
    const filter = CosmeticFilter.parse(text);
    if (!filter || filter.hasCustomStyle() || filter.isScriptInject() || filter.isHtmlFiltering()) continue;
    // Exact generic ids/classes are looked up locally, without sending DOM
    // tokens or link destinations to the background worker.
    if (unhide || (scope && filter.isGenericHide())) special.add(text);
    else if (scope) sites.set(text,filter);
    else if (!filter.isExtended()) {
      if (/^[.#][a-z_][\w-]*$/i.test(selector)) tokens.add(selector);
      else css.add(selector);
    }
  }
  const engine = new FiltersEngine({config:{loadExtendedSelectors:true, integrityCheck:true},
    cosmeticFilters:[...sites.values()], networkFilters:[...exceptions.values()]});
  const binary = engine.serialize();
  const verified = FiltersEngine.deserialize(binary);
  const scoped = verified.cosmetics.getFilters();
  assert(scoped.length > 30000 && tokens.size > 12000 && exceptions.size > 300);
  assert(scoped.every(f=>!f.isScriptInject() && !f.hasCustomStyle()));
  const data = {generic:[...tokens].sort().join(" "),css:[...css],special:[...special]};
  await Promise.all([
    writeFile(new URL("cosmetic.json",out),JSON.stringify(data)+"\n"),
    writeFile(new URL("sites.bin",out),binary)
  ]);
  return {generic:tokens.size, genericCSS:css.size, scoped:scoped.length,
    extended:scoped.filter(f=>f.isExtended()).length, hideExceptions:exceptions.size};
}

export async function bundle(out) {
  const root = new URL("../",import.meta.url);
  const packages = new Set();
  for (const [name,contents] of [
    ["ghostery","export {CosmeticFilter, FiltersEngine, Request} from '@ghostery/adblocker'"],
    ["selectors","export {parse, querySelectorAll} from '@ghostery/adblocker-extended-selectors'"]
  ]) {
    const result = await build({absWorkingDir:fileURLToPath(root),stdin:{contents,resolveDir:fileURLToPath(root)},
      bundle:true,write:false,platform:"browser",target:"chrome119",format:"iife",minify:true,
      globalName:name==="ghostery"?"StickFilterEngine":"StickSelectors",metafile:true});
    const js = result.outputFiles[0].text;
    assert(!/\beval\(|new Function\(/.test(js));
    await writeFile(new URL(`${name}.js`,out),js);
    for (const input of Object.keys(result.metafile.inputs)) {
      const pkg = /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
      if (pkg) packages.add(pkg[1]);
    }
  }
  assert(packages.has("@ghostery/adblocker") && packages.has("@ghostery/adblocker-extended-selectors"));
  const notices = [],licenses = new Set();
  for (const name of [...packages].sort()) {
    const dir = new URL(`node_modules/${name}/`,root);
    const {version,license} = JSON.parse(await readFile(new URL("package.json",dir),"utf8"));
    notices.push(`${name} ${version} (${license}) — source: https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`);
    licenses.add(await readFile(new URL("LICENSE",dir),"utf8"));
  }
  await writeFile(new URL("LIBRARIES.txt",out),notices.join("\n")+"\n\n"+[...licenses].join("\n\n"));
}
