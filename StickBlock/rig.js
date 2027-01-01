// The resting and simulated figures share one renderer. All geometry is
// expressed in design units; only the final canvas transform uses pixels.
globalThis.StickRig ??= (() => {
  const clamp = (n,lo,hi) => Math.min(hi,Math.max(lo,n));
  const lerp = (a,b,t) => a+(b-a)*t;
  const ease = t => (t=clamp(t,0,1), t*t*(3-2*t));
  const pulse = t => Math.sin(Math.PI*clamp(t,0,1))**2;
  const ink = "#101a30", steel = "#434e65", ember = "#ff6429";
  const pt = (x,y) => ({x,y});

  function segment(ctx,a,b,bow=0,width=18) {
    const dx = b.x-a.x, dy = b.y-a.y;
    const normal = bow / (Math.hypot(dx,dy) || 1);
    ctx.beginPath();
    ctx.moveTo(a.x,a.y);
    ctx.quadraticCurveTo(a.x+dx/2-normal*dy,a.y+dy/2+normal*dx,b.x,b.y);
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function panel(ctx,x,y,w,h,r,fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
    ctx.fill();
  }

  function helmet(ctx,{head,rotation,dir,shoulder}) {
    ctx.save();
    ctx.translate(shoulder.x,shoulder.y);
    ctx.rotate(rotation);
    ctx.scale(dir,1);
    // A two-tailed scarf and an amber visor keep the silhouette readable
    // over both photographs and solid page backgrounds.
    ctx.fillStyle = ember;
    ctx.beginPath();
    ctx.moveTo(5,2);
    ctx.lineTo(-55,-14);
    ctx.lineTo(-39,2);
    ctx.lineTo(-69,13);
    ctx.lineTo(-36,20);
    ctx.lineTo(4,11);
    ctx.fill();
    panel(ctx,-16,-4,39,16,8,ember);
    ctx.restore();
    ctx.save();
    ctx.translate(head.x,head.y);
    ctx.rotate(rotation);
    ctx.scale(dir,1);
    panel(ctx,-45,-40,90,81,34,ink);
    panel(ctx,-27,-24,68,48,21,"#fff7de");
    panel(ctx,-33,-9,8,24,4,steel);
    panel(ctx,-7,-10,9,22,4,ink);
    panel(ctx,20,-10,9,22,4,ink);
    panel(ctx,-24,-33,34,5,3,"#495872");
    ctx.restore();
  }

  function body(ctx,view) {
    const {ankle,knee,hip,shoulder,back,front,free,dir} = view;
    ctx.lineCap = "round";
    ctx.strokeStyle = steel;
    segment(ctx,hip,free.mid,2*dir);
    segment(ctx,free.mid,free.end,-2*dir);
    segment(ctx,shoulder,back.mid,2*dir);
    segment(ctx,back.mid,back.end,3*dir);
    ctx.strokeStyle = ink;
    segment(ctx,hip,knee,-2*dir,19);
    segment(ctx,knee,ankle,2*dir,19);
    segment(ctx,hip,shoulder,-9*dir,21);
    segment(ctx,shoulder,front.mid,-2*dir,19);
    segment(ctx,front.mid,front.end,dir,18);
    helmet(ctx,view);
  }

  function hardware(ctx,{links,ankle,ball}) {
    ctx.strokeStyle = steel;
    ctx.lineWidth = 4;
    for (let i=1; i<links.length; i++) {
      const a=links[i-1], b=links[i], dx=b.x-a.x, dy=b.y-a.y;
      const w=Math.hypot(dx,dy)+6, h=i%2 ? 11 : 7;
      ctx.save();
      ctx.translate((a.x+b.x)/2,(a.y+b.y)/2);
      ctx.rotate(Math.atan2(dy,dx));
      ctx.beginPath();
      ctx.roundRect(-w/2,-h/2,w,h,4);
      ctx.stroke();
      ctx.restore();
    }
    panel(ctx,ankle.x-14,ankle.y-13,28,26,5,ink);
    panel(ctx,ankle.x-5,ankle.y-6,10,12,3,ember);
    const {x,y}=ball;
    const light=ctx.createRadialGradient(x-13,y-17,1,x-8,y-10,46);
    light.addColorStop(0,"#cbd6e6");
    light.addColorStop(.28,"#6f819c");
    light.addColorStop(.78,"#202d48");
    light.addColorStop(1,"#09142c");
    ctx.fillStyle=light;
    ctx.beginPath();
    ctx.arc(x,y,38,0,Math.PI*2);
    ctx.fill();
  }

  // Pose parameters are continuous. The handle and the simulation both read
  // the final displayed position, even if a drag interrupts a bounce.
  function resting(track,t,weight,angle) {
    const drop = track==="enter" ? 420*(1-clamp(t/.64,0,1)**2) : 0;
    const bounce = track==="enter" ? pulse((t-.64)/.36) : 0;
    const pull = track==="fall" ? pulse(t/.54) : track==="pull" ? pulse(t) : 0;
    const tumble = track==="fall" ? pulse((t-.31)/.69) : 0;
    const rise = track==="wave" ? ease(t*4)*ease((1-t)*4) : 0;
    const wave = rise*Math.sin(6*Math.PI*t);
    const ankle = pt(250,275-drop);
    const hip = pt(147+64*rise-12*tumble,277-100*rise-drop);
    const shoulder = pt(169-21*pull-114*tumble+38*rise,179+58*tumble+16*bounce-114*rise-drop);
    const head = pt(shoulder.x+18-27*tumble,shoulder.y-40+8*tumble);
    const front = {
      mid:pt(shoulder.x+27+28*rise,shoulder.y+41-33*rise),
      end:pt(shoulder.x+69-24*pull+27*wave,shoulder.y+44-98*rise)
    };
    if (angle != null) {
      front.mid = pt(shoulder.x+65*Math.cos(angle),shoulder.y+65*Math.sin(angle));
      front.end = pt(shoulder.x+129*Math.cos(angle),shoulder.y+129*Math.sin(angle));
    }
    const ball = pt(weight.x-17*pull-26*tumble,weight.y-drop-23*bounce);
    const slack = Math.sqrt(Math.max(0,206**2-(ball.x-ankle.x)**2-(ball.y-ankle.y)**2));
    const links = Array.from({length:9},(_,i) => {
      const u = i/8;
      return pt(lerp(ankle.x,ball.x,u),
        Math.min(280-drop,lerp(ankle.y,ball.y,u)+slack*.46*Math.sin(Math.PI*u)*(1-pull)));
    });
    return {ankle,hip,shoulder,head,front,links,ball,dir:1,rotation:-.33*tumble+.1*wave,
      knee:pt(236+16*rise-13*pull,209-4*rise-drop),
      free:{mid:pt(207-35*rise,224-7*rise-drop),end:pt(204-32*rise,278-drop)},
      back:{mid:pt(shoulder.x-14,shoulder.y+38),end:pt(shoulder.x+12,shoulder.y+74-41*tumble)}};
  }

  function surface(canvas,x,y,width,height,scale) {
    const pixel=devicePixelRatio || 1, k=scale*pixel;
    const w=Math.ceil(width*k), h=Math.ceil(height*k);
    if (canvas.width!==w || canvas.height!==h) {
      canvas.width=w;
      canvas.height=h;
    }
    Object.assign(canvas.style,{left:x*scale+"px",top:y*scale+"px",
      width:w/pixel+"px",height:h/pixel+"px"});
    const ctx=canvas.getContext("2d");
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
        this.handle.addEventListener(type,this);
      }
      this.blur = () => this.release(false);
      addEventListener("blur",this.blur);
      this.track = "poses";
      this.pose = this.progress = 0;
    }

    resize(width,height,s) {
      if (!(s>0)) return;
      const w=width/s, h=height/s;
      if (!this.moved) {
        this.x=0;
        this.y=h-288;
        this.ball=pt(449,h-39);
      } else if (this.sim) {
        if (w!==this.w || h!==this.h) this.sim.resize(w,h);
        if (this.drag) this.drag.rect=this.player.host.getBoundingClientRect();
      } else if (w!==this.w || h!==this.h) {
        const gap=Math.abs(this.ball.x-this.x-250);
        this.ball=pt(clamp(this.ball.x*w/this.w,38,w-38),h-39);
        if (this.ball.x<260 || this.ball.x>w-260) this.left=this.ball.x<260;
        const room=this.left ? w-this.ball.x : this.ball.x;
        this.x=this.ball.x-250+(this.left ? 1 : -1)*Math.min(room-195,gap);
        this.y=h-288;
      }
      this.w=w;
      this.h=h;
      this.s=s;
      this.draw();
    }

    reset() {
      this.stop();
      this.left=this.moved=false;
      this.show(0);
      this.resize(this.player.width,this.player.height,this.player.scale);
    }

    show(index,track="poses",progress=0) {
      this.pose=index;
      this.track=track;
      this.progress=progress;
      this.angle=this.aim=null;
      this.draw();
    }

    canStand() {
      return !this.sim && (this.left ? this.x+500<=this.w+.01 : this.x>=-.01) &&
        Math.abs(Math.abs(this.ball.x-this.x-250)-199)<.1;
    }

    canStretch() {
      return !this.sim && (this.left ? this.w-this.x-250 : this.x+250)>=190 &&
        Math.abs(this.ball.x-this.x-250)>=70;
    }

    pickup(ball,now) {
      // A planted foot uses the solver's rest lengths. Supplying the visual
      // head offset there would tug the ankle even with a slack chain.
      const airborne = this.anchor.y < this.h-14;
      return new StickMotion(this.w,this.h,ball,this.anchor,this.left,now,airborne ? this.head : null);
    }

    pointAt(box,frame,firing=false) {
      if (this.sim) {
        // Interpolating direction and reach avoids flipping the elbow.
        let swing=this.aim?.swing;
        if (!swing && frame<3) {
          const {shoulder,front}=this.sim.renderState();
          const x=front.end.x-shoulder.x, y=front.end.y-shoulder.y;
          const target=Math.atan2((box.y+box.h/2)/this.s-shoulder.y,(box.x+box.w/2)/this.s-shoulder.x);
          swing={start:this.sim.time,angle:Math.atan2(y,x),reach:Math.hypot(x,y),target};
        }
        if (firing) swing=null;
        if (frame===13) swing={recoil:this.sim.time};
        this.aim={box,frame,swing};
      } else {
        this.aim={box,frame};
        const dir=this.left ? -1 : 1;
        const dx=((box.x+box.w/2)/this.s-this.x-250)*dir+81;
        const dy=(box.y+box.h/2)/this.s-this.y-179;
        const windup=frame===1 ? .6 : frame===2 ? .3 : 0;
        const recoil=frame===13 ? .22 : frame===14 ? .52 : 0;
        this.angle=Math.atan2(dy,dx)+(dx<0 ? -1 : 1)*(windup+recoil);
        this.track="poses";
      }
      this.draw();
      return this.hand;
    }

    plan(shoulder=this.sim.shoulder) {
      if (!this.aim) return null;
      const {box,swing}=this.aim;
      const {dir,time}=this.sim;
      const dx=(box.x+box.w/2)/this.s-shoulder.x, dy=(box.y+box.h/2)/this.s-shoulder.y;
      let angle=Math.atan2(dy,dx), reach=clamp(Math.hypot(dx,dy)*.8,10,129);
      if (swing?.start!=null) {
        const k=ease((time-swing.start)/115);
        const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
        angle=swing.angle+k*(wrap(swing.target-swing.angle)+wrap(angle-swing.target));
        reach=lerp(swing.reach,reach,k);
      } else if (swing?.recoil!=null) {
        angle+=(Math.sign(dx)||dir)*.52*clamp((time-swing.recoil)/78,0,1);
      }
      return {x:Math.cos(angle),y:Math.sin(angle),reach,weight:1};
    }

    fire() {
      const plan=this.sim?.plan;
      if (plan) this.sim.recoil(plan.x,plan.y);
    }

    drawMoving() {
      const sim=this.sim;
      this.left=sim.dir<0;
      sim.aim(this.plan());
      const view=sim.renderState();
      if (this.aim) sim.aim(this.plan(view.shoulder),view);
      const {ankle,ball}=view;
      this.ball=ball;
      this.x=ankle.x-250;
      this.y=ankle.y-275;
      this.hand=pt(view.front.end.x*this.s,view.front.end.y*this.s);
      const ctx=surface(this.canvas,ankle.x-414,ankle.y-414,828,828,this.s);
      ctx.translate(414-ankle.x,414-ankle.y);
      body(ctx,view);
      hardware(ctx,view);
      this.positionHandle(ball.x,ball.y);
    }

    draw() {
      if (!this.s) return;
      if (this.sim) return this.drawMoving();
      const mirror=x=>this.left ? 500-x : x;
      const world=({x,y})=>pt(this.x+mirror(x),this.y+y);
      const weight=pt(mirror(this.ball.x-this.x),this.ball.y-this.y);
      const view=resting(this.track,this.progress,weight,this.angle);
      const top=this.track==="enter" ? 448 : 88;
      const ctx=surface(this.canvas,this.x-4,this.y-top,508,top+320,this.s);
      ctx.translate(4,top);
      if (this.left) {
        ctx.translate(500,0);
        ctx.scale(-1,1);
      }
      body(ctx,view);
      hardware(ctx,view);
      this.anchor=world(view.ankle);
      this.head=world(view.head);
      const hand=world(view.front.end), ball=world(view.ball);
      this.hand=pt(hand.x*this.s,hand.y*this.s);
      this.positionHandle(ball.x,ball.y);
    }

    positionHandle(x,y) {
      this.visibleBall=pt(x,y);
      const r=Math.max(8,38*this.s);
      Object.assign(this.handle.style,{left:x*this.s-r+"px",top:y*this.s-r+"px",
        width:2*r+"px",height:2*r+"px"});
    }

    handleEvent(e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (e.type==="pointerdown" && e.isPrimary && e.button===0 && !this.drag) {
        const ball=this.visibleBall;
        const rect=this.player.host.getBoundingClientRect();
        const now=performance.now();
        const sim=this.sim || this.pickup(ball,now);
        if (!this.player.live) this.player.cancel(false);
        this.handle.setPointerCapture(e.pointerId);
        this.handle.style.cursor="grabbing";
        this.drag={id:e.pointerId,rect,dx:(e.clientX-rect.left)/this.s-ball.x,
          dy:(e.clientY-rect.top)/this.s-ball.y};
        if (this.sim) sim.grab(now);
        this.sim=sim;
        this.moved=true;
        this.draw();
        this.move(e);
      } else if (this.drag?.id===e.pointerId) {
        if (e.type==="pointermove") this.move(e);
        if (e.type==="pointerup" || e.type==="pointercancel" || e.type==="lostpointercapture") {
          if (e.type==="pointerup") this.move(e);
          this.release(e.type==="pointerup");
        }
      }
    }

    move(e) {
      const d=this.drag;
      d.next=pt((e.clientX-d.rect.left)/this.s-d.dx,(e.clientY-d.rect.top)/this.s-d.dy);
      if (!this.raf) this.raf=requestAnimationFrame(t=>this.animate(t));
    }

    animate(now) {
      this.raf=null;
      const sim=this.sim;
      if (!sim) return;
      if (!sim.done) sim.advance(now,this.drag?.next);
      if (sim.done && !this.player.live) {
        this.ball=pt(sim.ball.x,sim.ball.y);
        this.x=sim.ankle.x-250;
        this.y=sim.ankle.y-275;
        this.left=sim.dir<0;
        this.sim=null;
        this.show(0);
        this.player.released();
        return;
      }
      this.raf=requestAnimationFrame(t=>this.animate(t));
      const tick=this.player.liveTick, previousHand=this.hand;
      this.player.liveTick=null;
      tick?.(now);
      if (this.hand===previousHand) this.draw();
    }

    release(throwing=true) {
      if (!this.drag) return;
      const {id,next}=this.drag;
      this.drag=null;
      if (this.handle.hasPointerCapture(id)) this.handle.releasePointerCapture(id);
      this.handle.style.cursor="grab";
      this.sim.release(performance.now(),throwing,next);
      if (!this.raf) this.raf=requestAnimationFrame(t=>this.animate(t));
      this.player.released();
    }

    stop() {
      this.release(false);
      cancelAnimationFrame(this.raf);
      this.raf=this.sim=null;
    }

    dispose() {
      this.stop();
      removeEventListener("blur",this.blur);
    }
  };
})();
