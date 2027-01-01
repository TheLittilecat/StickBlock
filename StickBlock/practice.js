(() => {
  const $ = id=>document.getElementById(id);
  const scene=$("scene");
  const player=new StickPerformer(scene,1,false);
  const labels=["SALE","50%","AD"];
  let generation=0, count=0, current;
  const update=()=> $("score").textContent=String(count).padStart(2,"0");

  function stop() {
    generation++;
    player.cancel();
    current?.remove();
    current=null;
  }

  async function shot(x,y,index) {
    const node=current=document.createElement("div");
    node.className="target";
    node.dataset.color=index%3;
    node.textContent=labels[index%3];
    scene.append(node);
    const place=()=>{
      node.style.left=Math.max(8,Math.min(innerWidth-node.offsetWidth-12,
        x*innerWidth-node.offsetWidth/2))+"px";
      node.style.top=Math.max($("tools").offsetHeight+10,Math.min(innerHeight-node.offsetHeight-12,
        y*innerHeight-node.offsetHeight/2))+"px";
    };
    place();
    addEventListener("resize",place);
    try {
      await player.aim(()=>node.isConnected ? node.getBoundingClientRect() : null,()=>{
        node.remove();
        count++;
        update();
      });
    } finally {
      removeEventListener("resize",place);
      node.remove();
      if (current===node) current=null;
    }
  }

  async function repeat() {
    stop();
    const id=generation;
    count=0;
    update();
    await player.enter();
    for (const [i,[x,y]] of [[.75,.47],[.58,.64],[.8,.38]].entries()) {
      if (generation!==id || document.hidden) break;
      await shot(x,y,i);
    }
  }

  scene.onclick=e=>{
    stop();
    shot(e.clientX/innerWidth,e.clientY/innerHeight,count);
  };
  $("again").onclick=repeat;
  $("sound").onclick=()=>{
    player.sound=!player.sound;
    if (player.sound) player.playSound();
    else player.mute();
    $("sound").setAttribute("aria-pressed",String(player.sound));
    $("sound").textContent=player.sound ? "关闭音效" : "开启音效";
  };
  $("full").onclick=()=> document.fullscreenElement ?
    document.exitFullscreen() : document.documentElement.requestFullscreen();
  document.onfullscreenchange=()=> {
    $("full").textContent=document.fullscreenElement ? "退出全屏" : "全屏";
  };
  document.onkeydown=e=>{
    if (e.code==="KeyR" && !e.ctrlKey && !e.metaKey && !e.altKey) repeat();
    if (e.code==="Escape") stop();
  };
  repeat();
})();
