interface ServerlessRequest {
  method?: string;
}

interface ServerlessResponse {
  statusCode?: number;
  status?: (code: number) => ServerlessResponse;
  json?: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

function writeJson(
  res: ServerlessResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const statusFn = res.status;
  if (typeof statusFn === 'function') {
    const chained = statusFn.call(res, statusCode);
    if (chained && typeof chained.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

function isValidVapidPublicKey(key: string): boolean {
  try {
    const padding = '='.repeat((4 - (key.length % 4)) % 4);
    const normalized = (key + padding).replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Buffer.from(normalized, 'base64');
    return bytes.length === 65 && bytes[0] === 0x04;
  } catch {
    return false;
  }
}

export default function handler(req: ServerlessRequest, res: ServerlessResponse): void {
  try {
    if (req.method !== 'GET') {
      writeJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    const stripQuotes = (v: string) =>
      (v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))
        ? v.slice(1, -1).trim()
        : v;
    const publicKey = stripQuotes((process.env.VAPID_PUBLIC_KEY || '').trim());
    const privateKey = stripQuotes((process.env.VAPID_PRIVATE_KEY || '').trim());
    if (!publicKey || !privateKey) {
      writeJson(res, 503, {
        error: 'Notifications en arrière-plan non disponibles sur le serveur.',
      });
      return;
    }

    if (!isValidVapidPublicKey(publicKey)) {
      writeJson(res, 503, {
        error: 'Configuration des notifications en arrière-plan invalide côté serveur.',
      });
      return;
    }

    writeJson(res, 200, { publicKey });
  } catch (err) {
    console.error('vapid-public-key error:', err);
    writeJson(res, 500, { error: 'Erreur interne lors de la lecture de la clé push.' });
  }
}
