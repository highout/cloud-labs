const LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

export async function userFromRequest(request, env) {
  const auth = request.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { uid: null, status: 401, error: 'потрібен заголовок Authorization: Bearer <token>' };
  }

  const idToken = match[1].trim();
  const apiKey = env.FIREBASE_API_KEY;
  if (!apiKey) {
    return { uid: null, status: 500, error: 'не налаштовано FIREBASE_API_KEY' };
  }

  const res = await fetch(`${LOOKUP_URL}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });

  if (!res.ok) {
    return { uid: null, status: 401, error: 'недійсний або прострочений ID token' };
  }

  const data = await res.json();
  const user = data?.users?.[0];
  if (!user?.localId) {
    return { uid: null, status: 401, error: 'користувача не знайдено' };
  }

  const validUntil = Number(user.validSince || 0);
  const parts = idToken.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(
        atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
      );
      const nowSec = Math.floor(Date.now() / 1000);
      if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
        return { uid: null, status: 401, error: 'строк дії токена минув' };
      }
      if (validUntil && typeof payload.iat === 'number' && payload.iat < validUntil) {
        return { uid: null, status: 401, error: 'токен відкликано' };
      }
    } catch {
      return { uid: null, status: 401, error: 'пошкоджений JWT payload' };
    }
  }

  return {
    uid: user.localId,
    email: user.email || null,
    status: 200,
  };
}