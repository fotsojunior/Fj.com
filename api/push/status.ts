import {
  authenticateSupabaseRequest,
  listUserPushSubscriptions,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils.js';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  try {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const auth = await authenticateSupabaseRequest(req);
    if (!auth) {
      sendJson(res, 401, { error: 'Session invalide ou expirée.' });
      return;
    }

    const subs = await listUserPushSubscriptions(auth.uid, auth.token);
    sendJson(res, 200, { subscribed: subs.length > 0, deviceCount: subs.length });
  } catch (err) {
    console.error('push status error:', err);
    sendJson(res, 500, { error: 'Erreur serveur push.' });
  }
}
