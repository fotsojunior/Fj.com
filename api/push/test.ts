import {
  authenticateSupabaseRequest,
  countUnreadUserNotifications,
  deliverPushRows,
  getVapidConfig,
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
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const auth = await authenticateSupabaseRequest(req);
    if (!auth) {
      sendJson(res, 401, { error: 'Session invalide ou expirée.' });
      return;
    }

    const pushConfigured = getVapidConfig();
    if (!pushConfigured) {
      sendJson(res, 503, {
        error: 'Notifications en arrière-plan non disponibles sur le serveur.',
      });
      return;
    }

    const subs = await listUserPushSubscriptions(auth.uid, auth.token);
    if (subs.length === 0) {
      sendJson(res, 400, {
        error: "Aucun appareil inscrit. Activez d'abord les notifications en temps réel.",
      });
      return;
    }

    const unreadCount = await countUnreadUserNotifications(auth.uid, auth.token);
    const badgeCount = Math.max(1, unreadCount);

    const result = await deliverPushRows(
      auth.uid,
      subs,
      {
        type: 'service_response',
        title: 'FJ Cameroun · Alertes actives',
        body: 'Vous recevrez vos messages, demandes et commentaires en temps réel même lorsque l’application est fermée.',
        url: '/?tab=compte&subtab=requests',
        tag: 'fj-push-test',
        badgeCount,
        forceShow: true,
      },
      auth.token
    );

    if (result.sent === 0) {
      sendJson(res, 400, {
        error: 'Votre appareil doit renouveler son autorisation de notification.',
      });
      return;
    }

    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    console.error('push test error:', err);
    sendJson(res, 500, { error: "Impossible d'envoyer la notification de test." });
  }
}
