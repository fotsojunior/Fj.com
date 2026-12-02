import {
  authenticateSupabaseRequest,
  isSafePushEndpoint,
  upsertUserPushSubscription,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }

  const auth = await authenticateSupabaseRequest(req);
  if (!auth) {
    res.status(401).json({ error: 'Session invalide ou expirée.' });
    return;
  }

  const body = (req.body || {}) as {
    subscription?: {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
  };
  const sub = body.subscription;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (
    !isSafePushEndpoint(endpoint) ||
    p256dh.length < 16 ||
    p256dh.length > 512 ||
    authKey.length < 8 ||
    authKey.length > 256
  ) {
    res.status(400).json({ error: 'Abonnement de notification invalide.' });
    return;
  }

  const result = await upsertUserPushSubscription(
    auth.uid,
    { endpoint, p256dh, auth: authKey },
    auth.token
  );
  if (!result.ok) {
    res.status(503).json({ error: result.error || 'Enregistrement impossible.' });
    return;
  }

  res.status(200).json({ ok: true });
}
