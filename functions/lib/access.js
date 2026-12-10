function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function decodeJson(value) { return JSON.parse(new TextDecoder().decode(decodeBase64Url(value))); }
export async function verifyAccessJwt(token, env) {
  try {
    if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
    const [headerPart, payloadPart, signaturePart] = token.split('.');
    if (!headerPart || !payloadPart || !signaturePart) return null;
    const header = decodeJson(headerPart), claims = decodeJson(payloadPart);
    if (header.alg !== 'RS256' || !header.kid) return null;
    const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, '');
    if (claims.iss !== issuer || !Array.isArray(claims.aud) || !claims.aud.includes(env.ACCESS_AUD)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now + 60)) return null;
    const keysResponse = await fetch(`${issuer}/cdn-cgi/access/certs`, { headers: { Accept: 'application/json' } });
    if (!keysResponse.ok) return null;
    const jwks = await keysResponse.json();
    const jwk = jwks.keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) return null;
    const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, decodeBase64Url(signaturePart), signed);
    return valid ? { email: claims.email || claims.common_name || '' } : null;
  } catch (_) { return null; }
}
