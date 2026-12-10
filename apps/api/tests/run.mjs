import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';
const root=await mkdtemp(join(tmpdir(),'proyecta-api-tests-'));
try{
  const result=await Bun.build({entrypoints:[resolve(import.meta.dir,'entry.ts')],outdir:root,target:'browser'});
  if(!result.success)throw new AggregateError(result.logs,'Worker test bundle failed');
  const child=Bun.spawn([process.execPath,'test','--timeout','120000','tests/runtime.test.mjs',...process.argv.slice(2)],{cwd:resolve(import.meta.dir,'..'),env:{...process.env,PROYECTA_TEST_TMP:root},stdout:'inherit',stderr:'inherit'});
  process.exitCode=await child.exited;
}finally{
  const target=resolve(root),rel=relative(resolve(tmpdir()),target);
  if(!rel || !rel.startsWith('proyecta-api-tests-') || rel.startsWith('..'))throw new Error('Unsafe scratch path');
  await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
