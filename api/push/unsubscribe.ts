import {
  authenticateSupabaseRequest,
  deleteUserPushSubscription,
  parseJsonBody,
  sendJson,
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

    const body = (await parseJsonBody(req)) as { endpoint?: unknown };
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    await deleteUserPushSubscription(auth.uid, endpoint, auth.token);
    sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error('push unsubscribe error:', err);
    sendJson(res, 500, { error: 'Erreur lors de la désactivation push.' });
  }
}
