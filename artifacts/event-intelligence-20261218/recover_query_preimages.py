"""Recover exact source for the 13 historical query fingerprints from review ZIPs."""
import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
rows = json.loads((ROOT / "query-surface-attribution.json").read_text(encoding="utf-8"))["rows"]
pending = {r["file"]: r["protectedQueryFingerprint"] for r in rows}
token = re.compile(r"(\.where\s*\(|\bwhere\s*\(|\.orderBy\s*\(|\borderBy\s*\(|\bcollectionGroup\s*\(|\bstartAfter\s*\(|\bstartAt\s*\(|\bendBefore\s*\(|\bendAt\s*\()")

def fingerprint(data):
    lines = data.decode("utf-8", errors="replace").replace("\r\n", "\n").split("\n")
    selected = set()
    for i, line in enumerate(lines):
        if token.search(line):
            selected.update(range(max(0, i - 2), min(len(lines), i + 3)))
    if not selected:
        return None
    text = "\n".join(lines[i].rstrip() for i in sorted(selected)).strip()
    return hashlib.sha256(text.encode("utf-8")).hexdigest().upper()

found = {}
archives = [p for p in Path(r"C:\Users\abdul\Downloads").glob("*DutySync*.zip")
            if re.search(r"Source|Baseline|Review|Closure|Patch|Current", p.name, re.I)]
for archive in archives:
    if len(found) == len(pending):
        break
    try:
        with zipfile.ZipFile(archive) as z:
            for entry in z.infolist():
                rel = next((f for f in pending if f not in found and
                            (entry.filename.replace("\\", "/") == f or entry.filename.replace("\\", "/").endswith("/" + f))), None)
                if not rel or entry.file_size > 2_000_000:
                    continue
                data = z.read(entry)
                if fingerprint(data) == pending[rel]:
                    found[rel] = {"archive": archive.name, "entry": entry.filename,
                                  "fingerprint": pending[rel], "sha256": hashlib.sha256(data).hexdigest().upper()}
                    output = ROOT / "historical-query-source" / rel
                    output.parent.mkdir(parents=True, exist_ok=True)
                    output.write_bytes(data)
    except zipfile.BadZipFile:
        pass

receipt = {"archivesConsidered": len(archives), "found": found,
           "missing": [rel for rel in pending if rel not in found]}
(ROOT / "historical-query-recovery.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
print(f"found={len(found)}/{len(pending)}")
for rel in receipt["missing"]:
    print("MISSING", rel)
