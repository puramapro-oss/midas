// Read-only exact-candidate patch gate. Never writes the T1 source or test files.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const here=path.dirname(fileURLToPath(import.meta.url));
const source=path.resolve(here,'../../../../midas-t1-integration-20261012');
const candidate='27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de';
const req=createRequire(path.join(source,'package.json'));
const staging=mkdtempSync('/private/tmp/midas-t7-validation-');
const patch=path.join(here,'ui-corrections.patch');
const names=readFileSync(patch,'utf8').split('\n').filter(l=>l.startsWith('+++ b/')).map(l=>l.slice(6));
for(const name of names){mkdirSync(path.dirname(path.join(staging,name)),{recursive:true});writeFileSync(path.join(staging,name),execFileSync('git',['show',`${candidate}:${name}`],{cwd:source}));}
execFileSync('git',['apply','--check',patch],{cwd:staging});execFileSync('git',['apply',patch],{cwd:staging});
const overlay=new Map(names.map(name=>[path.join(source,name),readFileSync(path.join(staging,name),'utf8')]));
const hash=text=>createHash('sha256').update(text).digest('hex');
const result={candidate,patchSha256:hash(readFileSync(patch)),patchedInputs:Object.fromEntries([...overlay].map(([file,text])=>[path.relative(source,file),hash(text)])),commands:[],typecheck:null,lint:null,react:null};
// Candidate worktree provenance checked independently; verify all compiled sources against Git again.
const ts=req('typescript');
const config=ts.readConfigFile(path.join(source,'tsconfig.json'),ts.sys.readFile);
const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,source,{noEmit:true,incremental:false});
const host=ts.createCompilerHost(parsed.options),read=host.readFile.bind(host);
host.readFile=file=>overlay.get(path.resolve(file))??read(file);
const program=ts.createProgram(parsed.fileNames,parsed.options,host);
const diagnostic=ts.getPreEmitDiagnostics(program);
result.typecheck={diagnostics:diagnostic.map(d=>({file:d.file?.fileName,code:d.code,message:ts.flattenDiagnosticMessageText(d.messageText,'\n')}))};
const {ESLint}=req('eslint');
const eslint=new ESLint({cwd:source});
result.lint=[];
for(const [file,code] of overlay){const results=await eslint.lintText(code,{filePath:file});result.lint.push(...results.map(r=>({file:path.relative(source,r.filePath),errorCount:r.errorCount,warningCount:r.warningCount,messages:r.messages})));}
const configPath=path.join(staging,'vitest.config.mjs');
writeFileSync(configPath,`import {readFileSync} from 'node:fs';\nexport default ${JSON.stringify({root:source,envDir:false,cacheDir:path.join(staging,'vite-cache'),test:{environment:'jsdom',globals:true,include:['src/app/dashboard/paper/paper-ui.test.tsx'],cache:false},resolve:{alias:{'@':path.join(source,'src')}}})};\n` .replace('export default ','const config = ') + `\nconfig.plugins=[{name:'patched-candidate',enforce:'pre',load(id){const files=${JSON.stringify(Object.fromEntries([...overlay.keys()].map(file=>[file,path.join(staging,path.relative(source,file))])))};if(files[id])return readFileSync(files[id],'utf8');}}];export default config;\n`);
const cmd=[path.join(source,'node_modules/vitest/vitest.mjs'),'run','--config',configPath,'--reporter=json','--outputFile='+path.join(here,'react-patch.json')];
result.commands.push([process.execPath,...cmd]);
const run=spawnSync(process.execPath,cmd,{cwd:source,encoding:'utf8',env:{...process.env,NO_COLOR:'1'}});
writeFileSync(path.join(here,'react-patch.log'),run.stdout+run.stderr);result.react={exitCode:run.status};
// Compare all T1 src blobs as used after the gate; reject mutable source drift.
const listed=execFileSync('git',['ls-tree','-r','--name-only',candidate,'--','src'],{cwd:source,encoding:'utf8'}).trim().split('\n');
const mismatches=[];for(const name of listed){if(hash(readFileSync(path.join(source,name)))!==hash(execFileSync('git',['show',`${candidate}:${name}`],{cwd:source})))mismatches.push(name);}
result.sourceDrift=mismatches;
result.pass=diagnostic.length===0&&result.lint.every(r=>r.errorCount===0)&&run.status===0&&mismatches.length===0;
writeFileSync(path.join(here,'patch-validation.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({pass:result.pass,typecheck:diagnostic.length,lint:result.lint,react:result.react,sourceDrift:mismatches}));process.exitCode=result.pass?0:1;
