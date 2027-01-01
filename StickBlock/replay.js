(() => {
  const $ = id => document.getElementById(id);
  const movie = $("movie");
  const frameDuration = 1001 / 24000;
  let native = false, timer;
  const frameAt = time => Math.min(479, Math.max(0, Math.floor(time / frameDuration + .001)));

  function counter(time = movie.currentTime) {
    const index = frameAt(time);
    $("frame").value = `${String(index + 1).padStart(3, "0")} / 480`;
    $("time").value = index;
    $("prev").disabled = index === 0;
    $("next").disabled = index === 479;
    $("toggle").textContent = movie.ended ? "重播" : movie.paused ? "播放" : "暂停";
    $("mute").textContent = movie.muted ? "取消静音" : "静音";
  }

  function reveal() {
    document.body.classList.remove("cinema");
    clearTimeout(timer);
    if (!movie.paused) timer = setTimeout(() => {
      if (!$("controls").matches(":hover")) document.body.classList.add("cinema");
    }, 1400);
  }

  function seek(index) {
    movie.pause();
    // Seek inside the frame, away from millisecond-rounded presentation boundaries.
    movie.currentTime = (Math.min(479, Math.max(0, index)) + .45) * frameDuration;
    counter();
    reveal();
  }

  async function play() {
    if (movie.ended) movie.currentTime = 0;
    try {
      await movie.play();
    } catch (error) {
      if (error.name !== "NotAllowedError") return reveal();
      movie.muted = true;
      try { await movie.play(); } catch { reveal(); }
    }
    counter();
  }

  function size() {
    movie.style.width = native ? `${1484 / devicePixelRatio}px` : "";
    movie.style.height = native ? `${1080 / devicePixelRatio}px` : "";
    $("native").textContent = native ? "适应" : "1:1";
    const port = $("viewport");
    port.scrollTo((port.scrollWidth - port.clientWidth) / 2, (port.scrollHeight - port.clientHeight) / 2);
  }

  $("native").onclick = () => { native = !native; size(); };
  $("toggle").onclick = movie.onclick = () => movie.paused ? play() : movie.pause();
  $("full").onclick = () => document.fullscreenElement ?
    document.exitFullscreen() : document.documentElement.requestFullscreen();
  $("mute").onclick = () => { movie.muted = !movie.muted; counter(); };
  $("prev").onclick = () => seek(frameAt(movie.currentTime) - 1);
  $("next").onclick = () => seek(frameAt(movie.currentTime) + 1);
  $("time").oninput = () => seek(Number($("time").value));
  document.onfullscreenchange = () => {
    $("full").textContent = document.fullscreenElement ? "退出全屏" : "全屏";
  };
  movie.onpause = movie.onended = () => { reveal(); counter(); };
  movie.onplaying = () => { document.body.classList.add("cinema"); counter(); };
  movie.onseeked = () => counter();
  if (movie.requestVideoFrameCallback) {
    const display = (_, frame) => {
      if (!movie.paused && !movie.seeking) {
        counter(Math.round(frame.mediaTime / frameDuration) * frameDuration);
      }
      movie.requestVideoFrameCallback(display);
    };
    movie.requestVideoFrameCallback(display);
  } else movie.ontimeupdate = () => counter();
  movie.onerror = () => { $("error").hidden = false; reveal(); };
  document.onpointermove = reveal;
  document.onkeydown = e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const key = {Space:"toggle", ArrowLeft:"prev", ArrowRight:"next",
      KeyF:"full", KeyM:"mute", Digit1:"native"}[e.code];
    if (!key) return;
    e.preventDefault();
    counter();
    $(key).click();
    reveal();
  };
  addEventListener("resize", size);
  counter();
  play();
})();
