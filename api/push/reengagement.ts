import {
  authenticateSupabaseRequest,
  getBearerToken,
  parseJsonBody,
  readServerEnv,
  runDailyReengagementBroadcast,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../_lib/pushUtils.js';

const ADMIN_EMAIL = 'fotsojunior756@gmail.com';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const cronSecret = readServerEnv('CRON_SECRET');
    const bearer = getBearerToken(req);
    const vercelCronHeader = String(req.headers?.['x-vercel-cron'] || '').trim();
    const userAgent = String(req.headers?.['user-agent'] || '').toLowerCase();

    const cronAuthorized = cronSecret
      ? bearer === cronSecret
      : vercelCronHeader === '1' || userAgent.includes('vercel-cron');

    let isAdmin = false;
    if (!cronAuthorized && bearer) {
      const auth = await authenticateSupabaseRequest(req);
      if (auth?.email === ADMIN_EMAIL && auth.emailConfirmed) {
        isAdmin = true;
      }
    }

    if (!cronAuthorized && !isAdmin) {
      sendJson(res, 401, { error: 'Accès cron non autorisé.' });
      return;
    }

    let dryRun = false;
    let forceImmediate = false;
    if (isAdmin && req.method === 'POST') {
      const body = await parseJsonBody(req);
      dryRun = body.dryRun === true;
      forceImmediate = body.forceImmediate === true;
    }

    const summary = await runDailyReengagementBroadcast({ dryRun, forceImmediate });
    sendJson(res, 200, summary as unknown as Record<string, unknown>);
  } catch (err) {
    console.error('push reengagement cron error:', err);
    sendJson(res, 500, { error: 'Erreur lors du traitement des rappels quotidiens.' });
  }
}
