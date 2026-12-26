import hashlib
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
files = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode('utf-8').split('\0')
selected = [name for name in files if name and (name.startswith(('app/', 'functions/', 'scripts/', 'assets/'))
           or name in ('app.json', 'eas.json', 'package.json', 'package-lock.json', 'babel.config.js', 'metro.config.js'))]
rows = [{'path': name, 'sha256': hashlib.sha256((root / name).read_bytes()).hexdigest().upper()} for name in selected]
result = {'commit': commit, 'sourceFiles': len(rows), 'files': rows}
(out / 'B138-PRODUCTION-OTA-SOURCE-MANIFEST.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
patch = subprocess.check_output(['git', 'diff', '--binary', 'f0c862e69283c97449179decd36fe87108aaebb9', commit,
                                 '--', 'scripts/'], cwd=root)
(out / 'B138-PRODUCTION-OTA-CUMULATIVE-DIFF.patch').write_bytes(patch)
print(commit, len(rows), len(patch))
