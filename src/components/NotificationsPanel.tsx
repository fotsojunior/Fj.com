import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  FileText,
  Heart,
  MessageCircle,
  MessageSquare,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { formatRelativeTimeFr } from '../lib/notifications';
import {
  ensureWebPushSubscribed,
  getWebPushPermission,
  isBrowserPushSubscribed,
  sendTestPushNotification,
  type WebPushPermission,
} from '../lib/pushNotifications';
import type { AppUser } from '../lib/supabase';
import type { AppNotification, NotificationType } from '../types';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface NotificationsPanelProps {
  isOpen: boolean;
  notifications: AppNotification[];
  currentUser?: AppUser | null;
  onNotify?: (msg: string) => void;
  onClose: () => void;
  onSelectNotification: (notification: AppNotification) => void;
  onMarkAllRead: () => Promise<void>;
  onDeleteNotification: (notificationId: string) => Promise<void>;
}

type FilterMode = 'all' | 'unread' | 'message' | 'activity';

function getNotificationMeta(type: NotificationType): {
  label: string;
  ctaLabel: string;
  badgeClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (type) {
    case 'message':
      return {
        label: 'Message direct',
        ctaLabel: 'Répondre',
        badgeClass: 'bg-blue-600 text-white',
        Icon: MessageSquare,
      };
    case 'follow':
      return {
        label: 'Nouvel abonné',
        ctaLabel: 'Voir le profil',
        badgeClass: 'bg-indigo-600 text-white',
        Icon: UserPlus,
      };
    case 'publication':
      return {
        label: 'Nouvelle publication',
        ctaLabel: 'Voir la publication',
        badgeClass: 'bg-sky-600 text-white',
        Icon: Video,
      };
    case 'statut':
      return {
        label: 'Statut 24 h',
        ctaLabel: 'Voir le statut',
        badgeClass: 'bg-fuchsia-600 text-white',
        Icon: Sparkles,
      };
    case 'comment':
      return {
        label: 'Commentaire',
        ctaLabel: 'Voir le commentaire',
        badgeClass: 'bg-cyan-600 text-white',
        Icon: MessageCircle,
      };
    case 'like':
      return {
        label: 'J’aime',
        ctaLabel: 'Voir la publication',
        badgeClass: 'bg-rose-600 text-white',
        Icon: Heart,
      };
    case 'review':
      return {
        label: 'Avis client',
        ctaLabel: 'Voir l’avis',
        badgeClass: 'bg-amber-500 text-white',
        Icon: Star,
      };
    case 'order':
      return {
        label: 'Commande boutique',
        ctaLabel: 'Voir la commande',
        badgeClass: 'bg-teal-600 text-white',
        Icon: ShoppingBag,
      };
    case 'quote':
      return {
        label: 'Demande de devis',
        ctaLabel: 'Voir le devis',
        badgeClass: 'bg-violet-600 text-white',
        Icon: FileText,
      };
    case 'service_request':
      return {
        label: 'Demande reçue',
        ctaLabel: 'Voir la demande',
        badgeClass: 'bg-emerald-600 text-white',
        Icon: Wrench,
      };
    case 'service_response':
    default:
      return {
        label: 'Réponse service',
        ctaLabel: 'Voir la demande',
        badgeClass: 'bg-emerald-600 text-white',
        Icon: Wrench,
      };
  }
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({
  isOpen,
  notifications,
  currentUser = null,
  onNotify,
  onClose,
  onSelectNotification,
  onMarkAllRead,
  onDeleteNotification,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [markingAll, setMarkingAll] = useState(false);
  const [pushPermission, setPushPermission] = useState<WebPushPermission>(() =>
    getWebPushPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(true);
  const [enablingPush, setEnablingPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [pushInfoMessage, setPushInfoMessage] = useState<string | null>(null);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread') return !n.read;
      if (filter === 'message') return n.type === 'message';
      if (filter === 'activity') return n.type !== 'message';
      return true;
    });
  }, [notifications, filter]);

  useEffect(() => {
    if (!isOpen) return;
    setPushPermission(getWebPushPermission());
    setPushInfoMessage(null);
    void isBrowserPushSubscribed(currentUser)
      .then((sub) => setPushSubscribed(sub))
      .catch(() => setPushSubscribed(false));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, currentUser]);

  if (!isOpen) return null;

  const handleEnableSystemPush = async () => {
    if (enablingPush) return;
    setEnablingPush(true);
    setPushInfoMessage(null);
    try {
      const res = await ensureWebPushSubscribed(currentUser, true);
      setPushPermission(res.permission);
      setPushSubscribed(res.subscribed);
      if (res.subscribed) {
        onNotify?.('Notifications en haut du téléphone activées (même application fermée).');
      } else if (res.reason) {
        setPushInfoMessage(res.reason);
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const handleTestSystemPush = async () => {
    if (!currentUser || testingPush) return;
    setTestingPush(true);
    setPushInfoMessage(null);
    try {
      const res = await sendTestPushNotification(currentUser);
      if (res.mode === 'server-push') {
        onNotify?.('Notification push envoyée à votre téléphone !');
      } else {
        onNotify?.('Alerte locale affichée sur cet appareil.');
      }
    } catch (err) {
      setPushInfoMessage(
        err instanceof Error ? err.message : "Impossible d'envoyer la notification de test."
      );
    } finally {
      setTestingPush(false);
    }
  };

  const handleMarkAll = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-start sm:justify-end p-0 sm:p-4 sm:pt-16"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Centre de notifications"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-600/20 dark:text-blue-300 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">Notifications</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                {unreadCount > 0
                  ? `${unreadCount} non lue${unreadCount > 1 ? 's' : ''}`
                  : 'Toutes vos alertes sont lues'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={handleMarkAll}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-blue-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-blue-200 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Tout lire
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white flex items-center justify-center cursor-pointer"
              aria-label="Fermer les notifications"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mobile System Push Activation / Verification Banner */}
        {(pushPermission !== 'granted' || !pushSubscribed || currentUser) && (
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-white/10 bg-blue-50/80 dark:bg-[#132955]/90 flex flex-col gap-2">
            {pushPermission === 'unsupported' ? (
              <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                Sur iPhone / iPad, touchez <strong>Installer FJ-Tech</strong> (Partager → Sur l&apos;écran d&apos;accueil) pour recevoir les alertes en haut du téléphone.
              </p>
            ) : pushPermission === 'denied' ? (
              <p className="text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                Notifications bloquées sur cet appareil : ouvrez les réglages du navigateur pour autoriser <strong>fj-tech.cc</strong>.
              </p>
            ) : pushPermission === 'granted' && pushSubscribed ? (
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium leading-snug">
                  Alertes push actives en temps réel sur cet appareil.
                </p>
                {currentUser && (
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={() => void handleTestSystemPush()}
                    className="shrink-0 min-h-[32px] px-3 rounded-xl bg-slate-900/10 hover:bg-slate-900/15 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white disabled:opacity-60 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {testingPush ? 'Envoi...' : 'Tester'}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
                  Recevez vos alertes en haut du téléphone même lorsque l&apos;application est fermée.
                </p>
                <button
                  type="button"
                  disabled={enablingPush}
                  onClick={() => void handleEnableSystemPush()}
                  className="shrink-0 min-h-[34px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  {enablingPush ? 'Activation...' : 'Activer'}
                </button>
              </div>
            )}
            {pushInfoMessage && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                {pushInfoMessage}
              </p>
            )}
          </div>
        )}

        {/* Segmented Filter Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-[#0B1936]/70">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#132955]">
            {(
              [
                { id: 'all', label: 'Toutes' },
                { id: 'unread', label: 'Non lues' },
                { id: 'message', label: 'Messages' },
                { id: 'activity', label: 'Activités' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[34px] rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-white/10">
          {filteredNotifications.length === 0 ? (
            <div className="p-8 text-center space-y-2.5">
              <Bell className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {filter === 'unread'
                  ? 'Aucune notification non lue'
                  : 'Aucune notification pour le moment'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Vous serez alerté automatiquement ici dès qu&apos;un membre publie, s&apos;abonne à votre profil, vous envoie un message ou réagit à vos publications.
              </p>
            </div>
          ) : (
            filteredNotifications.map((item) => {
              const meta = getNotificationMeta(item.type);
              const BadgeIcon = meta.Icon;
              return (
                <div
                  key={item.id}
                  className={`flex items-start gap-3 p-4 transition-colors ${
                    item.read
                      ? 'bg-transparent hover:bg-slate-50 dark:hover:bg-white/5'
                      : 'bg-blue-50/80 hover:bg-blue-100/70 dark:bg-[#173164]/80 dark:hover:bg-[#1B3A75]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectNotification(item)}
                    className="flex items-start gap-3 flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="relative shrink-0 mt-0.5">
                      <StoryAvatarVisual
                        name={item.senderName}
                        avatarUrl={item.senderAvatarUrl}
                        size="sm"
                      />
                      <span
                        className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border-2 border-white dark:border-[#0F2145] flex items-center justify-center ${meta.badgeClass}`}
                      >
                        <BadgeIcon className="w-2.5 h-2.5" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.title}
                        </p>
                        {!item.read && (
                          <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-300 shrink-0">
                            Nouveau
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed">
                        {item.body}
                      </p>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {meta.label}
                        {item.contextTitle ? ` · ${item.contextTitle}` : ''}
                        {' · '}
                        {formatRelativeTimeFr(item.createdAt)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteNotification(item.id)}
                    className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-300 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Supprimer cette notification"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface IncomingNotificationBannerProps {
  notification: AppNotification | null;
  onOpen: (notification: AppNotification) => void;
  onDismiss: () => void;
}

export const IncomingNotificationBanner: React.FC<IncomingNotificationBannerProps> = ({
  notification,
  onOpen,
  onDismiss,
}) => {
  if (!notification) return null;

  const meta = getNotificationMeta(notification.type);
  const BadgeIcon = meta.Icon;

  return (
    <div
      role="alert"
      className="fixed top-20 right-4 left-4 sm:left-auto sm:w-[380px] z-[65] bg-white border border-blue-200 text-slate-900 dark:bg-[#132B59] dark:border-blue-400/50 dark:text-white rounded-2xl p-3.5 shadow-2xl flex items-start gap-3"
    >
      <div className="relative shrink-0 mt-0.5">
        <StoryAvatarVisual
          name={notification.senderName}
          avatarUrl={notification.senderAvatarUrl}
          size="sm"
        />
        <span
          className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border-2 border-white dark:border-[#132B59] flex items-center justify-center ${meta.badgeClass}`}
        >
          <BadgeIcon className="w-2.5 h-2.5" />
        </span>
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{notification.title}</p>
        <p className="text-xs text-slate-600 dark:text-slate-200 line-clamp-2 leading-snug">{notification.body}</p>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpen(notification)}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {meta.ctaLabel}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Fermer
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        className="text-slate-400 hover:text-slate-700 dark:text-slate-300 dark:hover:text-white p-1 cursor-pointer shrink-0"
        aria-label="Fermer l'alerte"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
