#!/usr/bin/env python3
"""Restore verified offsite ciphertext into the exclusive, networkless runtime."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

BASE = Path(__file__).resolve().parent/'renewal-760adaf'
REMOTE = '/srv/purama-data/midas-technical-closure-f6d3c37-20261027'
SSH = ['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'purama-ovh']
backup = json.loads((BASE/'backup.json').read_text())
recovery = Path.home()/'.local/share/midas/recovery'
key = recovery/'ovh-backup-private.pem'
cert = recovery/'ovh-backup-recipient.pem'
assert key.stat().st_mode & 0o777 == 0o600
os.umask(0o077)
setup = "import os,pathlib;p=pathlib.Path('"+REMOTE+"/postgres-data/recovery-760adaf');p.mkdir(mode=0o700);os.chown(p,105,106)"
subprocess.run(SSH+['python3 -c '+__import__('shlex').quote(setup)], check=True)
for name in ['postgres.dump', 'roles.sql', 'graphql-bootstrap.sql', 'valkey.rdb']:
    item = next(i for i in backup['items'] if i['file']==name+'.cms')
    cipher = recovery/Path(backup['path']).name/item['file']
    assert hashlib.sha256(cipher.read_bytes()).hexdigest()==item['cipher']
    decrypted = subprocess.run(['/opt/homebrew/opt/openssl@3/bin/openssl','cms','-decrypt','-binary','-inform','DER','-in',str(cipher),'-recip',str(cert),'-inkey',str(key)],capture_output=True,check=True).stdout
    assert hashlib.sha256(decrypted).hexdigest()==item['plain']
    destination = REMOTE+'/postgres-data/recovery-760adaf/'+name
    code = "import os,sys,hashlib;os.umask(0o077);p="+repr(destination)+";b=sys.stdin.buffer.read();assert hashlib.sha256(b).hexdigest()=="+repr(item['plain'])+";f=open(p,'xb');f.write(b);f.close();os.chown(p,105,106)"
    subprocess.run(SSH+['python3 -c '+__import__('shlex').quote(code)],input=decrypted,check=True)
    del decrypted
subprocess.run(SSH+['python3 -B '+REMOTE+'/renewal-760adaf/restore-private.py'],check=True)
subprocess.run(['scp','-q',*SSH[1:-1],'purama-ovh:'+REMOTE+'/renewal-760adaf/restore.json',str(BASE/'restore.json')],check=True)
