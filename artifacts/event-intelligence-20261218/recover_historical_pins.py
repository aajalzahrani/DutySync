"""Targeted read-only search for protected source preimages in prior review ZIPs."""
import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOWNLOADS = Path(r"C:\Users\abdul\Downloads")
rows = json.loads((ROOT / "protected-gate-attribution.json").read_text(encoding="utf-8"))["rows"]
pending = {row["file"]: row["protectedSha256"] for row in rows if not row.get("protectedSourceCommit")}
found = {}
errors = []
archives = [p for p in DOWNLOADS.glob("*DutySync*.zip") if re.search(r"Source|Baseline|Review|Closure|Patch|Current", p.name, re.I)]
for archive in archives:
    try:
        with zipfile.ZipFile(archive) as z:
            for entry in z.infolist():
                path = entry.filename.replace("\\", "/")
                target = next((rel for rel in pending if path == rel or path.endswith("/" + rel)), None)
                if not target or target in found or entry.file_size > 2_000_000:
                    continue
                data = z.read(entry)
                variants = {"raw": data, "lf": data.replace(b"\r\n", b"\n")}
                variants["crlf"] = variants["lf"].replace(b"\n", b"\r\n")
                for transform, value in variants.items():
                    if hashlib.sha256(value).hexdigest().upper() == pending[target]:
                        found[target] = {"archive": archive.name, "entry": entry.filename,
                                         "transform": transform, "sha256": pending[target]}
                        output = ROOT / "historical-protected-source" / target
                        output.parent.mkdir(parents=True, exist_ok=True)
                        output.write_bytes(value)
                        break
    except Exception as exc:
        errors.append({"archive": archive.name, "error": type(exc).__name__})

receipt = {"archivesInspected": len(archives), "found": found,
           "missing": [rel for rel in pending if rel not in found], "archiveErrors": errors}
(ROOT / "historical-archive-recovery.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
print(f"found={len(found)}/{len(pending)} archives={len(archives)} errors={len(errors)}")
for rel in receipt["missing"]:
    print("MISSING", rel)
