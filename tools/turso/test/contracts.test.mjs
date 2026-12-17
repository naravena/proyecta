import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import SwaggerParser from '@apidevtools/swagger-parser';
import {openapiSchema,generate} from '../generate-sync-contract.mjs';

test('OpenAPI validates and reserves collaborative transport for F4', async()=>{
  const api=JSON.parse(await readFile(new URL('../../../contracts/openapi.yaml',import.meta.url),'utf8'));
  await SwaggerParser.validate(structuredClone(api));
  for(const [path,methods] of Object.entries(api.paths)) {
    for(const operation of Object.values(methods)) {
      assert.equal(operation['x-phase'],path.startsWith('/sync/')?4:3);
      assert(operation.responses['403']);
      assert(operation.responses['429']);
    }
  }
  const sync=JSON.parse(await readFile(new URL('../../../contracts/schemas/sync-operation-v1.json',import.meta.url),'utf8'));
  await generate(true);
  assert.deepEqual(openapiSchema(sync).properties,api.components.schemas.Operation.properties);
  assert.equal(sync.additionalProperties,false);
  assert(!('actor' in sync.properties));
  assert(sync.required.includes('baseVersion'));
  assert(sync.properties.action.enum.includes('song.sync'));
  assert(sync.allOf[0].oneOf.some(item=>item.properties.action.enum.includes('song.sync') && item.properties.document.required.includes('baseRevision')));
  assert(api.paths['/platform/workspaces']?.get);
  assert(api.paths['/platform/reset']?.post?.parameters?.some(p=>p.name==='Idempotency-Key' && p.required));
  assert(api.paths['/recovery/temporary']?.post);
});
