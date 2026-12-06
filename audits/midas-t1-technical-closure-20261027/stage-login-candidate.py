from pathlib import Path
import subprocess,shutil,os,json,hashlib,datetime
R=Path('/srv/purama-data/midas-technical-closure-f6d3c37-20261027')
SHA='760adaf0c8192256fbff002344f119253efcc7ef'
old=R/'e2e-work/source';new=R/'e2e-work/source-760adaf'
assert shutil.disk_usage(R).free>30*1024**3
assert not new.exists()
def git(*args,cwd=old):return subprocess.check_output(['git','-c','safe.directory='+str(cwd),*args],cwd=cwd,text=True).strip()
assert git('rev-parse','HEAD')=='f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5'
subprocess.run(['runc','--root',str(R/'runc-state'),'exec','--user','1000:1000','--cwd','/work','midas-t01-closure-e2e','/usr/bin/git','clone','--no-checkout','/work/source','/work/source-760adaf'],check=True)
git('fetch',str(R/'login-candidate.bundle'),'HEAD',cwd=new)
git('checkout','--detach',SHA,cwd=new)
assert not git('status','--porcelain',cwd=new)
assert git('rev-parse','HEAD^{tree}',cwd=new)=='d543d08e257ac086a0f4b659665dea23bdf0d80a'
assert (old/'package-lock.json').read_bytes()==(new/'package-lock.json').read_bytes()
(new/'node_modules').symlink_to('../source/node_modules',target_is_directory=True)
# Reuse exact installed dependencies. Keep the previous source and build untouched.
for root,dirs,files in os.walk(new,followlinks=False):
 os.chown(root,1000,1000)
 for name in dirs+files:os.chown(Path(root)/name,1000,1000,follow_symlinks=False)
receipt={'status':'PASS','checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'candidate':SHA,'tree':git('rev-parse','HEAD^{tree}',cwd=new),'clean':not git('status','--porcelain',cwd=new),'source':str(new),'prior_source_preserved':True,'dependency_lock_identical':True,'bundle_sha256':hashlib.sha256((R/'login-candidate.bundle').read_bytes()).hexdigest(),'new_session':False}
(R/'login-candidate-staging.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
