(() => {
  const $ = id => document.getElementById(id);
  const scene = $("scene");
  const player = new StickPerformer(scene, 1, false);
  let turn = 0, action = 0, target;
  const popups = [["winner",1086,582], ["games",811,571], ["free",878,538]];
  const controls = visible => document.body.classList.toggle("cinema", !visible);

  async function perform(run) {
    const id = ++action;
    player.cancel();
    target?.remove();
    controls(false);
    try {
      await run(id);
    } catch {
      $("hint").textContent = "动画素材加载失败，请检查 art 文件夹";
    } finally {
      if (id === action) {
        target?.remove();
        controls(true);
      }
    }
  }

  function repeat() {
    scene.classList.remove("links");
    perform(() => player.salvo(3, k => scene.classList.toggle("links", k !== 0), 0, true));
  }

  scene.onclick = e => {
    const [file, w, h] = popups[turn++ % 3];
    const r = scene.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const width = w * .68 / 1484, height = h * .68 / 1080;
    perform(async id => {
      const img = target = new Image();
      img.alt = "";
      img.src = `art/${file}.webp`;
      img.style.left = `${100 * Math.max(0, Math.min(1 - width, x - width / 2))}%`;
      img.style.top = `${100 * Math.max(0, Math.min(.78 - height, y - height / 2))}%`;
      img.style.width = `${100 * width}%`;
      scene.append(img);
      await img.decode();
      if (id !== action) return;
      await player.aim(() => ({
        left:img.offsetLeft, top:img.offsetTop, width:img.offsetWidth, height:img.offsetHeight
      }), () => img.remove());
    });
  };
  $("again").onclick = repeat;
  $("sound").onclick = () => {
    player.sound = !player.sound;
    if (!player.sound) player.audio?.pause();
    $("sound").textContent = player.sound ? "关闭音效" : "开启音效";
  };
  $("full").onclick = () => document.fullscreenElement ?
    document.exitFullscreen() : document.documentElement.requestFullscreen();
  document.onfullscreenchange = () => {
    $("full").textContent = document.fullscreenElement ? "退出全屏" : "全屏";
  };
  document.onpointermove = e => {
    if (player.busy) controls(e.clientY < 88);
  };
  document.onkeydown = e => {
    if (e.code === "KeyR" && !e.ctrlKey && !e.metaKey) repeat();
    if (e.code === "Escape") {
      player.cancel();
      controls(true);
    }
  };
  repeat();
})();
