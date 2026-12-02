import {
  getVapidConfig,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils';

export default function handler(req: ServerlessRequest, res: ServerlessResponse): void {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }

  const cfg = getVapidConfig();
  if (!cfg) {
    res.status(503).json({
      error:
        'Notifications push non configurées sur le serveur (ajoutez VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY dans Vercel).',
    });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ publicKey: cfg.publicKey });
}
