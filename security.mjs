import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export function uuid(){return randomUUID()}
function key(){
  const value=process.env.TWLEX_DATA_ENCRYPTION_KEY||'';
  if(!value)throw Object.assign(new Error('Secure storage is not configured. Set TWLEX_DATA_ENCRYPTION_KEY on the server.'),{code:'encryption_not_configured',httpStatus:503});
  let bytes;
  if(/^[a-f0-9]{64}$/i.test(value))bytes=Buffer.from(value,'hex');
  else try{bytes=Buffer.from(value,'base64')}catch{bytes=Buffer.alloc(0)}
  if(bytes.length!==32)throw Object.assign(new Error('TWLEX_DATA_ENCRYPTION_KEY must encode exactly 32 random bytes.'),{code:'encryption_key_invalid',httpStatus:500});
  return bytes;
}
export function encryptBytes(plain){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv),encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);return Buffer.concat([Buffer.from('TWX1'),iv,cipher.getAuthTag(),encrypted])}
export function decryptBytes(value){if(value.subarray(0,4).toString()!=='TWX1')throw new Error('Unsupported encrypted data version');const iv=value.subarray(4,16),tag=value.subarray(16,32),cipher=createDecipheriv('aes-256-gcm',key(),iv);cipher.setAuthTag(tag);return Buffer.concat([cipher.update(value.subarray(32)),cipher.final()])}
export const encryptText=value=>encryptBytes(Buffer.from(String(value),'utf8')).toString('base64');
export const decryptText=value=>decryptBytes(Buffer.from(value,'base64')).toString('utf8');
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export function constantTimeEqual(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
