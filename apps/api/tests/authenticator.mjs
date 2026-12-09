import {createPrivateKey,sign,createHash,randomBytes} from 'node:crypto';
import {isoCBOR} from '@simplewebauthn/server/helpers';

// Test-only virtual ES256 authenticator: standard CBOR and Node's crypto signer.
// Production verification is unchanged SimpleWebAuthn running inside workerd.
const b64=data=>Buffer.from(data).toString('base64url');
const rpHash=rp=>createHash('sha256').update(rp).digest();
export async function authenticator(user){
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
  const privateKey=createPrivateKey({key:jwk,format:'jwk'});
  const rawId=randomBytes(32),id=b64(rawId);
  const cose=isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
  return {
    id,
    register(challenge,{origin='https://proyecta.test',rp='proyecta.test',uv=true}={}){
      const client=Buffer.from(JSON.stringify({type:'webauthn.create',challenge,origin,crossOrigin:false}));
      const length=Buffer.alloc(2);length.writeUInt16BE(rawId.length);
      const authData=Buffer.concat([rpHash(rp),Buffer.from([uv?0x45:0x41]),Buffer.alloc(4),Buffer.alloc(16),length,rawId,cose]);
      const attestation=isoCBOR.encode(new Map([['fmt','none'],['authData',new Uint8Array(authData)],['attStmt',new Map()]]));
      return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:b64(client),attestationObject:b64(attestation),transports:['internal']}};
    },
    authenticate(challenge,{origin='https://proyecta.test',rp='proyecta.test',uv=true,counter=1}={}){
      const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin,crossOrigin:false}));
      const count=Buffer.alloc(4);count.writeUInt32BE(counter);
      const authData=Buffer.concat([rpHash(rp),Buffer.from([uv?0x05:0x01]),count]);
      const signature=sign('sha256',Buffer.concat([authData,createHash('sha256').update(client).digest()]),{key:privateKey,dsaEncoding:'der'});
      return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:b64(client),authenticatorData:b64(authData),signature:b64(signature),userHandle:b64(Buffer.from(user))}};
    },
  };
}
