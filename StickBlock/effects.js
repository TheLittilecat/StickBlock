globalThis.StickEffects ??= (() => {
  const cells = globalThis.StickFrames;
  const ashes = [];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mix = (a,b,t) => a + (b-a)*t;

  // Use the visible part of a scrolled or oversize target for the point of impact.
  function target(player, rect) {
    const x = clamp(rect.left, 0, player.width), y = clamp(rect.top, 0, player.height);
    const w = Math.max(1, Math.min(player.width-x, rect.left+rect.width-x));
    const h = Math.max(1, Math.min(player.height-y, rect.top+rect.height-y));
    return {x,y,w,h};
  }

  // Non-film aspect ratios: tessellate the actual rectangle, then rotate each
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
    } else if (pieces) {
      for (const p of pieces) {
        // Frames 226 and 227 hold the same pose; the shards leave the shot
        // under gravity while still black, without a transparency fade.
        const t = Math.max(0,((n === 7 ? 6 : n)-1-p.delay)/9);
        ctx.save();
        ctx.translate(p.x + p.dx*t, p.y + p.dy*t + (remaining + h*.18)*t*t*p.gravity);
        ctx.rotate(p.rotation*t);
        ctx.fill(p.shape);
        ctx.restore();
      }
    } else {
      // Original matte: ad at (128,87), size 812 × 570 in a 1024 × 1000 crop.
      const s = Math.sqrt(w*h/(811*571));
      const drop = ((n === 7 ? 6 : n)/11)**3 * Math.max(0,remaining - 913*s);
      ctx.translate(w/2 - 534*s, h/2 - 372*s + drop);
      ctx.scale(s,s);
      ashes[n] ??= new Path2D(cells.ash[n]);
      ctx.fill(ashes[n], "evenodd");
    }
    ctx.restore();
  }

  function flame(ctx, sheet, f, player, {x,y,w,h}, hand) {
    const [sx,sy,sw,sh,tx,ty] = cells.fire[f];
    const handX = hand.x, handY = hand.y;
    const cx = x+w/2, cy = y+h/2;
    const dx = cx-handX, dy = cy-handY;
    const r = Math.hypot(dx,dy);
    const impact = clamp(Math.sqrt(w*h/(811*571)), .12, 1.55);
    const t = [0,.11,.11,.32,.5,.76][f] ?? 1;
    const launch = Math.min(player.scale, Math.max(.06,r/380));
    const scale = mix(launch,impact,t);
    // Hand (265,891), popup centre (822.5,452.5), crop origin (272,0).
    // Mapping the two original anchors to the live anchors is the identity
    // at the reference size/position. Mirroring avoids a half-turn on left shots.
    const dir = dx < 0 ? -1 : 1;
    const angle = Math.atan2(dy,Math.abs(dx)) - Math.atan2(-438.5,557.5);
    const ax = mix(-7,550.5,t), ay = mix(891,452.5,t);
    ctx.save();
    ctx.translate(mix(handX,cx,t),mix(handY,cy,t));
    ctx.scale(dir,1);
    ctx.rotate(angle*(1-t*t));
    ctx.scale(scale,scale);
    ctx.drawImage(sheet,sx,sy,sw,sh,tx-ax,ty-ay,sw,sh);
    ctx.restore();
  }

  return class StickEffects {
    constructor(player, sheet, bounds, hit) {
      this.player = player;
      this.sheet = sheet;
      this.bounds = bounds;
      this.hit = hit;
      this.box = target(player, bounds());
      this.hand = {x:(player.rig.x+268)*player.scale, y:(player.rig.y+97)*player.scale};
      this.layer = document.createElement("canvas");
      this.layer.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
      player.root.append(this.layer);
    }

    pose(frame, index) {
      const rect = !this.burned && this.bounds();
      if (!this.burned && !rect) return false;
      if (rect?.width && rect.height) this.box = target(this.player,rect);
      const rig = this.player.rig;
      if (index >= 1 && index <= 5) {
        const hand = rig.pointAt(this.box,[0,1,2,3,13,14][index],frame === 4);
        // Freeze the launch point at separation. Subsequent oscillation
        // changes the arm, never the trajectory of a projectile in flight.
        if (frame <= 4) this.hand = hand;
        if (frame === 4) rig.fire();
      } else rig.show(index);
      return true;
    }

    draw(f, burn = clamp((f-8)/5,0,1)) {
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
      ctx.imageSmoothingQuality = "high";
      if (!this.burned && burn === 1) {
        this.burned = true;
        this.hit();
        if (Math.abs(this.box.w/this.box.h/(811/571)-1) > .04) this.pieces = fracture(this.box);
      }
      // Film 216–220: 20%, 40%, 60%, 80%, black. The rising plume is
      // composited on top. Only hide the underlying element at full coverage.
      if (this.burned) shatter(ctx, f-13, this.box, this.pieces, player.height-this.box.y);
      else if (burn > 0) {
        const {x,y,w,h} = this.box;
        ctx.fillStyle = `rgba(0,0,0,${burn})`;
        ctx.fillRect(x,y,w,h);
      }
      if (f < 16) flame(ctx, this.sheet, f, player, this.box, this.hand);
    }
    remove() { this.layer.remove(); }
  };
})();
