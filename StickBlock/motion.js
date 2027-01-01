// All lengths are measured in the same 1484 x 1080 space as the film cels.
// A damped spring connects the pointer to the weight. The chain can pull
// but cannot push. All particles retain their velocity when grabbed again.
globalThis.StickMotion ??= (() => {
  const dt = 1/120, gravity = 2850, chain = 206;
  const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
  const body = (x,y,r,m) => ({x,y,r,m,vx:0,vy:0});
  const length = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const mix = (a,b,k) => a+(b-a)*k;
  const torso = Math.hypot(49,149);
  const seat = (p,x,y) => {
    p.x = x; p.y = y;
    p.vx = p.vy = 0;
  };

  function constrain(a,b,lo,hi) {
    const dx = b.x-a.x, dy = b.y-a.y, d = Math.hypot(dx,dy);
    if (d >= lo && d <= hi) return;
    const k = (d-clamp(d,lo,hi))/(a.m+b.m);
    const x = d ? k*dx/d : k, y = d ? k*dy/d : 0;
    a.x += x*a.m;
    a.y += y*a.m;
    b.x -= x*b.m;
    b.y -= y*b.m;
  }

  function limit(p,w,h) {
    p.x = clamp(p.x,p.r,w-p.r);
    p.y = clamp(p.y,p.r,h-p.r);
  }

  // A critically damped drive lets the actor brace before ground contact.
  function brace(p,x,y,power) {
    p.vx += ((x-p.x)*290 - 30*p.vx)*dt*power;
    p.vy += ((y-p.y)*290 - 30*p.vy-gravity)*dt*power;
  }

  // Solve the two circles at a hinge. Its bend side is selected by inertia,
  // or explicitly for the cuffed knee. Neither segment stretches to reach.
  function hinge(root,mid,end,upper,lower,side,w=Infinity,h=Infinity) {
    const d = length(root,end) || .001;
    const x = (end.x-root.x)/d, y = (end.y-root.y)/d;
    const along = (upper*upper-lower*lower+d*d)/(2*d);
    const bend = side*Math.sqrt(Math.max(0,upper*upper-along*along));
    mid.x = root.x+along*x-bend*y;
    mid.y = root.y+along*y+bend*x;
    // At a wall, fold the joint toward the available side of its hinge.
    if (mid.x<10 || mid.y<10 || mid.x>w-10 || mid.y>h-10) {
      const bx = mid.x+2*bend*y, by = mid.y-2*bend*x;
      if (Math.min(bx,w-bx,by,h-by)>Math.min(mid.x,w-mid.x,mid.y,h-mid.y)) {
        mid.x = bx;
        mid.y = by;
      }
    }
  }

  // Two freely moving masses per limb. Positional impulses transmit changes
  // in root velocity to the elbow/knee, then to the hand/foot.
  class Limb {
    constructor(root,upper,lower,dir,x,y,bend,spread) {
      this.root = root;
      this.upper = upper;
      this.lower = lower;
      this.bend = bend;
      this.spread = spread;
      this.mid = body(0,0,10,1);
      this.end = body(0,0,10,1.3);
      this.rest = {x,y};
      this.reset(dir);
    }

    reset(dir) {
      const {root,mid,end,rest,upper,lower,bend} = this;
      this.side = bend*dir;
      seat(end,root.x+rest.x*dir,root.y+rest.y);
      hinge(root,mid,end,upper,lower,this.side);
      mid.vx = mid.vy = 0;
    }

    step(w,h,dir,stand,plan) {
      const {root,mid,end,rest,upper,lower} = this;
      const base = {x:root.x,y:root.y,m:0};
      for (const p of [mid,end]) {
        p.oldX = p.x; p.oldY = p.y;
        if (p===end) {
          brace(p,base.x+rest.x*dir,base.y+rest.y,stand);
          // A little muscle tone keeps the loose arms apart on either side
          // of the head while the rest of the skeleton hangs from the ankle.
          p.vx += (base.x+this.spread*dir-p.x)*22*(1-stand)*dt;
        }
        p.vx *= .973;
        p.vy = p.vy*.973+gravity*dt;
        p.x += p.vx*dt;
        p.y += p.vy*dt;
      }
      const max = upper+lower, min = Math.abs(upper-lower)+8;
      for (let i=0;i<5;i++) {
        constrain(base,mid,upper,upper);
        constrain(mid,end,lower,lower);
        limit(end,w,h);
        limit(mid,w,h);
        constrain(base,end,min,max-.12);
      }
      if (plan) {
        const reach = plan.reach ?? max;
        end.x = mix(end.x,base.x+reach*plan.x,plan.weight);
        end.y = mix(end.y,base.y+reach*plan.y,plan.weight);
        constrain(base,end,min,max);
      }
      const cross = (end.x-base.x)*(mid.y-base.y)-(end.y-base.y)*(mid.x-base.x);
      const desired = Math.sign(cross)||this.side;
      // A nearly straight limb has no stable bend sign. Keep the side chosen
      // by the previous step so an elbow or knee cannot flip between frames.
      if (!plan && desired*this.side < 0 && Math.abs(cross)>upper*lower*.16) this.side = desired;
      // limit(mid) already applies contact forces. Reflecting a folded joint
      // across the whole limb at the window edge creates a one-frame pop.
      hinge(base,mid,end,upper,lower,this.side);
      for (const p of [mid,end]) {
        p.vx = clamp((p.x-p.oldX)/dt,-1950,1950);
        p.vy = clamp((p.y-p.oldY)/dt,-1950,1950);
      }
    }
  }

  return class StickMotion {
    constructor(w,h,ball,ankle,left,now,head) {
      this.w = w;
      this.h = h;
      this.time = now;
      this.dir = left ? -1 : 1;
      // The last tumble cels crop the bottom four pixels of the sphere.
      // Recover the contact radius over a few ticks without moving the handle.
      this.ball = body(ball.x,ball.y,Math.min(38,h-ball.y),.25);
      this.ankle = body(ankle.x,ankle.y,13,1);
      this.hip = body(ankle.x-this.dir*103,ankle.y+2,10,.72);
      this.head = body(ankle.x-this.dir*54,ankle.y-147,46,1);
      this.knee = body(0,0,10,.78);
      this.kneeSide = -this.dir;
      this.particles = [this.ball,this.ankle,this.hip,this.head,this.knee];
      this.shoulder = {};
      this.pointer = {x:ball.x,y:ball.y};
      this.held = true;
      this.remainder = this.quiet = this.grounded = 0;
      this.renderAlpha = 1;
      this.lift = h-13-ankle.y;
      this.air = clamp((this.lift-24)/245,0,1);
      if (head) {
        // The first airborne cels have a folded leg and a vertical torso.
        // Rebuild the hip between their measured head and shackle anchors.
        seat(this.head,head.x,head.y);
        const leg = clamp(length(this.head,this.ankle)-torso+5,103,105+37*this.air);
        hinge(this.head,this.hip,this.ankle,torso,leg,this.dir,w,h);
      }
      hinge(this.hip,this.knee,this.ankle,114,64,-this.dir);
      // Only on pickup, resolve any differences between the drawing and
      // physical bone lengths on the figure's side of the chain.
      const inverseMass = this.ball.m;
      this.ball.m = 0;
      this.solve();
      this.ball.m = inverseMass;
      this.front = new Limb(this.shoulder,65,64,this.dir,70,48,-1,158);
      this.back = new Limb(this.shoulder,42,49,this.dir,50,74,1,-183);
      this.free = new Limb(this.hip,93,54,this.dir,77,2,-1,200);
      this.limbs = [this.front,this.back,this.free];
      this.links = Array.from({length:9},(_,i)=>body(mix(this.ankle.x,ball.x,i/8),
        mix(this.ankle.y,ball.y,i/8),6,i===0 || i===8 ? 0 : 1));
      this.planted = this.lift < 1;
      // The skeleton topology is fixed. Reuse both samples and projected points
      // so dragging doesn't allocate a new set of objects on every refresh.
      this.samples = [];
      const sample = p => {
        const out = {x:p.x,y:p.y};
        this.samples.push({p,out,x:p.x,y:p.y});
        return out;
      };
      const limb = l => ({mid:sample(l.mid),end:sample(l.end)});
      this.view = {ball:sample(this.ball),ankle:sample(this.ankle),knee:sample(this.knee),
        hip:sample(this.hip),head:sample(this.head),shoulder:sample(this.shoulder),
        links:this.links.map(sample),front:limb(this.front),back:limb(this.back),free:limb(this.free)};
    }

    grab(now) {
      this.held = true;
      this.pointer = {x:this.ball.x,y:this.ball.y};
      this.captureRenderState();
      this.renderAlpha = 1;
      this.recovery = null;
      this.done = this.landed = false;
      this.time = now;
      this.quiet = this.grounded = this.remainder = 0;
      this.planted = this.ankle.y >= this.h-14;
    }

    release(now,throwing,pointer) {
      this.advance(now,pointer);
      this.held = false;
      const b = this.ball;
      if (!throwing) b.vx = b.vy = 0;
      this.quiet = this.grounded = 0;
    }

    recoil(x,y) {
      // Equal and opposite to the actual shot, even while hanging upside down.
      this.head.vx -= 280*x;
      this.head.vy -= 280*y;
      this.hip.vx -= 135*x;
      this.hip.vy -= 135*y;
      this.quiet = 0;
    }

    joints() {
      const {hip,head,shoulder,dir} = this;
      // Rigid spine: shoulder offset (24,-115) in the seated movie pose.
      const angle = Math.atan2(head.y-hip.y,head.x-hip.x)-Math.atan2(-149,49*dir);
      this.rotation = angle;
      shoulder.x = hip.x+24*dir*Math.cos(angle)+115*Math.sin(angle);
      shoulder.y = hip.y+24*dir*Math.sin(angle)-115*Math.cos(angle);
    }

    // Sampled at render time as well as during the physics ticks: the first
    // flame pixel must leave the wrist drawn in this very same refresh.
    aim(plan, pose = this) {
      if (pose === this) this.plan = plan;
      if (plan?.weight===1) {
        const {shoulder,front} = pose;
        const {upper,lower,side} = this.front;
        const reach = plan.reach ?? upper+lower;
        seat(front.end,shoulder.x+reach*plan.x,shoulder.y+reach*plan.y);
        hinge(shoulder,front.mid,front.end,upper,lower,side);
        front.mid.vx = front.mid.vy = 0;
      }
    }

    resize(w,h) {
      for (const p of [...this.particles,...this.links,...this.limbs.flatMap(l=>[l.mid,l.end])]) {
        p.x = p.x/this.w*w;
        p.y = h-p.r-(this.h-p.r-p.y)/this.h*h;
      }
      this.w = w;
      this.h = h;
      this.pointer.x = clamp(this.pointer.x,38,w-38);
      this.pointer.y = clamp(this.pointer.y,38,h-38);
      this.done = false;
      this.recovery = null;
      this.solve();
      this.planted = false;
      this.chain();
      this.captureRenderState();
      this.renderAlpha = 1;
    }

    chain() {
      // The load-bearing constraint is solved first. The lighter links can
      // swing, fold and pile up on the floor without stretching the rope.
      const {links,ball:b,ankle:a} = this;
      seat(links[0],a.x,a.y);
      seat(links[8],b.x,b.y);
      const tight = clamp((length(a,b)-188)/18,0,1);
      for (let i=1;i<8;i++) {
        const p = links[i];
        p.oldX = p.x;
        p.oldY = p.y;
        p.x = mix(p.x+p.vx*dt,mix(a.x,b.x,i/8),tight);
        p.y = mix(p.y+(p.vy+gravity*dt)*dt,mix(a.y,b.y,i/8),tight);
      }
      for (let pass=0;pass<10;pass++) {
        for (let i=1;i<=8;i++) {
          const j = pass%2 ? 9-i : i;
          constrain(links[j-1],links[j],chain/8,chain/8);
          limit(links[j],this.w,this.h);
        }
      }
      for (let i=1;i<8;i++) {
        const p = links[i];
        p.vx = clamp((p.x-p.oldX)/dt,-2400,2400)*(p.y>=this.h-7 ? .75 : .94);
        p.vy = clamp((p.y-p.oldY)/dt,-2400,2400)*.94;
      }
    }

    solve() {
      const {ball:b,ankle:a,hip,head,w,h} = this;
      const mass = a.m, weight = b.m;
      // No sustained thrust from a folded leg pinned against the floor.
      if (!this.held && this.grounded>.08) b.m *= Math.max(0,1-(this.grounded-.08)*5);
      for (let pass=0;pass<12;pass++) {
        // A planted foot resists the muscles of the torso, but is free to
        // slide when pulled directly by the heavier weight.
        a.m = .02+.98*this.air;
        constrain(hip,head,torso,torso);
        constrain(a,hip,98,105+37*this.air);
        constrain(hip,this.knee,114,114);
        constrain(this.knee,a,64,64);
        constrain(head,b,86,Infinity);
        if (this.air>.15) constrain(hip,b,60,Infinity);
        constrain(head,a,93*this.air,Infinity);
        a.m = mass;
        for (const p of this.particles) limit(p,w,h);
        constrain(b,a,53,chain);
      }
      b.m = weight;
      // Choose the bend branch before final wall and spine corrections.
      const cross = (a.x-hip.x)*(this.knee.y-hip.y)-(a.y-hip.y)*(this.knee.x-hip.x);
      const desired = Math.sign(cross)||this.kneeSide;
      if (desired*this.kneeSide < 0 && Math.abs(cross)>900) this.kneeSide = desired;
      // Both endpoints are inside a convex window. Project the lighter one
      // last, even after a one-event jump from corner to corner.
      limit(b,w,h);
      limit(a,w,h);
      const d = length(a,b);
      if (d > chain) {
        a.x = b.x+(a.x-b.x)*chain/d;
        a.y = b.y+(a.y-b.y)*chain/d;
      }
      // Project the last fraction of a pixel of spinal stretch onto the
      // hip/neck pair, preserving both the head radius and the shoulder pivot.
      const hx = head.x-hip.x, hy = head.y-hip.y;
      const ratio = torso/Math.hypot(hx,hy);
      head.x = hip.x+hx*ratio;
      head.y = hip.y+hy*ratio;
      limit(head,w,h);
      hip.x = head.x-hx*ratio;
      hip.y = head.y-hy*ratio;
      this.joints();
      // The spinal projection above can move the hip by a fraction of a
      // pixel. Project the knee after all body endpoints settle.
      hinge(hip,this.knee,a,114,64,this.kneeSide);
    }

    step() {
      const {ball:b,ankle:a,hip,head,w,h,held} = this;
      b.r = Math.min(38,b.r+.4);
      for (const p of this.particles) {
        p.oldX = p.x;
        p.oldY = p.y;
      }
      const rise = h-13-a.y;
      // As the weight comes to rest it stops supporting the leg. A dangling
      // torso on the floor must not push the ankle (and ball) across the page.
      const support = held ? 1 : clamp((h-b.y-55)/230,0,1);
      this.air = clamp((rise-24)/245,0,1)*support;
      this.lift = Math.max(this.lift,rise);
      if (rise < 210) {
        if (a.x < 165) this.dir = -1;
        else if (a.x > w-165) this.dir = 1;
        else if (Math.abs(b.x-a.x)>95) this.dir = Math.sign(b.x-a.x);
      }
      const stand = 1-this.air;
      brace(hip,a.x-103*this.dir,a.y+2,stand);
      brace(head,a.x-54*this.dir,a.y-147,stand);
      if (stand>.45) {
        // The cuffed knee is a real particle. A damped muscle target keeps
        // the grounded pose while the constraint solver carries momentum.
        const target = body(0,0,10,0);
        hinge(hip,target,a,114,64,-this.dir);
        brace(this.knee,target.x,target.y,stand*.72);
      }
      for (const p of this.particles) {
        if (p===b && held) {
          // A constant force supports the weight against gravity. The spring
          // still feels the other body's mass through the chain constraint.
          const dx = this.pointer.x-b.x, dy = this.pointer.y-b.y;
          const k = Math.min(1200,145000/Math.max(1,Math.hypot(dx,dy)));
          b.vx += (k*dx-47*b.vx)*dt;
          b.vy += (k*dy-47*b.vy-gravity)*dt;
        }
        const drag = p===b ? .997 : .986;
        p.vx *= drag;
        p.vy = p.vy*drag+gravity*dt;
        p.x += p.vx*dt;
        p.y += p.vy*dt;
      }
      const impact = a.vy;
      this.solve();
      if (this.planted && (Math.abs(a.x-a.oldX)>.01 || a.y<h-14)) this.planted = false;
      for (const p of this.particles) {
        // Convert positional constraint impulses back into velocities.
        const vx = (p.x-p.oldX)/dt, vy = (p.y-p.oldY)/dt;
        const side = (p.x<=p.r && p.vx<0) || (p.x>=w-p.r && p.vx>0);
        const floor = p.y>=h-p.r-.05;
        const vertical = (floor && p.vy>0) || (p.y<=p.r && p.vy<0);
        p.vx = clamp(side ? -.38*p.vx : vx,-2400,2400);
        const bounce = Math.abs(p.vy)<135 ? 0 : -(p===b ? .33 : .15)*p.vy;
        p.vy = clamp(vertical ? bounce : vy,-2400,2400);
        if (floor) {
          p.vx *= p===b ? .935 : .84;
          if (Math.abs(p.vx)<3) p.vx = 0;
        }
      }
      for (const l of this.limbs) l.step(w,h,this.dir,stand,l===this.front ? this.plan : null);
      this.chain();
      if (!held && a.y>=h-14 && impact>250 && this.lift>140) {
        this.landed = true;
        this.lift = 0;
      }
      if (!held && b.y>=h-39 && Math.abs(b.vy)<15) this.grounded += dt;
      else this.grounded = 0;
      if (this.grounded && Math.abs(b.vx)<32 &&
          ((a.y>=h-96 && Math.abs(a.vy)<50 && Math.abs(a.vx)<65) || this.grounded>.65)) this.quiet += dt;
      else this.quiet = 0;
    }

    captureRenderState() {
      for (const s of this.samples) {
        s.x = s.p.x;
        s.y = s.p.y;
      }
    }

    // Interpolate the complete visible skeleton between fixed physics ticks.
    // The returned view is ephemeral; forces and constraints continue to use
    // the authoritative particles above.
    renderState() {
      const {view,renderAlpha} = this;
      for (const s of this.samples) {
        s.out.x = mix(s.x,s.p.x,renderAlpha);
        s.out.y = mix(s.y,s.p.y,renderAlpha);
      }
      view.dir = this.dir;
      view.rotation = Math.atan2(view.head.y-view.hip.y,view.head.x-view.hip.x) -
        Math.atan2(-149,49*this.dir);
      return view;
    }

    advance(now,pointer) {
      const b = this.ball;
      if (pointer) {
        this.pointer.x = clamp(pointer.x,38,this.w-38);
        this.pointer.y = clamp(pointer.y,38,this.h-38);
      }
      this.remainder += clamp((now-this.time)/1000,0,.09);
      this.time = Math.max(this.time,now);
      const count = Math.floor(this.remainder/dt);
      this.remainder -= count*dt;
      if (!this.recovery) {
        for (let i=1;i<=count;i++) {
          if (i===count) this.captureRenderState();
          this.step();
        }
        this.renderAlpha = clamp(this.remainder/dt,0,1);
      }
      // Once both bodies have stopped, fold back into the film's sitting
      // pose next to the weight. Keep the rope short throughout the move.
      if (this.quiet>.09 && !this.recovery) {
        const a = this.ankle;
        // Preserve a planted foot when the pointer only slackened the chain.
        // The seated figure needs less room than the film's full backward fall.
        const dir = b.x<260 ? -1 : b.x>this.w-260 ? 1 : a.x>b.x ? -1 : 1;
        const room = dir>0 ? b.x : this.w-b.x;
        const gap = this.planted ? Math.abs(a.x-b.x) : 199;
        const restX = b.x-dir*clamp(gap,65,Math.min(199,room-195));
        this.dir = dir;
        this.recovery = {start:now,x:a.x,y:a.y,restX,hipX:this.hip.x-a.x,hipY:this.hip.y-a.y,
          angle:Math.atan2(this.head.y-this.hip.y,this.head.x-this.hip.x)};
      }
      if (this.recovery) {
        const r = this.recovery;
        const t = clamp((now-r.start)/460,0,1);
        const k = t*t*(3-2*t);
        const a = this.ankle;
        seat(b,b.x,this.h-39);
        a.x = mix(r.x,r.restX,k);
        a.y = r.y+(this.h-13-r.y)*k;
        // Step over the weight when returning from the wall side of it.
        const clearance = Math.sqrt(Math.max(0,53**2-(b.x-a.x)**2));
        if (clearance && a.y>b.y-clearance) a.y = b.y-clearance;
        const d = length(a,b);
        if (d>chain) a.x = b.x+Math.sign(a.x-b.x)*Math.sqrt(chain**2-(a.y-b.y)**2);
        a.vx = a.vy = 0;
        const target = Math.atan2(-149,49*this.dir), diff = target-r.angle;
        const angle = r.angle+Math.atan2(Math.sin(diff),Math.cos(diff))*k;
        const hx = mix(r.hipX,-103*this.dir,k), hy = mix(r.hipY,2,k);
        const correction = clamp(Math.hypot(hx,hy),65,155)/Math.max(.01,Math.hypot(hx,hy));
        seat(this.hip,a.x+hx*correction,a.y+hy*correction);
        seat(this.head,this.hip.x+torso*Math.cos(angle),this.hip.y+torso*Math.sin(angle));
        hinge(this.hip,this.knee,a,114,64,this.kneeSide);
        this.joints();
        for (const l of this.limbs) l.step(this.w,this.h,this.dir,1,l===this.front ? this.plan : null);
        this.chain();
        this.done = t===1;
        this.renderAlpha = 1;
      }
    }
  };
})();
