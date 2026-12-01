"""Fetch the original Microsoft Selawik 1.01 release, verified against Homebrew's checksum."""
from pathlib import Path, PurePosixPath
from urllib.request import urlopen, Request
import hashlib, io, zipfile

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "fonts" / "selawik"
URL = "https://github.com/microsoft/Selawik/releases/download/1.01/Selawik_Release.zip"
SHA = "3f62c51e05e3b5a1e6241cf92a371f0be2ea1183aa87b30718bbd40832a8d423"
FILES = ("selawk.ttf", "selawkb.ttf", "selawkl.ttf", "selawksb.ttf", "selawksl.ttf")
LICENSE = "https://raw.githubusercontent.com/microsoft/Selawik/1.01/LICENSE.txt"

def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "PLAY-ME-font-build"}), timeout=45) as res:
        return res.read()

OUT.mkdir(parents=True, exist_ok=True)
data = fetch(URL)
if hashlib.sha256(data).hexdigest() != SHA:
    raise RuntimeError("Selawik release checksum mismatch")
with zipfile.ZipFile(io.BytesIO(data)) as archive:
    for name in FILES:
        matches = [p for p in archive.namelist() if PurePosixPath(p).name.lower() == name]
        if len(matches) != 1:
            raise RuntimeError("Unexpected Selawik archive: " + name)
        font = archive.read(matches[0])
        if font[:4] != b"\x00\x01\x00\x00":
            raise RuntimeError("Invalid TrueType font: " + name)
        (OUT / name).write_bytes(font)
    license_files = [p for p in archive.namelist() if PurePosixPath(p).name.lower() in ("license.txt", "ofl.txt")]
    if license_files:
        license_text = archive.read(license_files[0])
    else:
        license_text = fetch(LICENSE)
    if b"OPEN FONT LICENSE" not in license_text.upper():
        raise RuntimeError("Selawik license missing")
    (OUT / "LICENSE.txt").write_bytes(license_text)
print("Selawik 1.01 verified and ready.")
