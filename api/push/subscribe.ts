import {
  authenticateSupabaseRequest,
  isSafePushEndpoint,
  parseJsonBody,
  sendJson,
  upsertUserPushSubscription,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils.js';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const auth = await authenticateSupabaseRequest(req);
    if (!auth) {
      sendJson(res, 401, { error: 'Session invalide ou expirée.' });
      return;
    }

    const body = (await parseJsonBody(req)) as {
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
      sendJson(res, 400, { error: 'Abonnement de notification invalide.' });
      return;
    }

    const result = await upsertUserPushSubscription(
      auth.uid,
      { endpoint, p256dh, auth: authKey },
      auth.token
    );
    if (!result.ok) {
      sendJson(res, 503, { error: result.error || 'Enregistrement impossible.' });
      return;
    }

    sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error('push subscribe error:', err);
    sendJson(res, 500, { error: "Impossible d'enregistrer cet appareil pour les notifications." });
  }
}
