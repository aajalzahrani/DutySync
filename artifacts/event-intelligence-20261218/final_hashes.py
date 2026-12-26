import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EV = Path(__file__).resolve().parent
CAND = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()

def sha(data): return hashlib.sha256(data).hexdigest().upper()
def save(name, value): (EV / name).write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")

bundles = []
for platform in ("android", "ios"):
    d = EV / f"export-{platform}-final-approval"
    found = list((d / "_expo/static/js" / platform).glob("*.hbc"))
    assert len(found) == 1, (platform, found)
    b = found[0]
    meta = d / "metadata.json"
    bundles.append({"platform":platform,"sourceCommit":CAND,"bundle":b.relative_to(EV).as_posix(),
                    "bundleBytes":b.stat().st_size,"bundleSha256":sha(b.read_bytes()),
                    "metadata":meta.relative_to(EV).as_posix(),"metadataSha256":sha(meta.read_bytes()),
                    "exportLog":f"export-{platform}-final-approval.log"})
save("BUNDLE-HASHES.json", {"candidateCommit":CAND,"exports":bundles,"published":False})

archive = subprocess.check_output(["git", "archive", "--format=zip", CAND], cwd=ROOT)
with zipfile.ZipFile(io.BytesIO(archive)) as z:
    files = [{"path":p,"sha256":sha(z.read(p)),"bytes":len(z.read(p))} for p in z.namelist() if not p.endswith("/")]
save("FILE-SHA256.json", {"candidateCommit":CAND,"files":files,"fileCount":len(files),
                          "sourceArchiveSha256":sha(archive)})
print(json.dumps({"candidate":CAND,"fileCount":len(files),"bundles":bundles}, indent=2))
