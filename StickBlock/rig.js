// Coordinates and joint pivots are in the original 1484 × 1080 shot.
globalThis.StickRig ??= (() => {
  const frames = globalThis.StickFrames;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ink = "#000", steel = "#333";
  const paths = new Map();
  // Ankle and head centres from the first 22 entrance drawings, in the
  // original frame. After contact the foot stays on the bottom of the view.
  const drop = [
    [304,539,209,399],[293,540,206,401],[286,544,208,405],[286,544,208,405],
    [283,543,207,409],[266,525,207,418],[280,546,208,423],[271,566,208,428],
    [245,615,209,438],[244,614,209,437],[199,640,207,442],[204,682,213,466],
    [208,676,208,478],[205,690,208,491],[204,682,210,502],[204,682,210,502],
    [204,704,210,524],[204,784,210,604],[204,866,210,686],[205,940,210,780],
    [248,1044,222,853],[248,1044,222,853]
  ];
  function path(d) {
    if (!paths.has(d)) paths.set(d, new Path2D(d));
    return paths.get(d);
  }

  // The idle cel's head is asymmetric. Keep its open centre and sloping jaw.
  const head = "M152 115C152 96 169 88 193 88C211 87 223 88 231 99" +
    "C240 110 242 132 237 146C232 160 217 169 197 169" +
    "C171 169 151 153 152 115Z" +
    "M169 113C169 106 183 104 197 104C208 103 215 105 220 116" +
    "C225 127 225 140 216 147C207 153 189 154 180 146C171 138 168 126 169 113Z";

  // A bone rotates about its proximal joint, never scales along either axis.
  function bone(ctx, p, dx, dy, angle, bow = 0, width = 18) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const x = dx * c - dy * s, y = dx * s + dy * c;
    const normal = bow / (Math.hypot(x, y) || 1);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(p.x + x / 2 - normal * y, p.y + y / 2 + normal * x, p.x + x, p.y + y);
    ctx.lineWidth = width;
    ctx.stroke();
    return {x:p.x + x, y:p.y + y};
  }

  function gesture(ctx, frame, ankle, dir) {
    const cels = globalThis.StickGestures;
    const cel = cels[frame];
    const [outline,x,y] = typeof cel === "number" ? cels[cel] : cel;
    ctx.save();
    ctx.translate(ankle.x,ankle.y);
    ctx.scale(.9*dir,.9);
    ctx.translate(-x,-y);
    ctx.fillStyle = ink;
    ctx.fill(path(outline),"evenodd");
    ctx.restore();
  }

  function movingBody(ctx,sim) {
    const {ankle,knee,hip,head:centre,shoulder,back,front,free,dir} = sim;
    const join = (a,b,bow=0,w=18) => bone(ctx,a,b.x-a.x,b.y-a.y,0,bow,w);
    ctx.lineCap = "round";
    ctx.strokeStyle = ctx.fillStyle = ink;
    join(hip,free.mid,2*dir);
    join(free.mid,free.end,-2*dir);
    join(hip,knee,-2*dir,19);
    join(knee,ankle,2*dir,19);
    join(hip,shoulder,-14*dir,19);
    join(shoulder,back.mid,2*dir);
    join(back.mid,back.end,3*dir);
    join(shoulder,front.mid,-2*dir,19);
    join(front.mid,front.end,dir,18);
    ctx.save();
    ctx.translate(centre.x,centre.y);
    ctx.rotate(sim.rotation);
    ctx.scale(dir,1);
    ctx.translate(-196,-128);
    // Keep the hollow head clear when an arm swings behind it.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fill(path(head));
    ctx.globalCompositeOperation = "source-over";
    ctx.fill(path(head),"evenodd");
    ctx.restore();
  }

  function skeleton(ctx, pull, swing, lift) {
    ctx.lineCap = "round";
    ctx.strokeStyle = ctx.fillStyle = ink;
    // Work backwards from the shackled ankle through the knee to the hips.
    const knee = bone(ctx, {x:250,y:275}, -9, -63, -.58*pull + .16*swing, 2, 19);
    const hip = bone(ctx, knee, -94, 65, .24*pull + .18*lift, 2, 19);
    const freeKnee = bone(ctx, hip, 78, -51, -.48*pull + .12*swing, 2);
    bone(ctx, freeKnee, -1, 54, .66*pull + .44*swing, -2, 18);
    const lean = -.36*pull - .18*swing + .12*lift;
    const shoulder = bone(ctx, hip, 24, -115, lean, -16, 18);
    const backElbow = bone(ctx, shoulder, 41, 28, .58*pull + .34*swing, -5, 19);
    bone(ctx, backElbow, 29, 20, .85*pull + .56*swing, 1, 19);
    const elbow = bone(ctx, shoulder, 17, 38, 1.05*pull + .3*swing, 2, 20);
    bone(ctx, elbow, 33, 36, 1.38*pull + .62*swing, 4, 19);
    ctx.save();
    ctx.translate(shoulder.x, shoulder.y);
    ctx.rotate(lean + .14*swing - .15*lift);
    ctx.translate(-171, -162);
    ctx.fill(path(head), "evenodd");
    ctx.restore();
  }

  // The supplied shot fades out while the figure is still on the ground.
  // Rotate the torso back over the hips and fold the knees for the return to cel 10.
  function sitUp(ctx, t) {
    const p = (x, y, tx, ty) => ({x:lerp(x,tx,t), y:lerp(y,ty,t)});
    const hip = p(122,278,147,277), knee = p(193,226,241,212);
    const cuff = p(215,275,250,275), near = p(155,218,225,226);
    ctx.lineCap = "round";
    ctx.strokeStyle = ctx.fillStyle = ink;
    const join = (a,b,bow=0) => bone(ctx,a,b.x-a.x,b.y-a.y,0,bow,19);
    join(cuff,knee,2);
    join(knee,hip,2);
    join(hip,near,2);
    join(near,p(176,280,224,280),-2);
    const angle = lerp(-2.56,-1.365,t);
    const shoulder = bone(ctx,hip,lerp(69,117,t),0,angle,-16*t);
    // The back arm braces against the ground before both hands settle on the knees.
    const brace = p(55,257,188,200);
    join(shoulder,brace);
    join(brace,p(75,280,221,236),4);
    const elbow = p(105,256,212,190);
    join(shoulder,elbow,-4);
    join(elbow,p(135,271,241,210));
    ctx.save();
    ctx.translate(shoulder.x,shoulder.y);
    ctx.rotate(t-1);
    ctx.translate(-171,-162);
    ctx.fill(path(head),"evenodd");
    ctx.restore();
    return cuff.x;
  }

  // The raised arm crosses the head in source frame 206. Keep the shoulder
  // and seated silhouette, then turn the two arm segments toward the target.
  const firingBody = "M154 177Q154 228 157 260Q157 288 170 281L216 245" +
    "L215 280Q215 292 232 287L234 239Q236 232 243 235L244 266L263 266" +
    "Q264 213 247 214L234 218Q198 201 177 181L170 174Z" +
    "M173 203Q186 218 207 224L172 254Z";
  const firingHead = "M154 183C132 182 122 161 122 137C121 108 134 93 162 93" +
    "C190 93 211 111 211 138C206 157 187 183 154 183Z";
  const firingWindow = "M155 111C173 109 194 123 194 134C184 156 173 167 158 166" +
    "C145 166 138 149 138 133C139 119 143 111 155 111Z";
  function firePose(ctx, angle) {
    ctx.fill(path(firingBody), "evenodd");
    ctx.fill(path(firingHead+firingWindow), "evenodd");
    ctx.save();
    ctx.clip(path("M-100 -100H600V500H-100Z"+firingWindow), "evenodd");
    ctx.lineCap = "round";
    ctx.strokeStyle = ink;
    const elbow = bone(ctx, {x:169,y:179}, 65,0,angle+.035, 1,19);
    bone(ctx, elbow, 64,0,angle-.035, 1,18);
    ctx.restore();
  }

  function sphere(ctx, x, y) {
    const light = ctx.createRadialGradient(x+8, y-14, 0, x+8, y-14, 27);
    light.addColorStop(0, "#eee");
    light.addColorStop(.38, "#929292");
    light.addColorStop(.76, "#373737");
    light.addColorStop(1, ink);
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(x, y, 38, 0, Math.PI*2);
    ctx.fill();
  }

  function link(ctx, prev, next, i) {
    const vx = next.x-prev.x, vy = next.y-prev.y;
    ctx.save();
    ctx.translate(prev.x + vx/2, prev.y + vy/2);
    ctx.rotate(Math.atan2(vy,vx));
    ctx.beginPath();
    const w = Math.hypot(vx,vy) + 6, h = i%2 ? 11 : 8;
    ctx.roundRect(-w/2, -h/2, w, h, 4);
    ctx.stroke();
    ctx.restore();
  }

  function movingHardware(ctx,{links,ankle,ball}) {
    ctx.strokeStyle = ctx.fillStyle = steel;
    ctx.lineWidth = 3.1;
    for (let i=1;i<links.length;i++) link(ctx,links[i-1],links[i],i);
    ctx.beginPath();
    ctx.roundRect(ankle.x-13,ankle.y-13,26,26,2);
    ctx.fill();
    sphere(ctx,ball.x,ball.y);
    const angle = Math.atan2(links[6].y-ball.y,links[6].x-ball.x);
    ctx.beginPath();
    ctx.arc(ball.x+32*Math.cos(angle),ball.y+32*Math.sin(angle),5,0,Math.PI*2);
    ctx.stroke();
  }

  function hardware(ctx, cuff, ball, floor, tension = 0) {
    const dx = ball.x - cuff, dy = ball.y - 275;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    const a = {x:cuff + 10*ux, y:275 + 10*uy};
    const b = {x:ball.x - 32*ux + 9*uy, y:ball.y - 32*uy + 9*ux};
    const slack = Math.sqrt(Math.max(0, 206*206 - d*d));
    // Reproduce the small kinks in the grounded chain, straightening under tension.
    const kinks = [0, 1, -1, -3, 0, 0, 1, 0];
    let prev = a;
    ctx.strokeStyle = steel;
    ctx.lineWidth = 3.1;
    for (let i = 1; i <= 7; i++) {
      const t = i / 7, bend = Math.sin(Math.PI * t);
      const sag = (slack * .44 * (1-tension) - 6*tension) * bend;
      const y = lerp(a.y, b.y, t) + sag;
      const next = i === 7 ? b : {x:lerp(a.x, b.x, t) - uy*sag*.68 + Math.sin(2*Math.PI*t)*Math.max(0,y-floor)*.6,
        y:Math.min(floor, y) + kinks[i]*Math.min(1, slack/40)};
      link(ctx,prev,next,i);
      prev = next;
    }
    ctx.fillStyle = steel;
    ctx.beginPath();
    ctx.roundRect(cuff-13, 262, 26, 26, 2);
    ctx.fill();
    sphere(ctx, ball.x, ball.y);
    ctx.beginPath();
    ctx.arc(b.x, b.y, 5, 0, Math.PI*2);
    ctx.stroke();
  }

  // Keep CSS units and the backing store in sync, including fractional zoom.
  function surface(canvas, x, y, width, height, scale) {
    const pixel = devicePixelRatio || 1;
    const k = scale * pixel;
    const w = Math.ceil(width*k), h = Math.ceil(height*k);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    Object.assign(canvas.style, {left:x*scale+"px", top:y*scale+"px",
      width:w/pixel+"px", height:h/pixel+"px"});
    const ctx = canvas.getContext("2d");
    ctx.resetTransform();
    ctx.clearRect(0,0,w,h);
    ctx.setTransform(k,0,0,k,0,0);
    return ctx;
  }

  return class StickRig {
    constructor(player) {
      this.player = player;
      this.canvas = player.body;
      this.handle = document.createElement("div");
      this.handle.title = "按住铁球拖动，甩动后松手";
      this.handle.style.cssText = "position:absolute;pointer-events:auto;touch-action:none;" +
        "clip-path:circle(50%);cursor:grab;user-select:none;z-index:2";
      player.root.append(this.handle);
      for (const type of ["pointerdown","pointermove","pointerup","pointercancel",
        "lostpointercapture","click","dblclick","mousedown","mouseup","dragstart"]) {
        this.handle.addEventListener(type, this);
      }
      this.blur = () => this.release(false);
      addEventListener("blur", this.blur);
      this.pose = 10;
      this.track = "poses";
    }

    resize(width, height, s) {
      if (!(s > 0)) return;
      const w = width/s, h = height/s;
      if (!this.moved) {
        this.x = 0;
        this.y = h - 288;
        this.ball = {x:449, y:h-39};
      } else if (this.sim) {
        if (w!==this.w || h!==this.h) this.sim.resize(w,h);
        if (this.drag) this.drag.rect = this.player.host.getBoundingClientRect();
      } else if (w !== this.w || h !== this.h) {
        const gap = Math.abs(this.ball.x-this.x-250);
        this.ball = {x:clamp(this.ball.x*w/this.w,38,w-38),y:h-39};
        if (this.ball.x<260 || this.ball.x>w-260) this.left = this.ball.x<260;
        const room = this.left ? w-this.ball.x : this.ball.x;
        this.x = this.ball.x-250+(this.left ? 1 : -1)*Math.min(room-195,gap);
        this.y = h-288;
      }
      this.w = w;
      this.h = h;
      this.s = s;
      this.draw();
    }

    reset() {
      this.stop();
      this.left = this.moved = false;
      this.show(10);
      this.resize(this.player.width, this.player.height, this.player.scale);
    }

    show(index, track = "poses", motion = null) {
      this.pose = index;
      this.track = track;
      this.motion = motion;
      this.angle = null;
      this.aim = null;
      this.draw();
    }

    // The film needs space for the full standing height and the backward tumble.
    // Near an edge or with the chain vertical use the seated pull instead.
    canStand() {
      return !this.sim && this.y >= -.01 && (this.left ? this.x+500 <= this.w+.01 : this.x >= -.01) &&
        Math.abs(Math.abs(this.ball.x-this.x-250)-199) < .1 &&
        Math.abs(this.ball.y-this.y-249) <= 1.01;
    }

    canStretch() {
      const ankle = this.x+250;
      return !this.sim && (this.left ? this.w-ankle : ankle) >= 190 &&
        Math.abs(this.ball.x-ankle) >= 70;
    }

    pickup(ball,now) {
      const cel = this.track === "enter" && drop[this.pose];
      const base = this.h-1080;
      const head = cel ? {x:cel[2],y:base+cel[3]} : null;
      const ankle = cel ? {x:cel[0],y:base+cel[1]} : {x:this.x+250,y:this.y+275};
      if (this.track === "fall" || this.motion?.rise != null) {
        // The original chain shifts as the figure falls backward.
        const gap = this.track === "fall" ? (this.pose<5 ? 193 : 203) : lerp(203,199,this.motion.rise);
        ankle.x = ball.x + (this.left ? 1 : -1)*gap;
      }
      return new StickMotion(this.w,this.h,ball,ankle,this.left,now,head);
    }

    pointAt(box, frame, firing = false) {
      if (this.sim) {
        // Turn the shoulder from its current hanging pose over the wind-up.
        // A direct interpolation between opposite hand positions crosses the
        // shoulder and flips the elbow. Interpolate direction and reach instead.
        let swing = this.aim?.swing;
        if (!swing && frame < 3) {
          const {shoulder,front} = this.sim.renderState();
          const x = front.end.x-shoulder.x, y = front.end.y-shoulder.y;
          const target = Math.atan2((box.y+box.h/2)/this.s-shoulder.y,(box.x+box.w/2)/this.s-shoulder.x);
          swing = {start:this.sim.time,angle:Math.atan2(y,x),reach:Math.hypot(x,y),target};
        }
        if (firing) swing = null;
        if (frame === 13) swing = {recoil:this.sim.time};
        this.aim = {box,frame,swing};
        this.draw();
        return this.hand;
      }
      this.aim = {box,frame};
      const dir = this.left ? -1 : 1;
      const shoulder = this.x+250-dir*81;
      const dx = ((box.x+box.w/2)/this.s - shoulder)*dir;
      const dy = (box.y+box.h/2)/this.s - this.y-179;
      let angle = dx || dy ? Math.atan2(dy,dx) : -.68;
      // Use the traced poses themselves where the original shot already aims
      // correctly, including its changing shoulder, head and wrist positions.
      if (Math.abs(angle - Math.atan2(-518.5,653.5)) < .045) {
        this.show(frame === 13 ? 4 : frame === 14 ? 5 : Math.min(frame,3));
        this.aim = {box,frame};
        return {x:(this.x+250+dir*15)*this.s, y:(this.y+99)*this.s};
      }
      // The first two frames are the windup and the last two are the recoil.
      const windup = [0, .60, .30][frame] ?? 0;
      const recoil = frame === 13 ? .22 : frame === 14 ? .52 : 0;
      angle += (dx<0 ? -1 : 1) * (windup+recoil);
      this.angle = angle;
      this.motion = null;
      this.pose = 3;
      this.track = "poses";
      this.draw();
      return {x:(shoulder+dir*129*Math.cos(this.angle))*this.s,
        y:(this.y+179+129*Math.sin(this.angle))*this.s};
    }

    plan(shoulder = this.sim.shoulder) {
      if (!this.aim) return null;
      const {box,frame,swing} = this.aim;
      const {dir,time} = this.sim;
      const dx = (box.x+box.w/2)/this.s-shoulder.x;
      const dy = (box.y+box.h/2)/this.s-shoulder.y;
      // Bend the elbow for a nearby target, rather than reaching through it.
      let angle = Math.atan2(dy,dx), reach = clamp(Math.hypot(dx,dy)*.8,10,129);
      if (swing?.start != null) {
        const t = clamp((time-swing.start)/115,0,1), k = t*t*(3-2*t);
        const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));
        angle = swing.angle+k*(wrap(swing.target-swing.angle)+wrap(angle-swing.target));
        reach = lerp(swing.reach,reach,k);
      } else if (swing?.recoil != null) {
        angle += (Math.sign(dx)||dir)*.52*clamp((time-swing.recoil)/78,0,1);
      }
      return {x:Math.cos(angle),y:Math.sin(angle),reach,weight:1};
    }

    fire() {
      const plan = this.sim?.plan;
      if (plan) this.sim.recoil(plan.x,plan.y);
    }

    drawMoving() {
      const sim = this.sim;
      this.left = sim.dir<0;
      sim.aim(this.plan());
      // Aim again from the interpolated shoulder, keeping the same clock for
      // the moving weight, the body and the wrist that launches the flame.
      const view = sim.renderState();
      if (this.aim) sim.aim(this.plan(view.shoulder),view);
      const {ankle,ball} = view;
      this.ball = ball;
      this.x = ankle.x-250;
      this.y = ankle.y-275;
      this.hand = {x:view.front.end.x*this.s,y:view.front.end.y*this.s};
      // Fixed backing size avoids reallocating a canvas on every swing.
      // Max ankle to fingertip: 142 (leg) + 118 (torso) + 129 (arm).
      const ctx = surface(this.canvas,ankle.x-414,ankle.y-414,828,828,this.s);
      ctx.translate(414-ankle.x,414-ankle.y);
      if (this.landingCel) gesture(ctx,this.landingCel,ankle,sim.dir);
      else movingBody(ctx,view);
      movingHardware(ctx,view);
      this.positionHandle(ball.x,ball.y);
    }

    draw() {
      if (!this.s) return;
      if (this.sim) return this.drawMoving();
      const cel = frames[this.track][this.pose];
      const entering = this.track === "enter", linked = this.track === "poses";
      const ox = this.x, oy = this.y - (entering ? 448 : 0);
      const mirror = this.left && !entering;
      let bx = linked ? this.ball.x - ox : cel[2];
      let by = linked ? this.ball.y - oy : cel[3];
      if (linked && mirror) bx = 500-bx;
      const pad = this.moved || this.motion?.gesture ? 100 : 4;
      const h = entering ? 736 : this.moved ? 424 : 288;
      const ctx = surface(this.canvas, ox-pad, oy-pad, 496+2*pad, h+2*pad, this.s);
      ctx.translate(pad, pad);
      if (mirror) {
        ctx.translate(500,0);
        ctx.scale(-1,1);
      }
      ctx.fillStyle = ink;
      let cuff = cel[1], tension = 0;
      if (this.angle != null) {
        firePose(ctx, this.angle);
      } else if (this.motion?.rise != null) {
        const t = this.motion.rise;
        cuff = sitUp(ctx,t);
        bx = lerp(418,bx,t);
        by = lerp(254,by,t);
      } else if (this.motion?.strain) {
        tension = this.motion.strain;
        const pull = tension * clamp((oy+88)/62,.12,.85);
        // Keep the anchor immutable so repeated pulls cannot drift away from it.
        const shift = 12*pull;
        ctx.save();
        ctx.translate(-shift,0);
        skeleton(ctx,pull*.56,-pull*.28,.04*pull);
        ctx.restore();
        cuff -= shift;
        bx -= shift*.8;
        by += 2*tension;
      } else if (this.motion?.gesture) {
        gesture(ctx,this.motion.gesture,{x:cuff,y:275},1);
      } else ctx.fill(path(cel[0]), "evenodd");
      if (linked && !this.motion && Math.abs(bx-449)<.1 && Math.abs(by-249)<.1) {
        ctx.fillStyle = steel;
        ctx.fill(path(cel[2]), "evenodd");
        sphere(ctx, bx, by);
      } else if (linked) {
        hardware(ctx, cuff, {x:bx, y:by}, Math.min(Math.max(281, by+22), this.h - oy - 7), tension);
      } else {
        ctx.fillStyle = steel;
        ctx.fill(path(cel[1]), "evenodd");
        sphere(ctx, bx, by);
      }
      if (mirror) bx = 500-bx;
      this.positionHandle(ox+bx,oy+by);
    }

    positionHandle(x,y) {
      this.visibleBall = {x,y};
      const r = Math.max(8, 38*this.s);
      Object.assign(this.handle.style, {left:x*this.s-r+"px", top:y*this.s-r+"px",
        width:2*r+"px", height:2*r+"px"});
    }

    handleEvent(e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (e.type === "pointerdown" && e.isPrimary && e.button === 0 && !this.drag) {
        const ball = this.visibleBall;
        const rect = this.player.host.getBoundingClientRect();
        const now = performance.now();
        const sim = this.sim || this.pickup(ball,now);
        if (!this.player.live) this.player.cancel(false);
        this.handle.setPointerCapture(e.pointerId);
        this.handle.style.cursor = "grabbing";
        this.drag = {id:e.pointerId, rect, dx:(e.clientX-rect.left)/this.s-ball.x,
          dy:(e.clientY-rect.top)/this.s-ball.y};
        if (this.sim) sim.grab(now);
        this.sim = sim;
        this.landingCel = this.touchdown = null;
        this.moved = true;
        this.draw();
        this.move(e);
      } else if (this.drag && this.drag.id === e.pointerId) {
        if (e.type === "pointermove") this.move(e);
        if (e.type === "pointerup" || e.type === "pointercancel" || e.type === "lostpointercapture") {
          if (e.type === "pointerup") this.move(e);
          this.release(e.type==="pointerup");
        }
      }
    }

    move(e) {
      const d = this.drag;
      const x = (e.clientX-d.rect.left)/this.s-d.dx;
      const y = (e.clientY-d.rect.top)/this.s-d.dy;
      // Coalesce pointer events; performance.now() in an event can run ahead
      // of this refresh's timestamp and otherwise cause a repeated drawing.
      d.next = {x,y};
      if (!this.raf) this.raf = requestAnimationFrame(t => this.animate(t));
    }

    animate(now) {
      this.raf = null;
      const sim = this.sim;
      if (!sim) return;
      if (!sim.done) sim.advance(now,this.drag?.next);
      if (this.player.live || this.drag) {
        sim.landed = false;
        this.touchdown = this.landingCel = null;
      } else if (sim.landed) {
        sim.landed = false;
        this.touchdown = now;
      }
      if (this.touchdown!=null) {
        const i = Math.floor((now-this.touchdown)*24/1001);
        this.landingCel = i<15 ? 1323+i : i<21 ? 1259-(i-15) : null;
        if (!this.landingCel) this.touchdown = null;
      }
      if (sim.done && !this.landingCel && !this.player.live) {
        this.ball = {x:sim.ball.x,y:sim.ball.y};
        this.x = sim.ankle.x-250;
        this.y = sim.ankle.y-275;
        this.left = sim.dir<0;
        this.sim = null;
        this.show(10);
        this.player.released();
        return;
      }
      this.raf = requestAnimationFrame(t=>this.animate(t));
      const tick = this.player.liveTick;
      const previousHand = this.hand;
      this.player.liveTick = null;
      tick?.(now);
      // On a new film cel pointAt/show already drew this frame. Between
      // cels keep the physics running at the display's native refresh rate.
      if (this.hand === previousHand) this.draw();
    }

    release(throwing = true) {
      if (!this.drag) return;
      const {id,next} = this.drag;
      this.drag = null;
      if (this.handle.hasPointerCapture(id)) this.handle.releasePointerCapture(id);
      this.handle.style.cursor = "grab";
      this.sim.release(performance.now(),throwing,next);
      if (!this.raf) this.raf = requestAnimationFrame(t => this.animate(t));
      this.player.released();
    }

    stop() {
      this.release(false);
      cancelAnimationFrame(this.raf);
      this.raf = this.sim = this.touchdown = this.landingCel = null;
    }

    dispose() {
      this.stop();
      removeEventListener("blur", this.blur);
    }
  };
})();
