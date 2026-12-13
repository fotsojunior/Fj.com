import {
  ALLOWED_PUSH_TYPES,
  authenticateSupabaseRequest,
  countUnreadUserNotifications,
  deliverPushRows,
  getSupabaseServiceRoleKey,
  getVapidConfig,
  listUserPushSubscriptions,
  parseJsonBody,
  sanitizeNotificationPath,
  sendJson,
  stripControlChars,
  verifyPushNotificationContext,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils.js';

const notifyRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkNotifyBurstLimit(uid: string): boolean {
  const now = Date.now();
  const bucket = notifyRateBuckets.get(uid);
  if (!bucket || bucket.resetAt <= now) {
    if (notifyRateBuckets.size > 1000) {
      for (const [k, v] of notifyRateBuckets.entries()) {
        if (v.resetAt <= now) notifyRateBuckets.delete(k);
      }
    }
    notifyRateBuckets.set(uid, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= 40;
}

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

    if (!checkNotifyBurstLimit(auth.uid)) {
      sendJson(res, 429, { error: 'Trop de notifications envoyées.' });
      return;
    }

    const pushConfigured = getVapidConfig();
    if (!pushConfigured) {
      sendJson(res, 503, { error: 'Notifications en arrière-plan non disponibles sur le serveur.' });
      return;
    }

    const body = (await parseJsonBody(req)) as {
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
      sendJson(res, 400, { error: 'Destinataire invalide.' });
      return;
    }

    const type = typeof body.type === 'string' ? body.type.trim() : '';
    if (!ALLOWED_PUSH_TYPES.has(type)) {
      sendJson(res, 400, { error: 'Type de notification non reconnu.' });
      return;
    }

    if (!getSupabaseServiceRoleKey()) {
      sendJson(res, 200, { ok: true, sent: 0, pruned: 0, reason: 'missing_service_role_key' });
      return;
    }

    const relatedId = stripControlChars(body.relatedId, 128);
    const contextCheck = await verifyPushNotificationContext({
      senderUid: auth.uid,
      recipientUid,
      type,
      relatedId,
    });
    if (!contextCheck.allowed) {
      sendJson(res, 403, { error: 'Notification non autorisée.' });
      return;
    }

    const title = stripControlChars(body.title, 120) || 'FJ Cameroun';
    const notifBody = stripControlChars(body.body, 240) || 'Nouvelle activité sur FJ Cameroun.';
    const url = sanitizeNotificationPath(body.url);
    const senderName = contextCheck.verifiedSenderName || stripControlChars(body.senderName, 80);
    const rawTag = stripControlChars(body.tag, 96).replace(/[^a-zA-Z0-9_.:-]/g, '-');
    const tag =
      rawTag ||
      (relatedId ? `fj-push-${type}-${relatedId}` : `fj-push-${type}-${Date.now()}`);

    const subs = await listUserPushSubscriptions(recipientUid);
    if (subs.length === 0) {
      sendJson(res, 200, { ok: true, sent: 0, pruned: 0, reason: 'no_subscription' });
      return;
    }

    const unreadCount = await countUnreadUserNotifications(recipientUid);
    const badgeCount = Math.max(1, unreadCount);

    const result = await deliverPushRows(recipientUid, subs, {
      type,
      title,
      body: notifBody,
      url,
      tag,
      relatedId,
      senderUid: auth.uid,
      senderName,
      badgeCount,
    });

    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    console.error('push notify error:', err);
    sendJson(res, 500, { error: 'Erreur lors de la notification push.' });
  }
}
