globalThis.StickEffects ??= (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mix = (a,b,t) => a + (b-a)*t;

  // Use the visible part of a scrolled or oversize target for the point of impact.
  function target(player, rect) {
    const x = clamp(rect.left, 0, player.width), y = clamp(rect.top, 0, player.height);
    const w = Math.max(1, Math.min(player.width-x, rect.left+rect.width-x));
    const h = Math.max(1, Math.min(player.height-y, rect.top+rect.height-y));
    return {x,y,w,h};
  }

  // Tessellate the actual rectangle, then rotate each
  // shard as a rigid polygon. Shared vertices leave no gaps before breakup.
  function fracture({w,h}) {
    const pieces = [];
    let state = 237;
    const random = () => (state = state * 16807 % 2147483647) / 2147483647;
    const unit = Math.max(12, Math.sqrt(w*h/18), Math.max(w,h)/22);
    const cols = Math.max(1, Math.round(w/unit)), rows = Math.max(1, Math.round(h/unit));
    const grid = Array.from({length:rows+1}, (_,j) => Array.from({length:cols+1}, (_,i) => ({
      x:(i + (i && i<cols ? (random()-.5)*.72 : 0))*w/cols,
      y:(j + (j && j<rows ? (random()-.5)*.72 : 0))*h/rows
    })));
    function triangle(a,b,c) {
      const x = (a.x+b.x+c.x)/3, y = (a.y+b.y+c.y)/3;
      const shape = new Path2D();
      shape.moveTo(a.x-x,a.y-y);
      shape.lineTo(b.x-x,b.y-y);
      shape.lineTo(c.x-x,c.y-y);
      shape.closePath();
      pieces.push({shape,x,y,rotation:(random()-.5)*2.3,
        dx:(x/w-.5)*unit*.9 + (random()-.5)*unit*.8,
        dy:(random()-.6)*unit*1.4, gravity:.75+random()*.65, delay:random()*1.2});
    }
    for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
      const a = grid[j][i], b = grid[j][i+1], c = grid[j+1][i+1], d = grid[j+1][i];
      if (random()<.5) { triangle(a,b,c); triangle(c,d,a); }
      else { triangle(b,c,d); triangle(d,a,b); }
    }
    return pieces;
  }

  function shatter(ctx, n, box, pieces, remaining) {
    const {x,y,w,h} = box;
    ctx.save();
    ctx.fillStyle = "#020202";
    ctx.translate(x,y);
    if (n < 2) {
      ctx.fillRect(0,0,w,h);
    } else {
      for (const p of pieces) {
        const t = Math.max(0,(n-1-p.delay)/8);
        ctx.save();
        ctx.translate(p.x + p.dx*t, p.y + p.dy*t + (remaining + h*.18)*t*t*p.gravity);
        ctx.rotate(p.rotation*t);
        ctx.fill(p.shape);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function flame(ctx, f, player, {x,y,w,h}, hand) {
    const cx = x+w/2, cy = y+h/2;
    const dx = cx-hand.x, dy = cy-hand.y;
    const t = Math.min(f/7,1), burst = Math.max(0,(f-7)/6);
    const base = clamp(Math.min(46*player.scale,Math.hypot(dx,dy)*.16),11,90);
    const radius = base*(.36+.64*Math.min(t*3,1)) +
      Math.sin(burst*Math.PI)*clamp(Math.sqrt(w*h)*.35,10,150);
    ctx.save();
    ctx.translate(mix(hand.x,cx,t),mix(hand.y,cy,t));
    ctx.rotate(Math.atan2(dy,dx));
    ctx.scale(radius,radius);
    ctx.globalAlpha = Math.min(1,(1-burst)*2);
    const glow = ctx.createRadialGradient(0,0,.5,0,0,2.1);
    glow.addColorStop(0,"#ff9b20bc");
    glow.addColorStop(1,"#ff630000");
    ctx.fillStyle=glow;
    ctx.fillRect(-2.1,-2.1,4.2,4.2);
    const tail=(1-burst)*Math.min(1,t*7);
    function tongue(size,color,phase) {
      const length=1+tail*(2.9+.4*Math.sin(f*2+phase));
      ctx.save();
      ctx.scale(size,size);
      ctx.fillStyle=color;
      ctx.beginPath();
      ctx.arc(0,0,1,-Math.PI/2,Math.PI/2);
      ctx.bezierCurveTo(-.8,1,-length*.6,.36,-length,.21);
      ctx.lineTo(-length*.62,-.02);
      ctx.lineTo(-length*1.17,-.68);
      ctx.bezierCurveTo(-length*.48,-.38,-1.2,-1,0,-1);
      ctx.fill();
      ctx.restore();
    }
    tongue(1,"#ff471b",0);
    tongue(.79,"#ffac12",1);
    tongue(.54,"#fff37b",2);
    tongue(.32,"#ffffef",3);
    for (let i=0; i<12; i++) {
      const a=i*2.4, spread=1.1+burst*2+(i%3)*.24;
      const u=burst ? Math.cos(a)*spread : -tail*(1+((i+.8*f)%5));
      const v=Math.sin(a)*spread;
      ctx.fillStyle=i%2 ? "#ffd326" : "#ff7012";
      ctx.beginPath();
      ctx.ellipse(u,v,.18,.065,burst?a:0,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }

  return class StickEffects {
    constructor(player, bounds, hit) {
      this.player = player;
      this.bounds = bounds;
      this.hit = hit;
      this.box = target(player, bounds());
      this.hand = player.rig.hand;
      this.layer = document.createElement("canvas");
      this.layer.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
      player.root.append(this.layer);
    }

    pose(frame) {
      const rect = !this.burned && this.bounds();
      if (!this.burned && !rect) return false;
      if (rect?.width && rect.height) this.box = target(this.player,rect);
      const rig = this.player.rig;
      if (frame >= 1 && frame <= 14) {
        const hand = rig.pointAt(this.box,frame,frame === 4);
        // Freeze the launch point at separation. Subsequent oscillation
        // changes the arm, never the trajectory of a projectile in flight.
        if (frame <= 4) this.hand = hand;
        if (frame === 4) rig.fire();
      } else if (frame === 0 || frame === 15) rig.show(0);
      return true;
    }

    draw(f) {
      if (!this.burned && f >= 13) {
        this.burned = true;
        this.pieces = fracture(this.box);
        this.hit();
      }
      this.paint(f);
    }

    paint(f) {
      const {layer,player} = this;
      // Uniform physical-pixel scale. Cap memory for exceptionally large displays.
      const k = Math.min(devicePixelRatio || 1, Math.sqrt(16777216/(player.width*player.height)));
      const width = Math.ceil(player.width*k), height = Math.ceil(player.height*k);
      if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
      }
      layer.style.width = width/k+"px";
      layer.style.height = height/k+"px";
      const ctx = layer.getContext("2d");
      ctx.setTransform(k,0,0,k,0,0);
      ctx.clearRect(0,0,width/k,height/k);
      const burn = clamp((f-8)/5,0,1);
      // The DOM remains in place until one fully opaque frame has painted.
      if (this.burned) shatter(ctx, f-13, this.box, this.pieces, player.height-this.box.y);
      else if (burn > 0) {
        const {x,y,w,h} = this.box;
        ctx.fillStyle = `rgba(0,0,0,${burn})`;
        ctx.fillRect(x,y,w,h);
      }
      if (f < 13) flame(ctx, f, player, this.box, this.hand);
    }
    remove() { this.layer.remove(); }
  };
})();
