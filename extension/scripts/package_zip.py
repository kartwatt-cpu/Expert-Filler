"""Package the extension folder as a clean, portable zip."""
from __future__ import annotations

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
OUT = ROOT.parent / f"{ROOT.name}-v{MANIFEST['version']}.zip"
SKIP_DIRS = {"__pycache__", ".git", "log"}


def should_skip(path: Path) -> bool:
    relative = path.relative_to(ROOT)
    if any(part in SKIP_DIRS for part in relative.parts):
        return True
    if path.suffix.lower() in {".pyc", ".pyo"}:
        return True
    return False


def main() -> None:
    if OUT.exists():
        OUT.unlink()
    files = sorted(path for path in ROOT.rglob("*") if path.is_file() and not should_skip(path))
    with zipfile.ZipFile(OUT, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            arcname = (Path(ROOT.name) / path.relative_to(ROOT)).as_posix()
            archive.write(path, arcname)
    print(f"wrote {OUT}")
    print(f"{len(files)} files, {OUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
