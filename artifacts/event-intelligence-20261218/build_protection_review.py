"""Build a source-backed three-way review; never changes a release contract."""
import difflib
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
BASE = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
contract = json.loads((ROOT / "scripts/firebase-production-release-gate.contract.json").read_text(encoding="utf-8"))
old_rows = {row["file"]: row for row in json.loads((OUT / "protected-gate-attribution.json").read_text(encoding="utf-8"))["rows"]}
archives = json.loads((OUT / "historical-archive-recovery.json").read_text(encoding="utf-8"))["found"]

def sha(data):
    return hashlib.sha256(data).hexdigest().upper()

def git_source(commit, rel):
    return subprocess.check_output(["git", "show", f"{commit}:{rel}"], cwd=ROOT)

def variants(data):
    lf = data.replace(b"\r\n", b"\n")
    return {"raw": data, "lf": lf, "crlf": lf.replace(b"\n", b"\r\n")}

def normalized_text(data):
    return data.decode("utf-8", errors="replace").replace("\r\n", "\n").splitlines(keepends=True)

records = []
for rel, historical_hash in contract["protectedFiles"].items():
    candidate = (ROOT / rel).read_bytes()
    active = git_source(BASE, rel)
    if sha(candidate) == historical_hash:
        continue
    if rel in archives:
        historical = (OUT / "historical-protected-source" / rel).read_bytes()
        source = {"kind": "review_zip", **archives[rel]}
    elif any(sha(value) == historical_hash for value in variants(active).values()):
        transform, historical = next((name, value) for name, value in variants(active).items() if sha(value) == historical_hash)
        source = {"kind": "active_b138_git", "commit": BASE, "transform": transform}
    else:
        commit = old_rows.get(rel, {}).get("protectedSourceCommit")
        if not commit:
            raise RuntimeError(f"Historical source missing: {rel}")
        options = variants(git_source(commit, rel))
        match = next(((name, value) for name, value in options.items() if sha(value) == historical_hash), None)
        if not match:
            raise RuntimeError(f"Historical Git blob differs: {rel}")
        source = {"kind": "git", "commit": commit, "transform": match[0]}
        historical = match[1]
        output = OUT / "historical-protected-source" / rel
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(historical)
    if sha(historical) != historical_hash:
        raise RuntimeError(f"Historical pin mismatch: {rel}")
    historical_file = OUT / "historical-protected-source" / rel
    historical_file.parent.mkdir(parents=True, exist_ok=True)
    historical_file.write_bytes(historical)
    relation = "active_b138_exact" if candidate == active else (
        "line_endings_only" if normalized_text(candidate) == normalized_text(active) else "candidate_semantic_change")
    patch_dir = OUT / "protection-review" / "patches"
    patch_path = patch_dir / (rel + ".patch")
    patch_path.parent.mkdir(parents=True, exist_ok=True)
    old_to_active = "".join(difflib.unified_diff(normalized_text(historical), normalized_text(active),
        fromfile="historical/" + rel, tofile="active-b138/" + rel))
    active_to_candidate = "".join(difflib.unified_diff(normalized_text(active), normalized_text(candidate),
        fromfile="active-b138/" + rel, tofile="candidate/" + rel))
    patch_path.write_text(old_to_active + ("\n" if old_to_active and active_to_candidate else "") + active_to_candidate,
                          encoding="utf-8")
    records.append({"file": rel, "historicalSha256": historical_hash, "activeB138Sha256": sha(active),
        "candidateSha256": sha(candidate), "historicalSource": source,
        "historicalToActivePatch": str(patch_path.relative_to(OUT)).replace("\\", "/"),
        "activeToCandidate": relation, "candidateChangesQuerySurface": False,
        "approvalRationale": "Published B138 source" if relation != "candidate_semantic_change" else "Candidate change requires targeted review and tests"})

receipt = {"kind": "B138_THREE_WAY_PROTECTED_SOURCE_REVIEW", "activeCommit": BASE,
    "mismatchCount": len(records), "historicalSourcesRecovered": len(records),
    "candidateSemanticChanges": [row["file"] for row in records if row["activeToCandidate"] == "candidate_semantic_change"],
    "rows": records}
(OUT / "protection-review" / "THREE-WAY-REGISTER.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
print(f"reviewed={len(records)} sources={len(records)} semantic_candidate={len(receipt['candidateSemanticChanges'])}")
