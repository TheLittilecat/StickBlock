// Each document does its own hit testing, including in cross-origin frames.
// The overlay never participates in hit testing.
globalThis.StickPicker ??= (() => {
  const events = ["pointermove", "pointerout", "pointerdown", "pointerup", "pointercancel",
    "mousedown", "mouseup", "click", "dblclick", "keydown", "scroll", "blur", "resize"];

  function targetOf(event) {
    return event.composedPath().find(node => node instanceof Element && node.style &&
      node.getRootNode({composed:true}) === document &&
      node !== document.documentElement && node !== document.body &&
      !node.matches("script,style,link,meta,template,head"));
  }

  // Keep the explosion on screen when the target is taller than the viewport.
  function visibleBox(node) {
    const rect = node.getBoundingClientRect();
    const left = Math.max(0, rect.left), top = Math.max(0, rect.top);
    const width = Math.min(innerWidth, rect.right) - left;
    const height = Math.min(innerHeight, rect.bottom) - top;
    return width > 0 && height > 0 ? {left, top, width, height} : null;
  }

  return class StickPicker {
    constructor(actions) {
      this.actions = actions;
      this.active = false;
    }

    set(active) {
      if (this.active === active) return;
      this.active = active;
      if (!active) {
        for (const type of events) removeEventListener(type, this, true);
        const index = document.adoptedStyleSheets.indexOf(this.sheet);
        if (index >= 0) document.adoptedStyleSheets.splice(index, 1);
        this.host.remove();
        this.host = this.rect = this.tip = this.down = this.sheet = null;
        return;
      }
      const host = this.host = document.createElement("div");
      host.style.cssText = "all:initial!important;display:block!important;position:fixed!important;" +
        "inset:0!important;z-index:2147483647!important;pointer-events:none!important;contain:strict!important";
      host.setAttribute("aria-hidden", "true");
      const root = host.attachShadow({mode:"closed"});
      this.rect = document.createElement("div");
      this.rect.style.cssText = "display:none;position:absolute;outline:2px solid #ff4d19;" +
        "background:#ff6a001c;box-shadow:0 0 0 3px #fff9;pointer-events:none;box-sizing:border-box";
      root.append(this.rect);
      if (window === top) {
        this.tip = document.createElement("div");
        this.tip.style.cssText = "position:absolute;top:14px;right:14px;padding:7px 12px;background:#054cb9;" +
          "color:white;border:1px solid #fff;border-radius:4px;font:13px/1.5 Tahoma,'Microsoft YaHei',sans-serif;" +
          "box-shadow:0 2px 9px #0006;pointer-events:none";
        this.tip.textContent = "手动拦截　·　Ctrl+Z 撤销　·　Esc 退出";
        root.append(this.tip);
      }
      document.documentElement.append(host);
      this.sheet = new CSSStyleSheet();
      this.sheet.replaceSync("* {cursor:crosshair!important}");
      document.adoptedStyleSheets.push(this.sheet);
      for (const type of events) addEventListener(type, this, {capture:true, passive:false});
    }

    highlight(node) {
      const box = node && visibleBox(node);
      const style = this.rect.style;
      if (!box) {
        style.display = "none";
        return;
      }
      Object.assign(style, {display:"block", left:`${box.left}px`, top:`${box.top}px`,
        width:`${box.width}px`, height:`${box.height}px`});
    }

    handleEvent(event) {
      if (!this.active || !event.isTrusted) return;
      if (!chrome.runtime?.id) return this.actions.invalid();
      // Outside the closed shadow root, the ball is retargeted to the actor host.
      // Let its own pointer capture finish, even while picking elements.
      if (this.actions.isHandle(event.target)) {
        this.down = null;
        this.highlight(null);
        return;
      }
      const stop = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      switch (event.type) {
        case "keydown": {
          const exit = event.key === "Escape";
          const undo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey &&
            event.key.toLowerCase() === "z";
          if (exit || undo) {
            stop();
            if (!event.repeat) exit ? this.actions.exit() : this.actions.undo();
          }
          return;
        }
        case "pointermove":
          this.highlight(targetOf(event));
          if (this.tip) this.tip.style.top = event.clientY < 70 && event.clientX > innerWidth - 280
            ? "calc(100% - 52px)" : "14px";
          return;
        case "pointerout":
        case "scroll":
        case "resize":
          this.highlight(null);
          return;
        case "blur":
        case "pointercancel":
          this.down = null;
          this.highlight(null);
          return;
      }
      // Chromium's synthesized click is a PointerEvent with isPrimary=false
      // even for the primary mouse button. It must still be cancelled.
      if (event.button !== 0 || (event.type.startsWith("pointer") && !event.isPrimary)) return;
      // Suppress focus, submission and navigation even if the element disappears
      // before the browser dispatches click. Disabled controls only emit pointer events.
      stop();
      if (event.type === "pointerdown") {
        this.down = {node:targetOf(event), id:event.pointerId, x:event.clientX, y:event.clientY};
      } else if (event.type === "pointerup") {
        const start = this.down;
        this.down = null;
        if (!start?.node || start.id !== event.pointerId || start.node !== targetOf(event) ||
            Math.hypot(event.clientX - start.x, event.clientY - start.y) > 9) return;
        const node = start.node, box = visibleBox(node);
        this.highlight(null);
        if (box) this.actions.pick(node, () => visibleBox(node) ?? box);
      }
    }
  };
})();
