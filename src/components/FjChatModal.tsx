import React, { useEffect, useMemo, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { MessageCircle, Send, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildNotificationPayload, isValidFirestoreId } from '../lib/notifications';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { checkFormAntiSpam, HoneypotField } from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type { ChatTarget, FjMessage, UserAccount } from '../types';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface FjChatModalProps {
  target: ChatTarget | null;
  messages: FjMessage[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  onRequestAuth: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const FjChatModal: React.FC<FjChatModalProps> = ({
  target,
  messages,
  currentUser,
  userAccount,
  onRequestAuth,
  onClose,
  onNotify,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [honeypot, setHoneypot] = useState('');

  useEffect(() => {
    setErrorMsg('');
    setText('');
  }, [target?.recipientUid]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose]);

  const threadMessages = useMemo(() => {
    if (!target || !currentUser) return [];
    return messages.filter(
      (m) =>
        (m.senderUid === currentUser.uid && m.recipientUid === target.recipientUid) ||
        (m.senderUid === target.recipientUid && m.recipientUid === currentUser.uid)
    );
  }, [messages, target, currentUser]);

  if (!target) return null;

  const isSelfTarget = Boolean(currentUser && target.recipientUid === currentUser.uid);

  const waUrl = buildWhatsAppUrl(
    target.whatsappPhone,
    `Bonjour ${target.recipientName}, je vous contacte depuis FJ Cameroun${
      target.contextTitle ? ` à propos de : ${target.contextTitle}` : ''
    }.`
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    if (target.recipientUid === currentUser.uid) {
      setErrorMsg('Vous ne pouvez pas vous envoyer un message à vous-même.');
      return;
    }
    const clean = text.trim();
    if (!clean) {
      setErrorMsg('Saisissez un message avant d’envoyer.');
      return;
    }
    const spamErr = checkFormAntiSpam(`chat_${target.recipientUid}`, honeypot, 2500);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    const senderName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const senderAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    setSending(true);
    setErrorMsg('');
    try {
      const batch = writeBatch(db);
      const msgRef = doc(collection(db, 'fjMessages'));
      batch.set(msgRef, {
        senderUid: currentUser.uid,
        senderName,
        senderAvatarUrl,
        recipientUid: target.recipientUid,
        recipientName: target.recipientName.slice(0, 80),
        contextTitle: (target.contextTitle || '').slice(0, 120),
        text: clean.slice(0, 800),
        createdAt: serverTimestamp(),
      });

      if (isValidFirestoreId(target.recipientUid)) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(
          notifRef,
          buildNotificationPayload({
            recipientUid: target.recipientUid,
            senderUid: currentUser.uid,
            senderName,
            senderAvatarUrl,
            type: 'message',
            title: `Nouveau message de ${senderName}`,
            body: clean,
            contextTitle: target.contextTitle || 'Discussion FJ Cameroun',
            relatedId: msgRef.id,
          })
        );
      }

      await batch.commit();
      if (isValidFirestoreId(target.recipientUid)) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: target.recipientUid,
          type: 'message',
          title: `Message de ${senderName}`,
          body: clean.slice(0, 220),
          relatedId: msgRef.id,
          senderName,
          url: `/?tab=compte&subtab=requests&chatUid=${encodeURIComponent(currentUser.uid)}&chatName=${encodeURIComponent(senderName)}`,
        });
      }
      setText('');
      onNotify(`Message envoyé à ${target.recipientName} sur FJ.`);
    } catch (error) {
      setErrorMsg("Impossible d'envoyer le message pour le moment.");
      handleFirestoreError(error, OperationType.CREATE, 'fjMessages');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Discussion avec ${target.recipientName}`}
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <StoryAvatarVisual
              name={target.recipientName}
              avatarUrl={target.recipientAvatarUrl}
              size="sm"
            />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Discuter avec {target.recipientName}
              </h3>
              {target.contextTitle && (
                <p className="text-xs text-blue-600 dark:text-blue-300 truncate">{target.contextTitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAnalyticsEvent('whatsapp_click', { target: 'chat_modal' })}
              className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white flex items-center justify-center cursor-pointer"
              aria-label="Fermer la discussion"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px]">
          {!currentUser ? (
            <div className="text-center py-8 space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Connectez-vous avec Google pour discuter directement sur FJ Cameroun ou utilisez WhatsApp ci-dessus.
              </p>
              <button
                type="button"
                onClick={onRequestAuth}
                className="px-6 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
              >
                Continuer avec Google
              </button>
            </div>
          ) : threadMessages.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400">
              Démarrez la conversation sur FJ Cameroun avec {target.recipientName}.
            </div>
          ) : (
            threadMessages.map((msg) => {
              const isMine = msg.senderUid === currentUser.uid;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      isMine
                        ? 'bg-blue-600 text-white rounded-br-sm'
                        : 'bg-slate-100 text-slate-900 border border-slate-200 dark:bg-[#173061] dark:text-slate-100 dark:border-white/10 rounded-bl-sm'
                    }`}
                  >
                    {!isMine && (
                      <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-300 mb-0.5">
                        {msg.senderName}
                      </p>
                    )}
                    <p>{msg.text}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {currentUser && !isSelfTarget && (
          <form onSubmit={handleSend} noValidate className="p-3 border-t border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-[#0B1A36] space-y-2">
            <HoneypotField value={honeypot} onChange={setHoneypot} fieldName="chat_hp" />
            {errorMsg && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-lg px-3 py-1.5">
                {errorMsg}
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={800}
                placeholder={`Écrire à ${target.recipientName}...`}
                className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Envoyer
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
