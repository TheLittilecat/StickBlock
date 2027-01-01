"""Create a loadable extension and a separate GitHub source archive, offline."""
import hashlib
import json
import re
import struct
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
EXTENSION = [
    "manifest.json", "worker.js", "rules.json", "content.js", "picker.js",
    "detector.js", "targets.js", "effects.js", "performer.js", "rig.js", "motion.js",
    "popup.html", "popup.css", "popup.js", "practice.html", "practice.css", "practice.js",
    "filters/NOTICE.txt", "filters/LIBRARIES.txt", "filters/sources.json",
    "filters/network.json", "filters/cosmetic.json", "filters/ghostery.js",
    "filters/selectors.js", "filters/sites.bin",
    *[f"art/icon{n}.png" for n in (16, 32, 48, 128)],
]
BUILD = [
    "package.json", "package-lock.json", "lists/adguard-base.txt", "lists/adguard-chinese.txt",
    "tools/rules.mjs", "tools/cosmetic.mjs", "tools/edge-regex.mjs", "tools/icons.mjs",
]
NOTICES = ["LICENSE", "PRIVACY.md", "安装说明.txt"]
DEVELOPMENT = [
    ".gitattributes", ".gitignore", ".github/workflows/verify.yml",
    "README.md", "CHANGELOG.md", "docs/practice.png", "tools/package.py",
    "tests/check.cjs", "tests/check-ads.cjs", "tests/check-burn.cjs", "tests/check-motion.cjs",
    "tests/check-engine.cjs", "tests/check-upgrade.cjs",
]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(name):
    path = ROOT / name
    require(path.resolve() == path and path.is_file(), f"Missing file or link: {name}")
    data = path.read_bytes()
    require(data, f"Empty file: {name}")
    if path.suffix not in {".bin", ".png"}:
        text = data.decode("utf-8")
        # A hostname followed by /home/ is common in upstream URL filters.
        require(not re.search(r"(?i)(?<![\w.])(?:[a-z]:[\\/]+(?:users|windows)[\\/]|"
                              r"/(?:home|Users)/[\w.-]+/(?:Desktop|Downloads|Documents|Library)/)", text),
                f"Local path: {name}")
    return data


def validate(files):
    manifest = json.loads(files["StickBlock/manifest.json"])
    package = json.loads(files["package.json"])
    lock = json.loads(files["package-lock.json"])
    version = manifest["version"]
    require(re.fullmatch(r"\d+\.\d+\.\d+", version), "Invalid version")
    require(version == package["version"] == lock["version"] == lock["packages"][""]["version"],
            "Manifest and npm versions differ")
    require(package["devDependencies"] == lock["packages"][""]["devDependencies"], "Stale lockfile")
    require(manifest["manifest_version"] == 3, "Manifest V3 required")
    refs = {manifest["background"]["service_worker"], manifest["options_page"],
            manifest["action"]["default_popup"]}
    for section in manifest["content_scripts"]:
        refs.update(section["js"])
    for ruleset in manifest["declarative_net_request"]["rule_resources"]:
        refs.add(ruleset["path"])
    for n, icon in manifest["icons"].items():
        refs.add(icon)
        png = files["StickBlock/" + icon]
        require(png.startswith(b"\x89PNG\r\n\x1a\n") and
                struct.unpack(">II", png[16:24]) == (int(n), int(n)), f"Wrong icon: {icon}")
    for page in ("popup.html", "practice.html"):
        refs.update(re.findall(r'(?:src|href)="([^"]+)"', files["StickBlock/" + page].decode()))
    require(refs <= set(EXTENSION), f"Missing runtime files: {refs - set(EXTENSION)}")
    for ref in re.findall(r"\]\(([^)]+)\)", files["README.md"].decode()):
        require(ref in files or ref.startswith("https://"), f"Broken README link: {ref}")
    report = json.loads(files["StickBlock/filters/sources.json"])
    for source, entry in zip(("base", "chinese"), report["lists"], strict=True):
        text = files[f"lists/adguard-{source}.txt"].decode()
        require(text.startswith("! Checksum: " + entry["checksum"]) and
                f'! Version: {entry["version"]}' in text, "Rule snapshots changed: run npm run build")
    rules = json.loads(files["StickBlock/filters/network.json"])
    require(len(rules) == report["blocks"] + report["allows"] == len({r["id"] for r in rules}),
            "Invalid network rule count or duplicate IDs")
    return version


def archive(name, entries):
    # Fixed order, timestamps and permissions make repeat runs comparable.
    dest = DIST / name
    tmp = dest.with_suffix(".zip.tmp")
    with ZipFile(tmp, "w") as out:
        for filename, data in sorted(entries.items()):
            info = ZipInfo(filename, (2027, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            out.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(tmp) as check:
        require(check.namelist() == sorted(entries) and check.testzip() is None, "ZIP integrity error")
    tmp.replace(dest)
    print(f"{name}: {len(entries)} files, {dest.stat().st_size:,} bytes")
    return hashlib.sha256(dest.read_bytes()).hexdigest() + "  " + name + "\n"


def main():
    # Never recurse through a browser profile, local exports or untracked files.
    runtime = ["StickBlock/" + name for name in EXTENSION]
    files = {key: read(key) for key in runtime + NOTICES + BUILD + DEVELOPMENT}
    version = validate(files)
    DIST.mkdir(exist_ok=True)
    base = "StickBlock-" + version
    install = {key: files[key] for key in runtime + NOTICES}
    # Ship the exact filter sources and build inputs with the install ZIP.
    install.update({"StickBlock/filters/source/" + key: files[key] for key in BUILD})
    source = {f"{base}-source/{key}": data for key, data in files.items()}
    hashes = archive(base + ".zip", install) + archive(base + "-source.zip", source)
    (DIST / "SHA256SUMS.txt").write_text(hashes, encoding="ascii", newline="\n")
    print(hashes, end="")


if __name__ == "__main__":
    main()
