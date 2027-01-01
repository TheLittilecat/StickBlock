(() => {
  "use strict";
  // Local copies of our two offline viewers already render the complete scene.
  if (location.protocol === "file:" && document.documentElement?.hasAttribute("data-stickblock-view")) return;
  const extensionId = globalThis.chrome?.runtime?.id;
  if (!extensionId) return;
  if (globalThis.stickBlockLoaded ||
      (!(document instanceof HTMLDocument) && document.contentType !== "application/xhtml+xml")) return;
  globalThis.stickBlockLoaded = true;
  const main = window === top;
  const relay = message => chrome.runtime?.id && chrome.runtime.sendMessage(message).catch(() => false);
  const refreshEvent = `stickblock-refresh-${extensionId}`;
  document.dispatchEvent(new Event(refreshEvent));
  document.addEventListener(refreshEvent, () => {
    if (!chrome.runtime?.id) shutdown();
  });
  let detector, filterURL = location.href, routeRevision = 0;
  const defaults = {enabled:true, mode:"original", size:1, sound:false};
  const settings = {...defaults};
  const masked = new Map(), pending = new Set();
  const hiddenAttr = "data-sb-hide-" + Math.random().toString(36).slice(2);
  let hideSheet;
  const picks = new Map(), history = [];
  let nextToken = 0, syncVersion = 0;
  let actor, observer, scanTimer, ready = false, requests = 0, slots = 0;
  const canAnimate = () => (settings.enabled || picker.active) && settings.mode !== "off";
  const targets = new StickTargets({
    relay,
    enabled: canAnimate,
    mount: () => mount(false),
    end() {
      if (!main && actor && !targets.pending && !actor.dragging) {
        actor.dispose();
        actor = null;
      }
    }
  });
  const picker = new StickPicker({
    pick,
    isHandle: target => target === actor?.host,
    exit: () => main ? setPicker(false) : relay({type:"exitPicker"}),
    undo: () => main ? undo() : relay({type:"undoPick"}),
    invalid: shutdown
  });

  function pickerState() {
    return {active:picker.active, count:history.length};
  }

  function setPicker(active) {
    syncVersion++;
    picker.set(Boolean(active && document.documentElement));
    // Manual picks still work for profiles which paused automatic filtering in 1.1.
    if (main && !settings.enabled) {
      if (canAnimate()) mount(false);
      else if (actor) {
        actor.dispose();
        actor = null;
      }
    }
    if (main) relay({type:"syncPicker", active:picker.active});
    return pickerState();
  }

  async function syncFrame() {
    if (main || !document.documentElement) return;
    const version = syncVersion;
    const state = await relay({type:"pickerState"});
    if (version === syncVersion && state) setPicker(state.active);
  }

  function remember(node, token = null) {
    masked.set(node, {
      display:node.style.getPropertyValue("display"),
      priority:node.style.getPropertyPriority("display"), token
    });
  }

  function pick(node, bounds) {
    if (masked.has(node) || !node.isConnected || node === picker.host || node === actor?.host) return;
    const token = ++nextToken;
    remember(node, token);
    picks.set(token, node);
    if (main) history.push({token});
    else relay({type:"picked", token});
    const hide = () => {
      if (picks.get(token) === node) conceal(node);
    };
    if (!canAnimate() || !document.body) return hide();
    targets.add(node,hide,{bounds});
  }

  function restorePick(token) {
    const node = picks.get(token);
    if (!node) return false;
    restore(node);
    return node.isConnected;
  }

  async function undo() {
    while (history.length) {
      const {token, documentId} = history.pop();
      const restored = documentId ? await relay({type:"restoreFrame", token, documentId}) : restorePick(token);
      if (restored) break;
    }
    return pickerState();
  }

  function mount(entrance = true) {
    if (actor && !actor.host.isConnected) {
      actor.dispose();
      actor = null;
    }
    if (!actor && document.body) {
      const player = actor = new StickPerformer(document.documentElement, settings.size, settings.sound);
      player.onLanded = () => targets.run();
      player.onRelease = () => {
        if (actor === player) queueMicrotask(() => {
          if (actor === player) targets.run();
        });
      };
      const bg = [document.body, document.documentElement]
        .map(el => getComputedStyle(el).backgroundColor)
        .find(color => color.startsWith("rgb("));
      const dark = bg ? Math.max(...bg.match(/\d+/g).map(Number)) < 85 :
        matchMedia("(prefers-color-scheme: dark)").matches;
      if (dark) player.body.style.filter = "drop-shadow(0 0 1.5px #fff)";
      if (entrance && !document.hidden) {
        player.landing = player.enter().catch(() => {}).finally(() => {
          player.landing = null;
          if (actor === player) targets.run();
        });
      }
    }
    return actor;
  }

  function conceal(node) {
    const original = masked.get(node);
    if (!original) return;
    original.hidden = true;
    // Editing style="" would invalidate exact inline-style filters and cause
    // a new shot on every unrelated mutation. Keep that attribute untouched.
    if (original.token === null && detector.styled && node.hasAttribute("style") &&
        node.matches(detector.styled) && !node.style.getPropertyPriority("display")) {
      if (!hideSheet) {
        hideSheet = new CSSStyleSheet();
        hideSheet.replaceSync(`[${hiddenAttr}]{display:none!important}`);
      }
      if (!document.adoptedStyleSheets.includes(hideSheet)) document.adoptedStyleSheets.push(hideSheet);
      original.byAttribute = true;
      node.setAttribute(hiddenAttr,"");
      return;
    }
    node.style.setProperty("display", "none", "important");
  }

  function concealed(node) {
    if (masked.get(node)?.byAttribute) {
      return node.hasAttribute(hiddenAttr) && document.adoptedStyleSheets.includes(hideSheet);
    }
    return node.style.getPropertyValue("display") === "none" &&
      node.style.getPropertyPriority("display") === "important";
  }

  function restore(node) {
    const old = masked.get(node);
    if (!old) return;
    targets.forget(node);
    if (old.byAttribute) node.removeAttribute(hiddenAttr);
    else if (concealed(node)) {
      node.style.setProperty("display", old.display, old.priority);
    }
    if (old.token !== null) picks.delete(old.token);
    masked.delete(node);
  }

  function scan() {
    scanTimer = null;
    if (!chrome.runtime?.id) return shutdown();
    if (!settings.enabled || !document.body) return;
    if (main && canAnimate()) mount();
    const found = new Set();
    detector.relatedMatches(found);
    for (const root of pending) {
      if (!root.isConnected) continue;
      if (root !== document && pending.has(document)) continue;
      let parent = root.parentElement;
      while (parent && !pending.has(parent)) parent = parent.parentElement;
      if (!parent) detector.collect(root, found);
    }
    for (const [node, original] of masked) {
      if (!node.isConnected || (original.token === null &&
          (!detector.matches(node) || !detector.canHide(node)))) restore(node);
      else if (original.token === null && ((original.hidden && !concealed(node)) ||
          (original.empty && [...pending].some(root=>node.contains(root))))) {
        // A page can refill an empty reservation or reveal the same slot again
        // with a new creative. Re-read the site's display value and burn it anew.
        restore(node);
        found.add(node);
      }
    }
    pending.clear();

    let fresh = 0;
    // A site rule may select the whole card while a generic rule selects its
    // link or label. Schedule the outermost eligible target first.
    const candidates = [...found].filter(node=>detector.canHide(node));
    candidates.sort((a,b)=>a===b ? 0 : (a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    for (const node of candidates) {
      if (masked.has(node)) continue;
      let parent = node.parentElement;
      while (parent && !masked.has(parent)) parent = parent.parentElement;
      if (parent) continue;
      const box = node.getBoundingClientRect();
      if (box.width * box.height > innerWidth * innerHeight * .85 &&
          !node.matches("iframe,ins,.ad-popup,#ad-popup,#ad_popup")) continue;
      remember(node);
      fresh++;
      if (canAnimate()) {
        targets.add(node, empty => {
          // Sites recycle their ad containers for ordinary content.
          if (node.isConnected && detector.matches(node) && detector.canHide(node)) {
            if (empty) masked.get(node).empty = true;
            conceal(node);
          }
          else restore(node);
        });
      } else conceal(node);
    }
    slots += fresh;
    if (!main && fresh) relay({type:"frameSlots", count:fresh});
  }

  function scheduleScan() {
    if (scanTimer == null) scanTimer = setTimeout(scan, 55);
  }

  // History navigation can change which path-specific exceptions apply,
  // even when a single-page app keeps the original elements in place.
  async function refreshRoute() {
    if (!ready || !chrome.runtime?.id || filterURL === location.href) return;
    filterURL = location.href;
    const revision = ++routeRevision;
    const filters = await relay({type:"filters",url:filterURL});
    if (!filters || revision !== routeRevision || !chrome.runtime?.id) return;
    detector = new StickDetector(filters);
    observer?.disconnect();
    observer = null;
    configure();
  }

  function shutdown() {
    if (picker.active) setPicker(false);
    history.length = 0;
    observer?.disconnect();
    observer = null;
    clearTimeout(scanTimer);
    scanTimer = null;
    pending.clear();
    targets.clear();
    actor?.dispose();
    actor = null;
    for (const node of masked.keys()) restore(node);
    if (hideSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet=>sheet !== hideSheet);
      hideSheet = null;
    }
  }

  function configure() {
    if (!settings.enabled) {
      if (observer) shutdown();
      if (document.readyState !== "loading") syncFrame();
      return;
    }
    if (main && canAnimate() && document.body) {
      mount();
      actor.size = settings.size;
      actor.sound = settings.sound;
      if (!settings.sound) actor.audio?.pause();
      actor.resize();
    } else if (!canAnimate()) {
      targets.clear(true);
      actor?.dispose();
      actor = null;
    }
    if (!observer) {
      observer = new MutationObserver(changes => {
        let relationshipsChanged = false;
        for (const change of changes) {
          const node = change.target;
          if (node === actor?.host || node === picker.host) continue;
          if (change.type === "attributes") {
            if (change.attributeName === hiddenAttr && node.hasAttribute(hiddenAttr)) continue;
            if (change.attributeName === "style") {
              // Ignore our own concealment and avoid rescanning entire animated subtrees.
              if (masked.has(node) && !masked.get(node).byAttribute && concealed(node)) continue;
              if (!masked.has(node) && !detector.matches(node)) {
                relationshipsChanged = true;
                continue;
              }
            }
            pending.add(node);
          } else if (change.type === "characterData") {
            relationshipsChanged = true;
          } else {
            relationshipsChanged = true;
            if (masked.has(node)) pending.add(node);
            for (const child of change.addedNodes) {
              if (child.nodeType === 1 && child !== actor?.host && child !== picker.host) pending.add(child);
            }
          }
        }
        if (pending.size || relationshipsChanged) scheduleScan();
      });
      observer.observe(document, {
        childList:true, subtree:true, attributes:true,
        characterData:detector.extended.length>0,
        attributeFilter:[...detector.attributes,hiddenAttr]
      });
      pending.add(document);
      scheduleScan();
      if (document.readyState !== "loading") syncFrame();
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!main) {
      if (msg.type === "setPicker") reply(setPicker(msg.active));
      else if (msg.type === "restorePick") reply(restorePick(msg.token));
      else if (msg.type === "frameHit") reply(targets.hitFrame(msg.token));
      return;
    }
    if (msg.type === "blocked") {
      // The request never painted. Do not replace it with a film popup.
      requests += msg.count;
    } else if (msg.type === "status") {
      reply({requests, slots});
    } else if (msg.type === "frameSlots") {
      slots += msg.count;
      reply(true);
    } else if (msg.type === "frameTarget") {
      reply(canAnimate() && targets.receive(msg));
    } else if (msg.type === "pickerState") {
      reply(pickerState());
    } else if (msg.type === "togglePicker") {
      reply(setPicker(!picker.active));
    } else if (msg.type === "exitPicker") {
      reply(setPicker(false));
    } else if (msg.type === "picked") {
      history.push({token:msg.token, documentId:msg.documentId});
      reply(true);
    } else if (msg.type === "undoPick") {
      undo().then(reply);
      return true;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(defaults)) {
      if (key in changes) settings[key] = changes[key].newValue ?? defaults[key];
    }
    if (ready) configure();
  });
  Promise.all([chrome.storage.local.get(defaults), relay({type:"filters",url:filterURL})]).then(([values, filters]) => {
    if (!chrome.runtime?.id) return;
    detector = new StickDetector(filters || {});
    Object.assign(settings, values);
    ready = true;
    configure();
    refreshRoute();
  });
  window.navigation?.addEventListener("currententrychange",refreshRoute);
  window.addEventListener("popstate",refreshRoute);
  document.addEventListener("DOMContentLoaded", () => {
    if (ready) {
      configure();
      syncFrame();
    }
  }, {once:true});
  window.addEventListener("pagehide", () => {
    if (picker.active) setPicker(false);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) syncFrame();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) targets.run();
  });
})();
