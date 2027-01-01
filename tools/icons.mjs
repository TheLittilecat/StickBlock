// Render a tiny helmet on an ember-orange tile. Fixed subpixel sampling and
// PNG chunks keep the output independent of system fonts and browser versions.
import {crc32,deflateSync} from "node:zlib";
import {mkdir,writeFile} from "node:fs/promises";

const dir=new URL("../StickBlock/art/",import.meta.url);
await mkdir(dir,{recursive:true});
const uint=n=>{ const b=Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function chunk(type,bytes) {
  const data=Buffer.concat([Buffer.from(type),bytes]);
  return Buffer.concat([uint(bytes.length),data,uint(crc32(data))]);
}
function sample(x,y) {
  const box=(cx,cy,w,h,r)=>Math.hypot(Math.max(0,Math.abs(x-cx)-w/2+r),
    Math.max(0,Math.abs(y-cy)-h/2+r)) <= r;
  if (!box(64,64,126,126,32)) return null;
  const navy=[16,26,48];
  if (box(55,66,11,24,5) || box(85,66,11,24,5)) return navy;
  if (box(68,66,78,52,22)) return [255,247,222];
  if (box(64,64,103,93,38)) return navy;
  return [255,100,41];
}
for (const n of [16,32,48,128]) {
  const data=Buffer.alloc(n*(1+4*n));
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const offset=y*(1+4*n)+1+4*x;
    let count=0;
    const sum=[0,0,0];
    for (let j=0;j<8;j++) for (let i=0;i<8;i++) {
      const color=sample((x+(i+.5)/8)*128/n,(y+(j+.5)/8)*128/n);
      if (!color) continue;
      count++;
      color.forEach((c,k)=>sum[k]+=c);
    }
    if (count) {
      sum.forEach((s,k)=>data[offset+k]=Math.round(s/count));
      data[offset+3]=Math.round(255*count/64);
    }
  }
  const png=Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR",Buffer.concat([uint(n),uint(n),Buffer.from([8,6,0,0,0])])),
    chunk("IDAT",deflateSync(data,{level:9})),chunk("IEND",Buffer.alloc(0))]);
  await writeFile(new URL(`icon${n}.png`,dir),png);
}
