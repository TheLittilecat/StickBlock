// Shared by the isolated content script and the local practice page.
globalThis.StickPerformer ??= (() => {
  const FRAME = 1001 / 24;
  const W = 1484, H = 1080;
  const tracks = globalThis.StickSheets;
  const intervals = [65, 64, 69];
  const opening = [117,182,246];
  const intro = opening[0]-19;
  const launch = [24,25,37]; // source 141,207,283
  const ash = [39,38,49];   // source 156,220,295
  const windows = [[204,36,1086,582],[417,167,811,571],[290,0,878,538]];
  // Retain the holds of each shot when the weight has been moved. The flying
  // flame uses shot 2's isolated cels; the breakup uses that popup's own cels.
  const flight = [
    [0,0,1,3,4,5,6,6,7,9,10,11,12,12,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,3,4,4,5,6,7,9,10,10,12]
  ];
  // The black overlay and the flame advance independently. The first window
  // is already black at 153; the last holds 2/3 opacity on 292 and 293.
  const burns = [
    [0,0,0,0,0,0,0,0,.2,.4,.6,.8,1,1,1],
    [0,0,0,0,0,0,0,0,0,.2,.4,.6,.8],
    [0,0,0,0,0,0,1/6,2/6,3/6,4/6,4/6,5/6]
  ];
  const fallFrames = [315,316,318,319,320,321,322,324,332,333,334,335,336,
    337,338,339,340,342,343,344,349,350,351,352,354,355,356];
  // A shorter seated effort for the intervals between tumbles and tight corners.
  const strain = [0,.04,.1,.15,.16,.16,.16,.2,.38,.63,.86,1,1,1,.92,.6,.42,.34,
    .32,.32,.36,.59,.91,.98,.98,.88,.61,.3,.11,.05,.02,0];
  const poses = [0,1,2,3,3,3,3,3,3,3,3,3,3,4,5,6,7,8,8,9,0];
  // From the full movie: push up from the floor, look around, sweep both
  // arms across the face. Reverse the rise to rejoin the original seated cel.
  const range = (start,n) => Array.from({length:n},(_,i)=>start+i);
  const stretch = [...range(1254,13),...Array(8).fill(1266),...Array(6).fill(772),
    ...range(812,21),...range(812,8).reverse(),772,772,...range(1254,13).reverse()];
  const asset = path => globalThis.chrome?.runtime?.getURL
    ? chrome.runtime.getURL(`art/${path}`) : `art/${path}`;
  let plume;
  function picture(name) {
    const img = new Image();
    img.src = asset(name + ".webp");
    return img.decode().then(() => img);
  }
  function fireSheet() {
    return plume ??= picture("plume").catch(error => { plume = null; throw error; });
  }

  // Prepare the film before playback and release sheets as we pass them.
  // Animated <img> elements would run independently of the hand.
  class Strip {
    constructor(k) {
      this.k = k;
      this.parts = new Map();
    }
    load(n) {
      if (this.parts.has(n)) return this.parts.get(n);
      const part = {};
      this.parts.set(n,part);
      part.ready = picture(`cels/${this.k}-${n}`).then(img => { part.img = img; },
        error => { part.error = error; });
      return part;
    }
    prepare(i) {
      const list = tracks[this.k];
      const tile = list[i];
      if (!tile) return;
      const n = tile[0], part = this.load(n);
      if (part.error) throw part.error;
      for (const old of this.parts.keys()) if (old < n) this.parts.delete(old);
      const next = list[i+6];
      if (next && next[0] > n) this.load(next[0]);
      if (!part.img) return part.ready;
    }

    // Decode every cel before the strip starts. Waiting for an image during
    // the 24 fps clock holds one frame and is visible as a hitch on busy pages.
    async prime() {
      const names = [...new Set(tracks[this.k].filter(Boolean).map(tile => tile[0]))];
      await Promise.all(names.map(n => this.load(n).ready));
      const failed = names.map(n => this.parts.get(n)).find(part => part?.error);
      if (failed) throw failed.error;
    }
    paint(canvas, i) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0,0,W,H);
      const tile = tracks[this.k][i];
      if (!tile) return;
      const [n,sx,sy,w,h,x,y] = tile;
      ctx.drawImage(this.parts.get(n).img,sx,sy,w,h,x,y,w,h);
    }
  }

  function strikePose(k, i) {
    const frame = opening[k] + i;
    if (frame < 138) return 10;
    if (frame < 140) return frame - 127;
    if (frame < 156) return 13;
    if (frame < 163) return [4,5,14,15,15,8,9][frame-156];
    if (frame < 204) return 0;
    if (frame < 224) return poses[frame-203];
    if (frame < 279) return 0;
    if (frame === 279) return 1;
    return frame < 282 ? 2 : 3;
  }

  return class StickPerformer {
    constructor(parent, size, sound) {
      this.size = size;
      this.sound = sound;
      this.busy = false;
      this.turn = 0;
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
        if (this.shot) this.placeShot();
      };
      this.resize();
      addEventListener("resize", this.resize);
      this.visibility = () => {
        if (document.hidden) {
          this.rig.release(false);
          this.cancel(false);
        }
        else this.scheduleIdle();
      };
      document.addEventListener("visibilitychange", this.visibility);
      this.scheduleIdle();
    }

    get dragging() { return !!this.rig.drag; }

    prepareSound(name) {
      if (!this.sound || this.upcoming?.name === name) return;
      const audio = new Audio(asset(name === "scene" ? "scene.flac" : name + ".ogg"));
      audio.preload = "auto";
      this.upcoming = {name,audio};
    }

    playSound(name, frame = 0) {
      this.audio?.pause();
      if (!this.sound) return;
      this.audioFrame = frame;
      this.prepareSound(name);
      const audio = this.audio = this.upcoming.audio;
      this.upcoming = null;
      this.interactive = name === "blast";
      audio.volume = 0.72;
      // A site can require a user gesture before audio is allowed.
      audio.play().catch(() => {});
    }

    // One source clock, including the gaps between popups. Never skip a cel
    // during a long paint or advance the actor before its matching image exists.
    timeline(frames, draw) {
      return new Promise((resolve,reject) => {
        const begin = performance.now();
        let start = begin, prev = -1, raf;
        let source, lastTime, lastAdvance;
        const finish = error => {
          if (this.finish !== finish) return;
          cancelAnimationFrame(raf);
          if (this.liveTick === tick) this.liveTick = null;
          this.finish = null;
          if (error) {
            this.audio?.pause();
            reject(error);
          }
          else resolve();
        };
        this.finish = finish;
        const tick = now => {
          if (this.finish !== finish) return;
          try {
            const audio = this.audio;
            // Use the media clock itself, including device start-up and decode
            // stalls. Seeking a non-range Ogg response can restart it at zero.
            // Muted, denied or stalled audio must never prevent a visual hit.
            if (audio && !audio.paused && !audio.ended) {
              const time = audio.currentTime;
              if (source !== audio || time !== lastTime) {
                source = audio;
                lastTime = time;
                lastAdvance = now;
              }
              const stamp = this.audioFrame*FRAME + time*1000;
              // On a cold file:// launch, metadata, decoder and audio device
              // startup may together exceed half a second. Give the first
              // packet a longer grace period; a live shot stays independent.
              const timeout = !this.interactive && time < .05 ? 2000 : 500;
              if (audio.error || now-lastAdvance > timeout) {
                audio.pause();
              } else {
                // Keep the arm responsive even when the audio device is cold.
                start = this.interactive ? Math.min(now-stamp,begin+FRAME) : now-stamp;
              }
            }
            const elapsed = Math.max(prev, Math.floor(Math.max(0,now-start)/FRAME));
            const i = Math.min(elapsed, prev+1);
            if (i >= frames) return finish();
            // A dropped refresh needn't offset the rest of the shot. Catch up
            // one cel per repaint; rebase only after a multi-frame stall.
            if (elapsed > i+2) start = now - i*FRAME;
            if (i !== prev) {
              const waiting = draw?.(i);
              if (waiting?.then) {
                const audio = this.audio;
                const resume = audio && !audio.paused;
                if (resume) audio.pause();
                waiting.then(() => {
                  if (this.finish !== finish) return;
                  const ready = performance.now();
                  start = ready - i*FRAME;
                  if (resume && this.sound && audio === this.audio) audio.play().catch(()=>{});
                  tick(ready + .001);
                },finish);
                return;
              }
              prev = i;
            }
            // A moving rig already has a refresh loop. Let it advance the
            // physics before this shot samples the wrist on the same refresh.
            if (this.live && this.rig.raf) this.liveTick = tick;
            else raf = requestAnimationFrame(tick);
          } catch (error) { finish(error); }
        };
        tick(start);
      });
    }

    cancel(resume = true) {
      this.serial++;
      this.finish?.();
      this.audio?.pause();
      this.audio = null;
      this.upcoming = null;
      this.shot?.remove();
      this.shot = null;
      this.fx?.remove();
      this.fx = null;
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
      this.rig.show(this.rig.moved ? 10 : 0);
      this.busy = this.live = this.network = this.idling = false;
      if (resume) this.scheduleIdle();
    }

    dispose() {
      this.disposed = true;
      this.cancel(false);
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

    // Idle never sets busy: an actual ad, a manual shot or a pointer grab can
    // cancel the timeline immediately. Only the current owner may re-arm it.
    async idle(full, soundtrackOffset = 0) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
      if (this.busy || this.rig.sim || this.disposed || document.hidden ||
          !this.host.isConnected || this.finish) return;
      const id = this.serial;
      this.idling = true;
      try {
        if (full && this.rig.canStand()) {
          if (soundtrackOffset) this.audioFrame = -soundtrackOffset;
          else this.playSound("chain");
          // Source 315..377, including the held poses and pause before fade.
          // The remaining 12 frames are the transition back to the seated pose.
          await this.timeline(63+12, i => {
            if (i < 63) {
              const index = fallFrames.findLastIndex(n => n <= i+315);
              if (this.rig.track !== "fall" || index !== this.rig.pose) this.rig.show(index,"fall");
            } else {
              const t = (i-62)/13;
              this.rig.show(10,"poses",{rise:t*t*(3-2*t)});
            }
          });
        } else if (!full && this.rig.canStretch() && !this.shortPull) {
          this.shortPull = true;
          await this.timeline(stretch.length, i => {
            this.rig.show(10,"poses",{gesture:stretch[i]});
          });
        } else {
          this.shortPull = false;
          await this.timeline(strain.length, i => this.rig.show(10,"poses",{strain:strain[i]}));
        }
      } finally {
        if (id === this.serial) {
          this.idling = false;
          this.rig.show(10);
          this.scheduleIdle(full ? 6800 : 9300, !full);
        }
      }
    }

    placeShot() {
      const s = this.scale*(this.rig.moved ? .78 : 1);
      this.shot.style.width = W*s+"px";
      if (!this.rig.moved) return;
      const [ox,oy,w,h] = windows[this.shotIndex];
      const left = (this.width-w*s)*((this.rig.x+250)*this.scale < this.width/2 ? .83 : .17);
      const top = (this.height-h*s)*((this.rig.y+97)*this.scale < this.height/2 ? .78 : .13);
      this.shotBox = {left,top,width:w*s,height:h*s};
      this.shot.style.left = left-ox*s+"px";
      this.shot.style.top = top-oy*s+"px";
      this.extraFall = Math.max(0,this.height-top-(H-oy)*s);
    }

    paintShot(strip, i, flame) {
      const k = strip.k, pose = strikePose(k,i);
      if (i === 0) {
        this.shotIndex = k;
        this.shot = document.createElement("canvas");
        this.shot.width = W;
        this.shot.height = H;
        this.shot.style.cssText = "position:absolute;bottom:0;left:0;pointer-events:none";
        this.placeShot();
        this.root.append(this.shot);
      }
      if (!this.rig.moved) {
        strip.paint(this.shot,i);
        this.rig.show(pose);
        return;
      }
      // Hold the last clean popup during flight. From the breakup onward,
      // restore its original moving shards, translated with the popup.
      if (i < launch[k] || i >= ash[k]) strip.paint(this.shot,i);
      if (i >= ash[k]) {
        if (i === ash[k]) this.fx.remove();
        const t = (i-ash[k])/(tracks[k].length-ash[k]-1);
        this.shot.style.transform = `translateY(${t*t*t*this.extraFall}px)`;
      }
      const f = i-launch[k];
      if (f === -4) {
        this.fx = new StickEffects(this,flame,() => this.shotBox,() => {
          this.shot.getContext("2d").clearRect(0,0,W,H);
        });
      }
      if (this.fx) {
        this.fx.pose(f+4,pose >= 11 && pose <= 13 ? pose-10 : pose);
        if (f >= 0 && i < ash[k]) this.fx.draw(flight[k][f],burns[k][f]);
      } else this.rig.show(pose);
    }

    async enter() {
      // A visible page target may interrupt the film's 56-frame seated hold.
      const id = this.serial;
      clearTimeout(this.idleTimer);
      this.rig.reset();
      this.playSound("enter");
      await this.timeline(intro, i => {
        if (i < 42) this.rig.show(i, "enter");
        if (i === 42 && id === this.serial) {
          this.rig.show(10);
          this.scheduleIdle();
          // A real slot can interrupt the seated hold. Do it outside this tick.
          if (this.onLanded) queueMicrotask(() => {
            if (id === this.serial) this.onLanded();
          });
        }
      });
    }

    async salvo(count, onScene = () => {}, first = this.turn, entrance = false) {
      this.cancel(false);
      const id = this.serial;
      this.busy = true;
      this.network = !entrance;
      try {
        if (entrance) this.rig.reset();
        // A complete take runs from frame 19 through 377 on one audio device
        // start. Independently triggered shots still get their own cues.
        let continuous = entrance && first === 0 && count === 3 && this.sound;
        let length = entrance ? intro : 0;
        const scenes = Array.from({length:count}, (_,j) => {
          const strip = new Strip((first+j)%3);
          strip.start = length;
          length += intervals[strip.k];
          return strip;
        });
        if (!entrance) this.prepareSound(`strike${scenes[0].k}`);
        // Warm all source strips before the first visible cel. The original
        // frame cadence is unchanged; decoder stalls are removed.
        const flameReady = this.rig.moved ? fireSheet() : Promise.resolve(null);
        const stripsReady = Promise.all(scenes.map(strip => strip.prime()));
        const [flame] = await Promise.all([flameReady, stripsReady]);
        if (id !== this.serial) return;
        let current = 0;
        await this.timeline(length, frame => {
          const strip = scenes[current], k = strip.k, i = frame-strip.start;
          if (i < 0) {
            if (frame === 0) this.playSound(continuous ? "scene" : "enter");
            if (frame < 42) this.rig.show(frame,"enter");
            if (frame === 42) this.rig.show(10);
            if (i === -12) {
              strip.prepare(0);
              if (!continuous) this.prepareSound(`strike${k}`);
            }
            return;
          }
          if (i < tracks[k].length) {
            const pending = strip.prepare(i);
            if (pending) return pending;
            if (i === 0) {
              this.turn = (k+1)%3;
              onScene(k);
              if (continuous && this.audio?.paused) continuous = false;
              if (!continuous) this.playSound(`strike${k}`,frame);
            }
            this.paintShot(strip,i,flame);
          } else if (i === tracks[k].length) {
            this.shot.remove();
            this.shot = null;
            this.fx = null;
            strip.parts.clear();
            const next = scenes[current+1];
            if (next) {
              next.prepare(0);
              if (!continuous) this.prepareSound(`strike${next.k}`);
            } else if (!continuous && k === 2 && this.rig.canStand()) this.prepareSound("chain");
          }
          if (i+1 === intervals[k]) current++;
        });
        if (id === this.serial && this.turn === 0) {
          this.busy = this.network = false;
          await this.idle(true,continuous ? length : 0);
        }
      } finally {
        if (id === this.serial) {
          this.shot?.remove();
          this.shot = null;
          this.fx?.remove();
          this.fx = null;
          this.busy = this.network = false;
          if (!this.idleTimer) this.scheduleIdle();
        }
      }
    }

    async aim(bounds, hit) {
      this.cancel(false);
      this.busy = this.live = true;
      this.rig.landingCel = this.rig.touchdown = null;
      const id = this.serial;
      try {
        await this.shoot(bounds, hit, id);
      } finally {
        if (id === this.serial) {
          this.busy = this.live = false;
          this.scheduleIdle();
        }
      }
    }

    async shoot(bounds, hit, id) {
      this.prepareSound("blast");
      const flame = await fireSheet();
      if (id !== this.serial || !bounds()) return;
      this.fx = new StickEffects(this, flame, bounds, hit);
      this.playSound("blast");
      try {
        await this.timeline(29, i => {
          if (!this.fx.pose(i, poses[i] || 0)) return this.finish?.();
          if (i >= 4) this.fx.draw(i-4);
        });
      } finally {
        if (id === this.serial) {
          this.fx.remove();
          this.fx = null;
          this.rig.show(this.rig.moved ? 10 : 0);
        }
      }
    }
  };
})();
