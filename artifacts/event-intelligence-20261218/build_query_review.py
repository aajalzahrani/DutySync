"""Produce exact source and query diffs for historical versus active B138."""
import difflib
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
BASE = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
rows = json.loads((OUT / "query-surface-attribution.json").read_text(encoding="utf-8"))["rows"]
records = []
for row in rows:
    rel = row["file"]
    historical = (OUT / "historical-query-source" / rel).read_bytes()
    active = subprocess.check_output(["git", "show", f"{BASE}:{rel}"], cwd=ROOT)
    candidate = (ROOT / rel).read_bytes()
    text = lambda b: b.decode("utf-8", errors="replace").replace("\r\n", "\n").splitlines(keepends=True)
    full_patch = "".join(difflib.unified_diff(text(historical), text(active),
        fromfile="historical/" + rel, tofile="active-b138/" + rel))
    candidate_patch = "".join(difflib.unified_diff(text(active), text(candidate),
        fromfile="active-b138/" + rel, tofile="candidate/" + rel))
    patch = OUT / "protection-review" / "query-patches" / (rel + ".patch")
    patch.parent.mkdir(parents=True, exist_ok=True)
    patch.write_text(full_patch + ("\n" if full_patch and candidate_patch else "") + candidate_patch,
                     encoding="utf-8")
    if candidate_patch:
        raise RuntimeError(f"Candidate query file changed semantically: {rel}")
    records.append({"file": rel, "historicalQueryFingerprint": row["protectedQueryFingerprint"],
        "activeB138QueryFingerprint": row["currentQueryFingerprint"],
        "historicalSourceSha256": hashlib.sha256(historical).hexdigest().upper(),
        "activeB138SourceSha256": hashlib.sha256(active).hexdigest().upper(),
        "candidateSourceSha256": hashlib.sha256(candidate).hexdigest().upper(),
        "candidateVsActive": "byte_identical" if candidate == active else "line_endings_only",
        "sourcePatch": str(patch.relative_to(OUT)).replace("\\", "/"),
        "candidateQueryChanged": False})

receipt = {"kind": "B138_THREE_WAY_QUERY_REVIEW", "activeCommit": BASE,
    "count": len(records), "candidateQueryChanges": 0, "rows": records}
(OUT / "protection-review" / "QUERY-SURFACE-REGISTER.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
print(f"query_surfaces={len(records)} candidate_semantic_changes=0")
