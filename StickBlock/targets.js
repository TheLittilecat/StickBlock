// Keep a real slot in the layout until the burn has painted an opaque frame.
// Only the isolated content script keeps element references.
globalThis.StickTargets ??= (() => {
  const main = self === top;

  function visible(r, manual = false) {
    if (!r) return null;
    const left = Math.max(0,r.left), top = Math.max(0,r.top);
    const width = Math.min(innerWidth,r.left+r.width)-left;
    const height = Math.min(innerHeight,r.top+r.height)-top;
    if (width <= 0 || height <= 0) return null;
    // A few pixels peeking over the fold are not a useful point of impact.
    // Let the visitor scroll the ad into view before starting the shot.
    if (!manual && (width <= 2 || height <= 2 ||
        width*height < Math.min(innerWidth,r.width)*Math.min(innerHeight,r.height)*.5)) return null;
    return {left,top,width,height};
  }

  const shown = node => node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});

  // Inspect only what the site rendered. Never re-request a blocked image or
  // substitute artwork. A slow image must not lose its slot to an earlier label.
  function visual(node) {
    if (!shown(node)) return "empty";
    const images = node instanceof HTMLImageElement ? [node] : node.querySelectorAll("img");
    let photo = false;
    for (const img of images) {
      if (!shown(img) || img.width === 1 || img.height === 1) continue;
      if (!img.complete) return "loading";
      if (img.naturalWidth > 1 && img.naturalHeight > 1 && img.width && img.height) photo = true;
    }
    if (photo) return "painted";
    if (node instanceof HTMLImageElement) return "empty";
    const text = node.innerText?.trim();
    if (text && !/^(广告|广告位|ads?|advertisement|sponsored)$/i.test(text)) return "painted";
    for (const el of [node,...node.querySelectorAll("iframe,video,canvas,svg,object,a,div,span,ins")]) {
      if (!shown(el) || !el.getClientRects().length) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      if (el.matches("video,canvas,svg,object,iframe[srcdoc],iframe[src]:not([src='']):not([src='about:blank'])"))
        return "painted";
      const style = getComputedStyle(el);
      if (style.backgroundImage !== "none") return "painted";
    }
    return "empty";
  }

  // Indexing Window.frames is allowed across origins. Only the parent reads
  // its own iframe's geometry; no page message can submit a target.
  function frameIndex() {
    if (main || parent !== top) return -1;
    for (let i = 0; i < parent.length; i++) if (parent[i] === self) return i;
    return -1;
  }

  return class StickTargets {
    constructor(actions) {
      this.actions = actions;
      this.jobs = new Map();
      this.sequence = 0;
      this.observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const job = this.jobs.get(entry.target);
          if (!job) continue;
          job.inView = entry.isIntersecting;
          this.refresh(job);
        }
        this.run();
      }, {threshold:[0,.01,.05,.1,.25,.5,1]});
      this.resize = new ResizeObserver(entries => {
        for (const entry of entries) {
          const job = this.jobs.get(entry.target);
          if (job?.inView) this.refresh(job);
        }
        this.run();
      });
    }

    add(node, hide, {bounds} = {}) {
      if (this.jobs.has(node)) return;
      const manual = !!bounds;
      const job = {key:node, node, manual, hide, index:frameIndex(),
        bounds:bounds || (() => node.getBoundingClientRect()), token:++this.sequence};
      // Inert stops navigation and focus without changing the ad's appearance.
      if (!manual && !node.inert) {
        node.inert = true;
        job.inert = true;
      }
      this.jobs.set(node,job);
      this.observer.observe(node);
      this.resize.observe(node);
    }

    refresh(job) {
      clearTimeout(job.retry);
      const box = job.inView && visible(job.bounds(),job.manual);
      const state = job.manual ? "painted" : job.inView && visual(job.node);
      job.visible = !!box && state === "painted";
      if (!main && !job.manual && job.index >= 0) this.forward(job);
      if (!job.inView || state === "painted" || job.manual) {
        job.emptySince = null;
        return;
      }
      // Keep a lazy or still decoding image in place. Collapse an empty
      // reserved space silently only after the site has had time to fill it.
      if (state === "loading" || document.readyState === "loading") job.emptySince = null;
      else job.emptySince ??= performance.now();
      if (job.emptySince != null && performance.now()-job.emptySince > 2500) {
        this.complete(job,true);
        return;
      }
      job.retry = setTimeout(() => {
        this.refresh(job);
        this.run();
      }, 200);
    }

    async forward(job) {
      const rect = job.visible && visible(job.bounds());
      if (!rect && !job.sent) return;
      job.sent = !!rect;
      const accepted = await this.actions.relay({type:"frameTarget",token:job.token,
        index:job.index,rect,width:innerWidth,height:innerHeight});
      // A sandboxed or nested frame may have to animate locally.
      if (!accepted && rect && this.jobs.get(job.key) === job) {
        job.sent = false;
        job.index = -1;
        this.run();
      }
    }

    receive({documentId,token,index,rect,width,height}) {
      const key = `${documentId}:${token}`;
      if (!rect) {
        this.forget(key);
        return true;
      }
      const frame = [...document.querySelectorAll("iframe,frame")].find(f => f.contentWindow === frames[index]);
      if (!frame || !width || !height) return false;
      const bounds = () => {
        const r = frame.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const sx = r.width/frame.offsetWidth, sy = r.height/frame.offsetHeight;
        const x = sx*frame.clientWidth/width, y = sy*frame.clientHeight/height;
        return {left:r.left+sx*frame.clientLeft+x*rect.left, top:r.top+sy*frame.clientTop+y*rect.top,
          width:rect.width*x, height:rect.height*y};
      };
      const hide = () => this.actions.relay({type:"frameHit",documentId,token});
      const job = this.jobs.get(key) || {key,node:frame,visible:true,hide};
      job.bounds = bounds;
      this.jobs.set(key,job);
      this.run();
      return true;
    }

    hitFrame(token) {
      const job = [...this.jobs.values()].find(j=>j.sent && j.token === token);
      if (!job) return false;
      this.complete(job);
      return true;
    }

    forget(key, hit = false) {
      const job = this.jobs.get(key);
      if (job) {
        this.jobs.delete(key);
        if (job.key === job.node) {
          this.observer.unobserve(job.node);
          this.resize.unobserve(job.node);
        }
        clearTimeout(job.retry);
        if (job.inert) job.node.inert = false;
        if (job.sent && !hit) {
          job.visible = false;
          this.forward(job);
        }
      }
      if (!hit && this.current?.key === key) this.player.cancel();
    }

    complete(job,empty = false) {
      if (this.jobs.get(job.key) !== job) return;
      this.forget(job.key,true);
      job.hide(empty);
    }

    clear(finish = false) {
      for (const job of this.jobs.values()) {
        if (finish) this.complete(job);
        else this.forget(job.key);
      }
      this.observer.disconnect();
      this.resize.disconnect();
    }

    get pending() {
      return !!this.current || [...this.jobs.values()].some(j=>j.visible && !j.sent);
    }

    async run() {
      if (this.current || document.hidden || !this.actions.enabled()) return;
      let best, score = -1;
      for (const job of this.jobs.values()) {
        if (!job.node.isConnected) {
          this.forget(job.key);
          continue;
        }
        if (!job.visible || job.sent) continue;
        const r = visible(job.bounds(),job.manual);
        if (!r) continue;
        if (!job.manual && job.key === job.node && visual(job.node) !== "painted") {
          this.refresh(job);
          continue;
        }
        const area = job.manual ? Infinity : r.width*r.height;
        if (area > score) {
          best = job;
          score = area;
        }
      }
      if (!best) return;
      const player = this.actions.mount();
      if (!player || player.busy ||
          (!best.manual && player.rig.track === "enter")) return;
      this.player = player;
      this.current = best;
      const bounds = () => best.node.isConnected && best.visible && this.jobs.get(best.key) === best ?
        visible(best.bounds(),best.manual) : null;
      try {
        await player.aim(bounds, () => {
          // Commit on the following repaint: the last frame with the actual
          // DOM still in place is already completely black. Switching tabs
          // before that point leaves the job queued.
          requestAnimationFrame(() => {
            if (this.current === best && player.fx?.burned && bounds()) this.complete(best);
          });
        });
      } catch {
        // If the canvas itself is unavailable, keep filtering functional.
        this.complete(best);
      } finally {
        this.current = this.player = null;
        this.actions.end();
        if (this.jobs.size) this.run();
      }
    }
  };
})();
