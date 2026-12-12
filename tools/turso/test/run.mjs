import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';

// libSQL's native binding can retain Windows file handles until process exit.
// Run all assertions unchanged in a child; clean only our scratch tree afterwards.
const root=await mkdtemp(join(tmpdir(),'proyecta-tools-tests-'));
try {
  const junitPath=process.env.PROYECTA_JUNIT_PATH || (process.env.PROYECTA_TEST_ARTIFACTS_DIR ? join(process.env.PROYECTA_TEST_ARTIFACTS_DIR,'turso-tools.junit.xml') : '');
  const reporterArgs=junitPath ? ['--reporter=junit',`--reporter-outfile=${junitPath}`] : [];
  const child=Bun.spawn([process.execPath,'test',...reporterArgs,'test/schema.test.mjs','test/initial-import.test.mjs','test/ecosystem.test.mjs','test/contracts.test.mjs'],{
    cwd:resolve(import.meta.dir,'..'),env:{...process.env,PROYECTA_TEST_TMP:root},stdout:'inherit',stderr:'inherit',
  });
  process.exitCode=await child.exited;
} finally {
  const target=resolve(root);
  const rel=relative(resolve(tmpdir()),target);
  if(!rel || rel.startsWith('..') || !rel.startsWith('proyecta-tools-tests-')) throw new Error('Unsafe scratch path');
  await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
