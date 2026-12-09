import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
export function openapiSchema(value){
  if(Array.isArray(value))return value.map(openapiSchema);
  if(!value || typeof value!=='object')return value;
  const result=Object.fromEntries(Object.entries(value).filter(([k])=>!k.startsWith('$')).map(([k,v])=>[k,openapiSchema(v)]));
  if(Array.isArray(result.required) && result.required.length===0)delete result.required;
  if(Array.isArray(result.type)){result.nullable=result.type.includes('null');result.type=result.type.find(t=>t!=='null');}
  if(typeof result.exclusiveMinimum==='number'){result.minimum=result.exclusiveMinimum;result.exclusiveMinimum=true;}
  return result;
}
export async function generate(check=false){
  const schema=JSON.parse(await readFile(new URL('../../contracts/schemas/sync-operation-v1.json',import.meta.url),'utf8'));
  const path=new URL('../../contracts/openapi.yaml',import.meta.url),api=JSON.parse(await readFile(path,'utf8'));
  const generated=openapiSchema(schema);
  if(check){if(JSON.stringify(api.components.schemas.Operation)!==JSON.stringify(generated))throw Error('Sync contract is not generated; run bun tools/turso/generate-sync-contract.mjs');}
  else {api.components.schemas.Operation=generated;await writeFile(path,JSON.stringify(api,null,2)+'\n');}
}
if(process.argv[1]===fileURLToPath(import.meta.url))await generate(process.argv.includes('--check'));
