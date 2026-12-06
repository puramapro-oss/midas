#!/usr/bin/env python3
"""Reuse exact verified ciphertext-copy helper with the new backup receipt."""
import contextlib
import hashlib
import io
import json
from pathlib import Path

base = Path(__file__).resolve().parent/'renewal-760adaf'
source = base.parent.parent/'midas-t1-deployment-gate-20261020/copy-and-verify-backup.py'
assert hashlib.sha256(source.read_bytes()).hexdigest() == '23c5d37f235b722238000b528d81f3376f8eed58fc10da50d4111108a64d1d4b'
backup = Path(json.loads((base/'backup.json').read_text())['path'])
assert not (Path.home()/'.local/share/midas/recovery'/backup.name).exists(), 'Exclusive destination required'
output = io.StringIO()
code = 0
try:
    with contextlib.redirect_stdout(output):
        exec(compile(source.read_text(), str(source), 'exec'), {'__file__':str(base/'offsite-copy.py'), '__name__':'__main__'})
except SystemExit as error:
    code = error.code
receipt = json.loads(output.getvalue())
with (base/'offsite.json').open('x') as f:
    json.dump(receipt, f, indent=2)
    f.write('\n')
print(json.dumps(receipt))
raise SystemExit(code)
