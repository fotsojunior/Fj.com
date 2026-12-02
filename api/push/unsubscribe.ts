import {
  authenticateSupabaseRequest,
  deleteUserPushSubscription,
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

  const body = (req.body || {}) as { endpoint?: unknown };
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  await deleteUserPushSubscription(auth.uid, endpoint, auth.token);
  res.status(200).json({ ok: true });
}
