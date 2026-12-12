import {
  authenticateSupabaseRequest,
  isSafePushEndpoint,
  isValidAnonymousDeviceId,
  parseJsonBody,
  recordPushVisit,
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

    const body = (await parseJsonBody(req)) as {
      deviceId?: unknown;
      endpoint?: unknown;
      isInstalled?: unknown;
    };

    const auth = await authenticateSupabaseRequest(req);
    const anonymousDeviceId = isValidAnonymousDeviceId(body.deviceId) ? body.deviceId.trim() : '';
    const ownerId = auth?.uid || anonymousDeviceId;

    if (!ownerId) {
      sendJson(res, 400, { error: 'Identifiant requis.' });
      return;
    }

    const rawEndpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const safeEndpoint = rawEndpoint && isSafePushEndpoint(rawEndpoint) ? rawEndpoint : undefined;

    await recordPushVisit(
      ownerId,
      safeEndpoint,
      auth?.token,
      body.isInstalled === true,
      auth?.uid ? anonymousDeviceId || undefined : undefined
    );
    sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error('push visit error:', err);
    sendJson(res, 500, { error: 'Erreur lors de la mise à jour de visite.' });
  }
}
