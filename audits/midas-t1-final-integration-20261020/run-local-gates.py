"""Local integration gates without provider credentials or shared service writes."""
from pathlib import Path
import datetime, json, os, re, subprocess, time
base=Path(__file__).resolve().parent
worktree=base.parents[1]
node="/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node"
env={k:os.environ[k] for k in ("HOME","PATH","TMPDIR","LANG","SHELL") if k in os.environ}
env.update({"LIVE_TRADING_ENABLED":"false","MIDAS_D2_DECISION":"A","NIYAMA_LIVE_EXECUTION":"DENIED","NEXT_TELEMETRY_DISABLED":"1"})
tests=sorted(str(p.relative_to(worktree)) for p in (worktree/"src").rglob("*.test.ts"))
commands=[
 ("typescript",[node,"node_modules/typescript/bin/tsc","--noEmit"]),
 ("lint",[node,"node_modules/eslint/bin/eslint.js","src","deploy/ovh","test"]),
 ("unit",[node,"--experimental-strip-types","--experimental-test-module-mocks","--import","./test/register-test-loader.mjs","--test","--test-concurrency=2","--test-reporter=tap",*tests]),
 ("vitest",[node,"node_modules/vitest/vitest.mjs","run","--maxWorkers=2"]),
]
results={"started_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"provider_credentials_loaded":False,"orders_sent":0,"gates":{}}
for name,command in commands:
 start=time.monotonic()
 with (base/(name+".log")).open("w") as out:
  result=subprocess.run(command,cwd=worktree,env=env,stdout=out,stderr=subprocess.STDOUT)
 raw=(base/(name+".log")).read_text()
 item={"exit_code":result.returncode,"status":"PASS" if result.returncode==0 else "FAIL","seconds":round(time.monotonic()-start,2),"log":name+".log"}
 if name=="unit":
  item["files"]=len(tests)
  for key in ("tests","pass","fail","skipped"):
   found=re.findall(r"^# "+key+r" (\d+)$",raw,re.M)
   if found:item[key]=int(found[-1])
 results["gates"][name]=item
 (base/"local-gates.json").write_text(json.dumps(results,indent=2)+"\n")
 print(json.dumps({name:item}),flush=True)
raise SystemExit(0 if all(v["exit_code"]==0 for v in results["gates"].values()) else 1)
