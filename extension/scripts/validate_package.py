"""Validate the extension archive produced by package_zip.py."""
from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
ARCHIVE = ROOT.parent / f"{ROOT.name}-v{MANIFEST['version']}.zip"


def main() -> int:
    if not ARCHIVE.is_file():
        print(f"package not found: {ARCHIVE}", file=sys.stderr)
        return 1

    with zipfile.ZipFile(ARCHIVE) as archive:
        names = set(archive.namelist())
        expected_manifest = f"{ROOT.name}/manifest.json"
        if expected_manifest not in names:
            print(f"manifest missing from package: {expected_manifest}", file=sys.stderr)
            return 1
        if any(name.startswith(f"{ROOT.name}/log/") for name in names):
            print("runtime logs must not be included in the package", file=sys.stderr)
            return 1

    print(f"package validated: {ARCHIVE.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
