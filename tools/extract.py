"""Rebuild interactive layers from the bundled replay and three source mattes.

Requires Python, numpy, OpenCV, Pillow and FFmpeg. The replay is read only.
Frame numbers refer to the source shot starting at 03:04.017 (replay frame 92).
"""
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2 as cv
import numpy as np
from PIL import Image, ImageSequence

tools = Path(__file__).resolve().parent
art = tools.parent / "StickBlock" / "art"


def original(name):
    return Image.open(tools / "mattes" / f"{name}.webp")


def sequence():
    movie = cv.VideoCapture(str(art / "ending.mp4"))
    for n in range(404):
        ok, frame = movie.read()
        assert ok and frame.shape == (1080, 1484, 3)
        if n >= 209:
            yield n - 92, frame
    movie.release()


def keep(mask, minimum):
    _, labels, stats, _ = cv.connectedComponentsWithStats(mask.astype("uint8"))
    use = stats[:, 4] >= minimum
    use[0] = False
    return use[labels].astype("uint8") * 255


def trace(mask, ink=True):
    """Fit closed subpaths; keep the negative space in heads, links and cracks."""
    if ink:
        mask = cv.GaussianBlur(cv.resize(mask, None, fx=2, fy=2), (7, 7), 1.2)
    binary = (mask >= 120).astype("uint8")
    paths = []
    for c in cv.findContours(binary, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)[0]:
        if cv.contourArea(c) < (20 if ink else 38):
            continue
        points = cv.approxPolyDP(c, 1.65, True).reshape(-1, 2)
        if len(points) < 3:
            continue
        if ink:
            # Smooth hand drawn lines without rounding the tips of sharp shards.
            p = points.astype(float) / 2 + .25
            q = np.roll(p, -1, axis=0)
            d = (q - np.roll(p, 1, axis=0)) / 6
            # Limit deviation from the traced edge on long straight sections.
            line = (q-p)/3
            a = p + line + np.clip(d-line, -1.15, 1.15)
            b = q - line - np.clip(np.roll(d, -1, axis=0)-line, -1.15, 1.15)
            rows = np.hstack([a,b,q]).round().astype(int)
            paths.append("M%d %dC" % tuple(p[0].round()) + " ".join(map(str, rows.flat)) + "Z")
        else:
            paths.append("M" + " ".join(map(str, points.flat)) + "Z")
    return "".join(paths)


def actor(img, bx, by, cuff=None):
    rgb, alpha = img[:, :, 0], img[:, :, 3].copy()
    y, x = np.indices(alpha.shape)
    if cuff:
        # Preserve the exact grounded links as well as the ankle pivot. The
        # articulated chain replaces this path only while it is being moved.
        hardware = (y >= 262) & (x > cuff - 15)
        chain = np.where(hardware & ((x-bx)**2 + (y-by)**2 > 38**2), alpha, 0)
        alpha[hardware] = 0
        alpha[x >= 300] = 0
        return [trace(alpha), cuff, trace(chain)]
    alpha[(x - bx)**2 + (y - by)**2 <= 38.5**2] = 0
    metal = np.where(rgb > 27, alpha, 0)
    return [trace(alpha), trace(metal), bx, by]


def cels():
    sheet = np.asarray(original("actor"))
    rest = []
    for i, cuff in enumerate([256, 256, 256, 256, 250, 250, 256, 261, 256, 256, 250, 250, 250, 250, 256, 261]):
        y, x = i // 4 * 288, i % 4 * 496
        rest.append(actor(sheet[y:y+288, x:x+496], 449, 249, cuff))
    sheet = np.asarray(original("fall"))
    fall = []
    for i in range(27):
        y, x = i // 5 * 288, i % 5 * 496
        bx = 449 if i < 15 else 434 if i < 17 else 423 if i < 19 else 418
        fall.append(actor(sheet[y:y+288, x:x+496], bx, 249 if i < 15 else 254))
    centers = [(297,413),(297,427),(298,453),(298,453),(297,489),(297,543),
               (297,602),(297,690),(278,759),(278,759),(261,832),(235,885),
               (221,899),(221,918),(221,913),(221,913),(212,935),(213,1033),
               (223,1003),(233,972),(259,961),(259,961),(280,972),(292,1004),
               (294,1038),(307,1012),(321,998),(321,998),(341,1018),(352,1040),
               (369,1028),(392,1022),(408,1028),(408,1028),(419,1036),(427,1037),
               (437,1040)] + [(449,1041)] * 5
    enter = []
    for frame in ImageSequence.Iterator(original("enter")):
        px = np.asarray(frame.convert("RGBA"))
        for _ in range(round(frame.info["duration"] * 24 / 1001)):
            bx, by = centers[len(enter)]
            enter.append(actor(px, bx, by - 344))
    assert len(enter) == 42
    return dict(poses=rest, enter=enter, fall=fall)


def flame(a, i):
    image = a[:872, 272:1280].copy()
    b, g, r = [c.astype("int16") for c in cv.split(image)]
    mask = (r > 165) & (r - b > 55) & (r > g - 5) & (g > 45)
    if i < 217:
        mask[170:244, 875:953] = False
    m = keep(mask, 150)
    m = cv.morphologyEx(m, cv.MORPH_CLOSE, cv.getStructuringElement(cv.MORPH_ELLIPSE, (7,7)))
    for c in cv.findContours(m, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)[0]:
        cv.drawContours(m, [c], -1, 255, -1)
    # Extend interior colours through the feathered edge to avoid dark halos.
    edge = (cv.dilate(m, np.ones((5, 5), np.uint8)) > 0) & (mask == 0) & (r < 185)
    image[edge] = cv.dilate(image, np.ones((5, 5), np.uint8))[edge]
    alpha = cv.GaussianBlur(m, (5, 5), .86)
    x, y, w, h = cv.boundingRect(alpha)
    return (x, y), np.dstack([image, alpha])[y:y+h, x:x+w]


def atlas(frames):
    # Trim transparent borders; keep every source pixel at its native resolution.
    positions = [None] * len(frames)
    width = 2048
    x = y = bottom = 0
    for idx in sorted(range(len(frames)), key=lambda i: -frames[i][1].shape[0]):
        (ox, oy), img = frames[idx]
        h, w = img.shape[:2]
        if x + w > width:
            x, y = 0, bottom + 4
        positions[idx] = [x, y, w, h, ox, oy]
        x += w + 4
        bottom = max(bottom, y + h)
    sheet = np.zeros((bottom, width, 4), np.uint8)
    for (_, img), (x, y, w, h, *_) in zip(frames, positions):
        sheet[y:y+h, x:x+w] = img
    ok, buf = cv.imencode(".webp", sheet, [cv.IMWRITE_WEBP_QUALITY, 101])
    assert ok
    (art / "plume.webp").write_bytes(buf.tobytes())
    print("flames", sheet.shape, len(buf), positions)
    return positions


def ash(frame, clean):
    v, bg = [cv.cvtColor(img[80:, 288:1312], cv.COLOR_BGR2GRAY).astype(int) for img in [frame, clean]]
    m = keep((v < 64) & (v < bg - 13), 285)
    # The source pointer retreats to the left on frames 222 and 223.
    # Do not project its silhouette onto a real page or punch a hole in the ad.
    m[438:510, :115] = 0
    m = cv.morphologyEx(m, cv.MORPH_CLOSE, np.ones((7,7), np.uint8))
    return trace(m, False)


def foreground(folder, k, frames, start, stop, rect, flash, shatter, reference):
    """Rebuild popup & effects only. The actor can now move independently."""
    bg = cv.cvtColor(frames[reference], cv.COLOR_BGR2GRAY).astype("int16")
    x, y, w, h = rect
    imgs = []
    for i in range(start, stop):
        a = frames[i]
        mask = np.zeros((1080,1484), np.uint8)
        if i < shatter:
            mask[y:y+h,x:x+w] = 255
        if flash <= i <= shatter + 2:
            b, g, r = [c.astype("int16") for c in cv.split(a)]
            m = (r > 138) & (r-b > 45) & (r > g-3) & (g > 50)
            m[:,:198 if k == 0 else 270] = False
            if k == 0:
                m[620:770,:350] = False
                m[770:,:273] = False
            for c in cv.findContours(keep(m,175),cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]:
                cv.drawContours(mask, [c], -1, 255, -1)
        if i >= shatter:
            v = cv.cvtColor(a, cv.COLOR_BGR2GRAY)
            m = (v < 76) & (v < bg - 10)
            m[:,:140 if k == 0 else 247] = False
            m[805:,:270] = False
            m[988:,:490] &= v[988:,:490] < 38
            m = cv.morphologyEx(keep(m, 200), cv.MORPH_CLOSE, np.ones((7,7), np.uint8))
            mask = np.maximum(mask, cv.GaussianBlur(m, (3,3), .8))
        fg = np.dstack([a[:,:,::-1],mask])
        fg[mask == 0] = 0
        imgs.append(Image.fromarray(fg))
    spans = [round((j+1)*1001/24)-round(j*1001/24) for j in range(len(imgs))]
    imgs[0].save(folder / f"strike{k}.webp", save_all=True, append_images=imgs[1:],
                 lossless=True, method=3, duration=spans, loop=1)
    print("popup", k, len(imgs), sum(spans))


def scene_audio():
    # One uninterrupted take for the full exercise, including the quiet part
    # after landing. Preserve the replay's native 44.1 kHz stereo sample grid.
    start, end = [round((92 + f) * 1001 * 44100 / 24000) for f in (19, 378)]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(art/"ending.mp4"),
                    "-vn", "-af", f"atrim=start_sample={start}:end_sample={end},asetpts=PTS-STARTPTS",
                    "-c:a", "flac", "-sample_fmt", "s32", str(art/"scene.flac")], check=True)


def sounds():
    scene_audio()
    # 48 kHz / (24000/1001) = 2002 samples per video frame. Include the
    # last debris impacts as well as the start of the flame.
    for name, start, frames in [("blast", 203, 29), ("chain", 315, 63)]:
        first = (92 + start) * 2002
        end = first + frames * 2002
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(art/"ending.mp4"),
                        "-vn", "-af", f"aresample=48000,atrim=start_sample={first}:end_sample={end},asetpts=PTS-STARTPTS",
                        "-c:a", "libopus", "-b:a", "192k", str(art/f"{name}.ogg")], check=True)


if __name__ == "__main__":
    data = cels()
    src = dict(sequence())
    data["fire"] = atlas([flame(src[i], i) for i in range(207, 223)])
    data["ash"] = [ash(src[i], src[239]) for i in range(220, 232)]
    print({k:len(json.dumps(v)) for k,v in data.items()})
    (art / "frames.js").write_text(
        "// Film data generated by tools/extract.py. Non-profit use only; see art/NOTICE.txt.\n"
        "globalThis.StickFrames ??= " + json.dumps(data, separators=(",", ":")) + ";\n",
        encoding="utf-8", newline="\n")
    import sys
    if "--traces-only" not in sys.argv:
        import sheets
        sounds()
        with TemporaryDirectory(prefix="stickblock-cels-") as temp:
            folder = Path(temp)
            foreground(folder,0,src,117,170,(204,36,1086,582),141,156,170)
            foreground(folder,1,src,182,234,(417,167,811,571),207,220,239)
            foreground(folder,2,src,246,311,(290,0,878,538),283,295,239)
            sheets.build(folder)
