import {
  authenticateSupabaseRequest,
  listUserPushSubscriptions,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }

  const auth = await authenticateSupabaseRequest(req);
  if (!auth) {
    res.status(401).json({ error: 'Session invalide ou expirée.' });
    return;
  }

  const subs = await listUserPushSubscriptions(auth.uid, auth.token);
  res.status(200).json({ subscribed: subs.length > 0, deviceCount: subs.length });
}
