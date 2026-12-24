/**
 * Eşitleme kodu: 128 bit rastgele sayı, okunur harflerle. Kasa adı, erişim anahtarı ve şifreleme anahtarı bundan türetilir.
 * Kod sunucuya hiç gönderilmez; sunucu yalnız türetilmiş kasa adını ve erişim anahtarını görür.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 28

export interface Keys { vault: string; token: string; data: CryptoKey; ids: CryptoKey }

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
const utf8 = (s: string) => new TextEncoder().encode(s)

/** 26 harf sayı, 2 harf sağlama: yanlış yazılan kod internete çıkmadan anlaşılır. */
function checksum(value: bigint) {
  const rest = Number(value % 1021n)
  return ALPHABET[rest >> 5]! + ALPHABET[rest & 31]!
}
export function newCode(random = crypto.getRandomValues(new Uint8Array(16))) {
  const value = BigInt('0x' + hex(random))
  let text = ''
  for (let i = 25; i >= 0; i--) text += ALPHABET[Number(value >> BigInt(i * 5) & 31n)]
  return (text + checksum(value)).match(/.{4}/g)!.join('-')
}
export function parseCode(input: string): Uint8Array<ArrayBuffer> {
  const text = input.toUpperCase().replace(/İ/g, 'I').replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  const digits = [...text].map(c => ALPHABET.indexOf(c))
  let value = 0n
  for (const d of digits.slice(0, 26)) value = value * 32n + BigInt(Math.max(d, 0))
  if (text.length !== LENGTH || digits.includes(-1) || value >> 128n || checksum(value) !== text.slice(26)) throw new Error('Eşitleme kodu eksik ya da yanlış yazılmış.')
  return Uint8Array.from(value.toString(16).padStart(32, '0').match(/../g)!, b => parseInt(b, 16))
}

export async function deriveKeys(code: string): Promise<Keys> {
  const root = await crypto.subtle.importKey('raw', parseCode(code), 'HKDF', false, ['deriveBits', 'deriveKey'])
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8('portfoy-esitleme-1'), info: utf8(info) })
  const [vault, token, data, ids] = await Promise.all([
    crypto.subtle.deriveBits(from('kasa'), root, 128), crypto.subtle.deriveBits(from('erisim'), root, 256),
    crypto.subtle.deriveKey(from('veri'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveKey(from('kimlik'), root, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
  ])
  return { vault: hex(vault), token: hex(token), data, ids }
}

export const recordId = async (keys: Keys, key: string) => hex(await crypto.subtle.sign('HMAC', keys.ids, utf8(key)))

/** Kaydın kimliği şifreye bağlıdır: sunucu bir kaydın gövdesini başkasının yerine koyamaz. */
export async function seal(keys: Keys, id: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(id) }, keys.data, utf8(text)))
  let s = String.fromCharCode(...iv)
  for (let i = 0; i < body.length; i += 0x8000) s += String.fromCharCode(...body.subarray(i, i + 0x8000))
  return btoa(s)
}
export async function open(keys: Keys, id: string, data: string) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: utf8(id) }, keys.data, bytes.subarray(12)))
}
