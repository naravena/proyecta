import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,relative} from 'node:path';
const root=await mkdtemp(join(tmpdir(),'proyecta-api-tests-'));
try{
  const result=await Bun.build({entrypoints:[resolve(import.meta.dir,'entry.ts')],outdir:root,target:'node'});
  if(!result.success)throw new AggregateError(result.logs,'Worker test bundle failed');
  const report=process.env.PROYECTA_JUNIT_PATH || (process.env.PROYECTA_TEST_ARTIFACTS_DIR ? join(process.env.PROYECTA_TEST_ARTIFACTS_DIR,'api-workerd.junit.xml') : '');
  const junitPath=report ? resolve(report) : '';
  if(junitPath){
    await mkdir(dirname(junitPath),{recursive:true});
    await writeFile(junitPath,'');
  }
  const reporterArgs=junitPath ? ['--reporter=junit',`--reporter-outfile=${junitPath}`] : [];
  const child=Bun.spawn([process.execPath,'test','--timeout','120000',...reporterArgs,'tests/runtime.test.mjs',...process.argv.slice(2)],{cwd:resolve(import.meta.dir,'..'),env:{...process.env,PROYECTA_TEST_TMP:root},stdout:'inherit',stderr:'inherit'});
  process.exitCode=await child.exited;
  if(junitPath && (await Bun.file(junitPath).stat()).size===0){
    throw new Error('Bun Test did not write the JUnit report');
  }
}finally{
  const target=resolve(root),rel=relative(resolve(tmpdir()),target);
  if(!rel || !rel.startsWith('proyecta-api-tests-') || rel.startsWith('..'))throw new Error('Unsafe scratch path');
  await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
