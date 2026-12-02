import {
  ALLOWED_PUSH_TYPES,
  authenticateSupabaseRequest,
  configureWebPush,
  deliverPushRows,
  listUserPushSubscriptions,
  sanitizeNotificationPath,
  SUPABASE_SERVICE_ROLE_KEY,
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

  const pushConfigured = configureWebPush();
  if (!pushConfigured) {
    res.status(503).json({ error: 'Service push non configuré (clés VAPID manquantes).' });
    return;
  }

  const body = (req.body || {}) as {
    recipientUid?: unknown;
    type?: unknown;
    title?: unknown;
    body?: unknown;
    url?: unknown;
    tag?: unknown;
    relatedId?: unknown;
    senderName?: unknown;
  };

  const recipientUid = typeof body.recipientUid === 'string' ? body.recipientUid.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(recipientUid) || recipientUid === auth.uid) {
    res.status(400).json({ error: 'Destinataire invalide.' });
    return;
  }

  const type = typeof body.type === 'string' ? body.type.trim() : '';
  if (!ALLOWED_PUSH_TYPES.has(type)) {
    res.status(400).json({ error: 'Type de notification non reconnu.' });
    return;
  }

  if (!SUPABASE_SERVICE_ROLE_KEY) {
    res.status(200).json({ ok: true, sent: 0, pruned: 0 });
    return;
  }

  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 120)
      : 'FJ Cameroun';
  const notifBody =
    typeof body.body === 'string' && body.body.trim()
      ? body.body.trim().slice(0, 240)
      : 'Nouvelle activité sur FJ Cameroun.';
  const url = sanitizeNotificationPath(body.url);
  const relatedId =
    typeof body.relatedId === 'string' ? body.relatedId.trim().slice(0, 128) : '';
  const senderName =
    typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 80) : '';
  const tag =
    typeof body.tag === 'string' && body.tag.trim()
      ? body.tag.trim().slice(0, 96)
      : relatedId
        ? `fj-push-${type}-${relatedId}`
        : `fj-push-${type}-${Date.now()}`;

  const subs = await listUserPushSubscriptions(recipientUid);
  const result = await deliverPushRows(recipientUid, subs, {
    type,
    title,
    body: notifBody,
    url,
    tag,
    relatedId,
    senderUid: auth.uid,
    senderName,
  });

  res.status(200).json({ ok: true, ...result });
}
