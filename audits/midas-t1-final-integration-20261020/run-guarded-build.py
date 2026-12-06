"""Reserve shared heavy slot for one pinned MIDAS source staging and image build."""
import datetime, fcntl, json, os, subprocess, sys
from pathlib import Path
base=Path(__file__).resolve().parent
worktree=base.parents[1]
gate=Path('/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/SEMAPHORE_HEAVY.json')
pin=json.loads((base/'candidate-pin.json').read_text())
holder={'owner':'MIDAS T1','task':'MIDAS-T1-FINAL-INTEGRATION-20261020:OVH-IMAGE-ONLY','pid':os.getpid(),'started_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'candidate':pin['candidate'],'command':'pinned MIDAS image build only; no deployment','worktree':str(worktree)}
with gate.open('r+') as stream:
 fcntl.flock(stream,fcntl.LOCK_EX);state=json.load(stream)
 if state['holders']:print('BLOCKED_HEAVY_GATE_OCCUPIED');sys.exit(2)
 state['holders'].append(holder);stream.seek(0);json.dump(state,stream,indent=2);stream.write('\n');stream.truncate();stream.flush();os.fsync(stream.fileno())
try:
 env={k:os.environ[k] for k in ('HOME','PATH','TMPDIR','LANG','SHELL') if k in os.environ};env['PURAMA_HEAVY_SLOTS']='1'
 stage=subprocess.run([sys.executable,str(base/'stage-release.py')],cwd=worktree,env=env)
 if stage.returncode:sys.exit(stage.returncode)
 command=[str(Path.home()/'.purama-perf/bin/purama-heavy'),sys.executable,str(base/'run-build.py')]
 result=subprocess.run(command,cwd=worktree,env=env)
 sys.exit(result.returncode)
finally:
 with gate.open('r+') as stream:
  fcntl.flock(stream,fcntl.LOCK_EX);state=json.load(stream);state['holders']=[x for x in state['holders'] if x!=holder]
  stream.seek(0);json.dump(state,stream,indent=2);stream.write('\n');stream.truncate();stream.flush();os.fsync(stream.fileno())
