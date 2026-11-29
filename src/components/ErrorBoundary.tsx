import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const rawMsg = error?.message || '';
    const lower = rawMsg.toLowerCase();
    const isChunkError =
      lower.includes('failed to fetch dynamically imported module') ||
      lower.includes('chunkloaderror') ||
      lower.includes('loading chunk') ||
      lower.includes('importing a module script failed');

    if (isChunkError) {
      return {
        hasError: true,
        isChunkError: true,
        message: 'Une mise à jour de l’application est disponible. Rechargez pour continuer.',
      };
    }

    let readable = 'Une erreur inattendue est survenue.';
    try {
      const parsed = JSON.parse(rawMsg);
      if (parsed && typeof parsed.error === 'string') {
        readable = `Accès ou opération refusée (${parsed.operationType} sur ${parsed.path ?? 'ressource'}).`;
      }
    } catch {
      if (rawMsg) {
        readable = rawMsg;
      }
    }
    return { hasError: true, message: readable, isChunkError: false };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B1A36] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#132548] border border-white/15 rounded-3xl p-6 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold mb-2">Oups, un problème est survenu</h2>
            <p className="text-sm text-slate-300 mb-6">{this.state.message}</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {!this.state.isChunkError && (
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '', isChunkError: false })}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Réessayer
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Recharger l&apos;application
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
