// Both web pages and the offline practice range use this controller.
globalThis.StickPerformer ??= (() => {
  const W = 1484, H = 1080;
  const STEP = 1000 / 24;

  return class StickPerformer {
    constructor(parent, size, sound) {
      this.size = size;
      this.sound = sound;
      this.busy = false;
      this.serial = 0;
      const host = this.host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;" +
        "display:block!important;pointer-events:none!important;overflow:hidden!important;" +
        "z-index:2147483647!important;user-select:none!important;contain:strict!important;";
      this.root = host.attachShadow({mode:"closed"});
      parent.append(host);
      this.body = document.createElement("canvas");
      this.body.style.cssText = "position:absolute;pointer-events:none";
      this.root.append(this.body);
      this.rig = new StickRig(this);
      this.resize = () => {
        this.width = host.clientWidth;
        this.height = host.clientHeight;
        if (!this.width || !this.height) return;
        this.scale = Math.min(this.width / W, this.height / H) * this.size;
        this.rig.resize(this.width, this.height, this.scale);
      };
      this.resize();
      addEventListener("resize", this.resize);
      this.visibility = () => {
        if (document.hidden) {
          this.rig.release(false);
          this.cancel(false);
        } else this.scheduleIdle();
      };
      document.addEventListener("visibilitychange", this.visibility);
      this.scheduleIdle();
    }

    get dragging() { return !!this.rig.drag; }

    // Short filtered noise bursts. A denied audio context never delays a hit.
    playSound(impact = false) {
      if (!this.sound || !globalThis.AudioContext) return;
      try {
        const ac = this.audio ??= new AudioContext();
        if (ac.state !== "running") ac.resume().catch(() => {});
        const seconds = impact ? .24 : .36, now = ac.currentTime;
        const buffer = ac.createBuffer(1, Math.floor(seconds * ac.sampleRate), ac.sampleRate);
        const noise = buffer.getChannelData(0);
        for (let i = 0; i < noise.length; ++i) noise[i] = Math.random()*2-1;
        const source = ac.createBufferSource(), filter = ac.createBiquadFilter(), level = ac.createGain();
        source.buffer = buffer;
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(impact ? 860 : 200, now);
        filter.frequency.exponentialRampToValueAtTime(impact ? 95 : 2100, now + seconds);
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(.28, now + (impact ? .004 : .08));
        level.gain.exponentialRampToValueAtTime(.001, now + seconds);
        source.connect(filter).connect(level).connect(ac.destination);
        source.start();
      } catch { /* Audio is optional. */ }
    }

    mute() {
      this.audio?.close().catch(() => {});
      this.audio = null;
    }

    // Keep each logical event (release, impact, concealment) even if a page
    // stalls. Interpolate the visuals between events at display refresh rate.
    timeline(steps, draw, interpolate) {
      return new Promise((resolve, reject) => {
        let start = performance.now(), previous = -1, raf;
        const finish = error => {
          if (this.finish !== finish) return;
          cancelAnimationFrame(raf);
          if (this.liveTick === tick) this.liveTick = null;
          this.finish = null;
          if (error) reject(error);
          else resolve();
        };
        const tick = now => {
          if (this.finish !== finish) return;
          try {
            const elapsed = Math.max(0,(now-start)/STEP);
            const index = Math.min(Math.floor(elapsed),previous+1);
            if (index >= steps) return finish();
            if (elapsed > index+2) start = now-index*STEP;
            if (index !== previous) {
              draw(index);
              previous = index;
            } else interpolate?.(elapsed);
            if (this.finish !== finish) return;
            // A moving rig advances physics before sampling the wrist.
            if (this.live && this.rig.raf) this.liveTick = tick;
            else raf = requestAnimationFrame(tick);
          } catch (error) { finish(error); }
        };
        this.finish = finish;
        tick(start);
      });
    }

    cancel(resume = true) {
      this.serial++;
      this.finish?.();
      this.fx?.remove();
      this.fx = null;
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
      this.rig.show(0);
      this.busy = this.live = this.idling = false;
      if (resume) this.scheduleIdle();
    }

    dispose() {
      this.disposed = true;
      this.cancel(false);
      this.mute();
      this.rig.dispose();
      removeEventListener("resize", this.resize);
      document.removeEventListener("visibilitychange", this.visibility);
      this.host.remove();
    }

    released() {
      this.scheduleIdle();
      if (!this.disposed) this.onRelease?.();
    }

    scheduleIdle(delay = 4200, full = true) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
      if (this.busy || this.rig.sim || this.disposed || document.hidden) return;
      this.idleTimer = setTimeout(() => this.idle(full), delay);
    }

    async idle(full) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
      if (this.busy || this.rig.sim || this.disposed || document.hidden ||
          !this.host.isConnected || this.finish) return;
      const id = this.serial;
      this.idling = true;
      const track = full && this.rig.canStand() ? "fall" :
        !full && this.rig.canStretch() && !this.shortPull ? "wave" : "pull";
      if (!full) this.shortPull = track === "wave";
      const length = {fall:54,wave:48,pull:30}[track];
      const draw = i => this.rig.show(i,track,i/length);
      try {
        await this.timeline(length,draw,draw);
      } finally {
        if (id === this.serial) {
          this.idling = false;
          this.rig.show(0);
          this.scheduleIdle(full ? 6800 : 9300, !full);
        }
      }
    }

    async enter() {
      this.cancel(false);
      const id = this.serial;
      this.rig.reset();
      const draw = i => this.rig.show(i,"enter",i/24);
      await this.timeline(24,draw,draw);
      if (id === this.serial) {
        this.rig.show(0);
        this.scheduleIdle();
        this.onLanded?.();
      }
    }

    async aim(bounds, hit) {
      this.cancel(false);
      this.busy = this.live = true;
      const id = this.serial;
      try {
        if (!bounds()) return;
        const fx = this.fx = new StickEffects(this,bounds,hit);
        await this.timeline(29, i => {
          if (!fx.pose(i)) return this.finish?.();
          if (i === 4) this.playSound();
          if (i === 10) this.playSound(true);
          if (i >= 4) fx.draw(i-4);
        }, i => {
          if (i >= 4) fx.paint(i-4);
        });
      } finally {
        if (id === this.serial) {
          this.fx?.remove();
          this.fx = null;
          this.rig.show(0);
          this.busy = this.live = false;
          this.scheduleIdle();
        }
      }
    }
  };
})();
