const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(body, status, origin) {
  const headers = new Headers(JSON_HEADERS);
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Max-Age', '600');
    headers.set('Vary', 'Origin');
  }
  return new Response(body == null ? null : JSON.stringify(body), { status, headers });
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  return origin && allowed.includes(origin) ? origin : null;
}

async function authenticate(request, env) {
  const authorization = request.headers.get('Authorization') || '';
  const match = authorization.match(/^Bearer ([A-Za-z0-9._~-]+)$/);
  if (!match) return null;

  const url = new URL('https://identitytoolkit.googleapis.com/v1/accounts:lookup');
  url.searchParams.set('key', env.FIREBASE_API_KEY);
  const result = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: match[1] })
  });
  if (!result.ok) return null;

  const payload = await result.json();
  const user = payload.users && payload.users[0];
  if (!user || user.localId == null || user.disabled === true || user.emailVerified !== true) return null;
  return user.localId;
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    if (!origin) return response({ error: 'origin_not_allowed' }, 403);
    if (request.method === 'OPTIONS') return response(null, 204, origin);
    if (request.method !== 'POST') return response({ error: 'method_not_allowed' }, 405, origin);
    if (!env.FIREBASE_API_KEY || !env.TURN_KEY_ID || !env.TURN_API_TOKEN) {
      return response({ error: 'turn_service_not_configured' }, 503, origin);
    }

    let uid;
    try {
      uid = await authenticate(request, env);
    } catch (error) {
      console.error('Firebase token verification failed', error);
      return response({ error: 'authentication_service_unavailable' }, 503, origin);
    }
    if (!uid) return response({ error: 'unauthorized' }, 401, origin);

    try {
      const { success } = await env.TURN_RATE_LIMITER.limit({ key: uid });
      if (!success) return response({ error: 'rate_limited' }, 429, origin);

      const upstream = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.TURN_API_TOKEN}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ ttl: 86400, customIdentifier: uid })
        }
      );
      if (!upstream.ok) {
        console.error('Cloudflare TURN credential request failed', upstream.status);
        return response({ error: 'turn_credentials_unavailable' }, 502, origin);
      }

      const credentials = await upstream.json();
      if (!Array.isArray(credentials.iceServers) || credentials.iceServers.length === 0) {
        console.error('Cloudflare TURN returned an invalid ICE server list');
        return response({ error: 'invalid_turn_response' }, 502, origin);
      }
      return response({ iceServers: credentials.iceServers }, 200, origin);
    } catch (error) {
      console.error('TURN credential issuance failed', error);
      return response({ error: 'turn_service_unavailable' }, 503, origin);
    }
  }
};
