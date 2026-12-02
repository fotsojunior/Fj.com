import {
  authenticateSupabaseRequest,
  configureWebPush,
  deliverPushRows,
  listUserPushSubscriptions,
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
    res.status(503).json({
      error: 'Clés VAPID manquantes sur Vercel (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).',
    });
    return;
  }

  const subs = await listUserPushSubscriptions(auth.uid, auth.token);
  if (subs.length === 0) {
    res.status(400).json({
      error: "Aucun appareil inscrit. Activez d'abord les notifications en temps réel.",
    });
    return;
  }

  const result = await deliverPushRows(
    auth.uid,
    subs,
    {
      type: 'service_response',
      title: 'FJ Cameroun · Alertes actives',
      body: 'Vous recevrez vos messages, demandes et commentaires en temps réel même lorsque l’application est fermée.',
      url: '/?tab=compte&subtab=requests',
      tag: 'fj-push-test',
      forceShow: true,
    },
    auth.token
  );

  if (result.sent === 0) {
    res.status(400).json({
      error: 'Votre appareil doit renouveler son autorisation de notification.',
    });
    return;
  }

  res.status(200).json({ ok: true, ...result });
}
