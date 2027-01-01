// Local element hiding. Never infer an ad just from article text or the word "ad"
// inside a class such as "header", "download", "address" or "shadow".
globalThis.StickDetector ??= (() => {
  const builtin = [
    "ins.adsbygoogle", "[data-ad-slot]", "[data-ad-client^='ca-pub-']", "[data-ad-unit]",
    "[data-ad-unit-id]", "[data-ad-unit-path]", "[data-google-query-id]", "[data-advertisement-id]",
    "ins[data-ad-format]", "amp-ad", "amp-embed[type='taboola']",
    "[id^='div-gpt-ad-']", "[id^='google_ads_iframe_']", "[id^='aswift_']",
    "[id^='ad_banner_']", "[id^='ad-slot-']", "[id^='ad_unit_']", "[id^='ad-placement-']",
    "#ad-banner", "#ad-container", "#ad-wrapper", "#advertisement", "#banner-ad",
    "#ad_banner", "#ad_container", "#adBox", "#adbox", "#advert", ".adbox", ".advert",
    ".ad_banner", ".ad_container", ".ad_wrapper", ".ad-unit-container", ".adblock-slot",
    "#top-ad", "#bottom-ad", "#sidebar-ad", "#ad_popup", "#ad-popup",
    ".ad-banner", ".ad-container", ".ad-wrapper", ".ad-slot", ".ad-unit:not(.textads)", ".ad-box",
    ".ad-placement", ".ad-popup", ".advertisement", ".advertising-banner",
    ".banner-ad", ".adsbox", ".adsbygoogle", ".google-auto-placed", ".sponsored-ad",
    ".trc_rbox_container", ".OUTBRAIN[data-widget-id]", ".sinaads", ".bdunionad",
    "iframe[title='Advertisement' i]", "iframe[title='广告']", "iframe[title='Ad' i]",
    "iframe[src*='.doubleclick.net/']", "iframe[src*='.googlesyndication.com/']",
    "iframe[src*='cpro.baidu.com/']", "iframe[src*='.gdt.qq.com/']",
    "img[src*='.doubleclick.net/']", "img[src*='.googlesyndication.com/']",
    "img[alt='广告']", "img[alt='Advertisement' i]", "img[aria-label='广告']",
    "img[data-ad-id]", "a[rel~='sponsored'] > img:only-child",
    "div[aria-label='广告']", "aside[aria-label='广告']", "iframe[aria-label='广告']",
    "div[aria-label='advertisement' i]", "aside[aria-label='advertisement' i]",
    "[role='region'][aria-label='Sponsored' i]"
  ];
  const guarded = "main,article,nav,form,header,button,input,textarea,select,label,script,style," +
    "link,meta,template,[role=main],[role=navigation],[role=textbox],[role=button],[role=dialog]";
  const sensitive = "main,article,nav,form,input:not([type=hidden]),textarea,select," +
    "[contenteditable=true],[role=main],[role=navigation],[role=textbox]";
  const valid = s => CSS.supports(`selector(${s})`);
  // A changed badge can cause the whole card or a sibling to start matching.
  const relational = /:has\(|:(?:first|last|only|nth|empty)\b|[+~](?!=)/;

  return class StickDetector {
    constructor(data = {}) {
      this.tokens = new Set(data.generic ? data.generic.split(" ") : []);
      const except = new Set(data.except);
      const selectors = new Set([...(data.hide || []), ...(data.css || [])]);
      if (!data.skipGeneric) {
        for (const item of builtin) selectors.add(item);
        // Keep these local to the relevant site; many other sites use similar IDs.
        if (/(^|\.)163\.com$/.test(location.hostname)) selectors.add(".mod_js_ad");
        if (/(^|\.)sina\.com\.cn$/.test(location.hostname)) {
          selectors.add(".ad_edu_list");
          selectors.add("div[id^='ad_']:has(> .sinaads)");
        }
      }
      if (/(^|\.)sina\.com\.cn$/.test(location.hostname)) {
        // Legacy selectors on the portal now also match regular news and games.
        for (const item of [".part-l",".mod-01",'div[class*="game"]']) selectors.delete(item);
      }
      for (const item of except) {
        this.tokens.delete(item);
        selectors.delete(item);
      }
      const css = [], related = [], links = [], styled = [];
      this.attributes = new Set(["class","id","src","alt","href","role","aria-label"]);
      this.extended = [];
      this.results = new WeakSet();
      // Let Chromium match ordinary selectors, including native :has(). Use
      // Ghostery's AST evaluator only for site-specific procedural filters.
      for (const s of new Set(data.extended)) {
        if (except.has(s)) continue;
        try {
          const ast = StickSelectors.parse(s);
          if (ast) this.extended.push(ast);
        } catch { /* unsupported selector */ }
      }
      for (const s of [...selectors,...(data.extended || [])]) {
        for (const [,name] of s.matchAll(/\[([a-z_][\w-]*)/gi)) this.attributes.add(name.toLowerCase());
        if (!selectors.has(s) || !valid(s)) continue;
        if (/\[style[~^$*|]?=/i.test(s)) styled.push(s);
        if (relational.test(s)) related.push(s);
        else if (/^a\[href[~^$*|]?="[^"]*"\]$/i.test(s)) links.push(s);
        else css.push(s);
      }
      this.css = css.join(",");
      this.styled = styled.join(",");
      this.related = related.join(",");
      this.links = links.join(",");
      this.query = [this.tokens.size && "[id],[class]",this.links && "a[href]"].filter(Boolean).join(",");
    }

    indexed(node) {
      if (!(node instanceof HTMLElement)) return false;
      if (this.tokens.size) {
        if (node.id && this.tokens.has("#"+node.id)) return true;
        if (node.className) {
          for (const token of node.classList) if (this.tokens.has("."+token)) return true;
        }
      }
      return !!this.links && node.localName === "a" && node.matches(this.links);
    }

    matches(node) {
      return node instanceof HTMLElement && (this.results.has(node) || this.indexed(node) ||
        (!!this.css && node.matches(this.css)) || (!!this.related && node.matches(this.related)));
    }

    collect(root, result) {
      if (this.matches(root)) result.add(root);
      if (this.css) for (const node of root.querySelectorAll(this.css)) result.add(node);
      if (this.query) for (const node of root.querySelectorAll(this.query)) {
        if (this.indexed(node)) result.add(node);
      }
    }

    relatedMatches(result) {
      if (this.related) for (const node of document.querySelectorAll(this.related)) result.add(node);
      if (!this.extended.length) return;
      this.results = new WeakSet();
      for (const ast of this.extended) {
        try {
          for (const node of StickSelectors.querySelectorAll(document,ast)) {
            this.results.add(node);
            result.add(node);
          }
        } catch { /* One unsupported rule must not suppress unrelated matches. */ }
      }
    }

    canHide(node) {
      return node instanceof HTMLElement && node !== document.body && document.body.contains(node) && !node.isContentEditable &&
        !node.matches(guarded) && !node.querySelector(sensitive);
    }
  };
})();
