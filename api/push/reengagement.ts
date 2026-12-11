import {
  getBearerToken,
  runDailyReengagementBroadcast,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils.js';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const bearer = getBearerToken(req);
    const vercelCronHeader = String(req.headers?.['x-vercel-cron'] || '').trim();
    const userAgent = String(req.headers?.['user-agent'] || '').toLowerCase();

    const authorized = cronSecret
      ? bearer === cronSecret
      : vercelCronHeader === '1' || userAgent.includes('vercel-cron');

    if (!authorized) {
      sendJson(res, 401, { error: 'Accès cron non autorisé.' });
      return;
    }

    const summary = await runDailyReengagementBroadcast();
    sendJson(res, 200, { ok: true, ...summary });
  } catch (err) {
    console.error('push reengagement cron error:', err);
    sendJson(res, 500, { error: 'Erreur lors du traitement des rappels quotidiens.' });
  }
}
