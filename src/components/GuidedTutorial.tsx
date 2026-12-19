import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

export type GuidedTutorialStepId =
  | 'accueil'
  | 'boutique'
  | 'videos'
  | 'entreprises'
  | 'compte'
  | 'notifications';

interface TutorialStepDef {
  id: GuidedTutorialStepId;
  selector: string;
  message: string;
  padding?: number;
  borderRadius?: number;
}

const TUTORIAL_STORAGE_KEY = 'fj_guided_tutorial_done_v1';

const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'accueil',
    selector: '[data-tour="nav-accueil"]',
    message: 'Pour trouver un technicien vérifié près de chez vous, touchez « Accueil ».',
    padding: 6,
    borderRadius: 16,
  },
  {
    id: 'boutique',
    selector: '[data-tour="nav-boutique"]',
    message: 'Pour commander du matériel et des pièces en FCFA, touchez « Boutique ».',
    padding: 6,
    borderRadius: 16,
  },
  {
    id: 'videos',
    selector: '[data-tour="nav-videos"]',
    message: 'Pour regarder les réalisations ou publier une vidéo, touchez « + ».',
    padding: 6,
    borderRadius: 9999,
  },
  {
    id: 'entreprises',
    selector: '[data-tour="nav-entreprises"]',
    message: 'Pour découvrir les entreprises et quincailleries, touchez « Entreprises ».',
    padding: 6,
    borderRadius: 16,
  },
  {
    id: 'compte',
    selector: '[data-tour="nav-compte"]',
    message: 'Pour gérer vos demandes, messages et profil, touchez « Compte ».',
    padding: 6,
    borderRadius: 16,
  },
  {
    id: 'notifications',
    selector: '[data-tour="nav-notifications"]',
    message: 'Pour consulter vos alertes et messages reçus, touchez la cloche.',
    padding: 6,
    borderRadius: 14,
  },
];

export function hasCompletedGuidedTutorial(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGuidedTutorialDone(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
  centerX: number;
  placement: 'above' | 'below';
  viewportWidth: number;
  viewportHeight: number;
}

function findVisibleElement(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const style = window.getComputedStyle(el);
      if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
        return el;
      }
    }
  }
  return null;
}

const PointingHandIcon: React.FC<{ direction: 'down' | 'up' }> = ({ direction }) => (
  <svg
    viewBox="0 0 40 44"
    fill="none"
    aria-hidden="true"
    className={`w-10 h-11 drop-shadow-[0_4px_8px_rgba(0,0,0,0.28)] ${
      direction === 'up' ? 'rotate-180' : ''
    }`}
  >
    {/* Wrist / Cuff */}
    <path
      d="M12 4.5C12 3.12 13.12 2 14.5 2H25.5C26.88 2 28 3.12 28 4.5V10H12V4.5Z"
      fill="#F59E0B"
    />
    {/* Palm + Fingers pointing down */}
    <path
      d="M10.5 11.5C10.5 9.84 11.84 8.5 13.5 8.5H27C29.49 8.5 31.5 10.51 31.5 13V19.5C31.5 21.43 29.93 23 28 23H26.5V22C26.5 23.66 25.16 25 23.5 25C22.4 25 21.44 24.41 20.92 23.53C20.52 24.4 19.65 25 18.63 25H18.2V37.2C18.2 39.3 16.5 41 14.4 41C12.3 41 10.6 39.3 10.6 37.2V11.5H10.5Z"
      fill="#FCD34D"
      stroke="#B45309"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    {/* Knuckle accents */}
    <path d="M18.2 19V24.2" stroke="#D97706" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M22.2 18.5V23.2" stroke="#D97706" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M26.2 18V22.2" stroke="#D97706" strokeWidth="1.4" strokeLinecap="round" />
    {/* Thumb tucked on the left */}
    <path
      d="M10.6 14.5C7.9 14.5 6.2 16.4 6.2 18.6C6.2 20.8 7.9 22.3 10.6 22.3"
      fill="#FDE68A"
      stroke="#B45309"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

interface GuidedTutorialProps {
  open: boolean;
  onClose: () => void;
  onStepAction: (stepId: GuidedTutorialStepId) => void;
}

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  onClose,
  onStepAction,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);

  const currentStep = TUTORIAL_STEPS[stepIndex];
  const isLastStep = stepIndex >= TUTORIAL_STEPS.length - 1;

  const finishTutorial = useCallback(() => {
    markGuidedTutorialDone();
    setStepIndex(0);
    onClose();
  }, [onClose]);

  const advanceStep = useCallback(
    (triggerAction: boolean) => {
      if (!currentStep) return;
      if (triggerAction) {
        onStepAction(currentStep.id);
      }
      if (isLastStep) {
        finishTutorial();
        return;
      }
      setStepIndex((prev) => Math.min(prev + 1, TUTORIAL_STEPS.length - 1));
    },
    [currentStep, isLastStep, onStepAction, finishTutorial]
  );

  const measureTarget = useCallback(() => {
    if (!open || !currentStep) {
      setSpotlight(null);
      return;
    }
    const target = findVisibleElement(currentStep.selector);
    if (!target) {
      setSpotlight(null);
      return;
    }

    const rect = target.getBoundingClientRect();
    const pad = currentStep.padding ?? 6;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const top = Math.max(4, rect.top - pad);
    const left = Math.max(4, rect.left - pad);
    const right = Math.min(viewportWidth - 4, rect.right + pad);
    const bottom = Math.min(viewportHeight - 4, rect.bottom + pad);
    const width = Math.max(24, right - left);
    const height = Math.max(24, bottom - top);
    const centerX = left + width / 2;
    const placement: 'above' | 'below' =
      rect.top + rect.height / 2 > viewportHeight * 0.52 ? 'above' : 'below';

    setSpotlight({
      top,
      left,
      width,
      height,
      radius: currentStep.borderRadius ?? 16,
      centerX,
      placement,
      viewportWidth,
      viewportHeight,
    });
  }, [open, currentStep]);

  useEffect(() => {
    if (!open) {
      setStepIndex(0);
      setSpotlight(null);
    }
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    measureTarget();

    const rafId = window.requestAnimationFrame(measureTarget);
    const handleUpdate = () => measureTarget();

    window.addEventListener('resize', handleUpdate);
    window.addEventListener('scroll', handleUpdate, true);
    window.visualViewport?.addEventListener('resize', handleUpdate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleUpdate);
      window.removeEventListener('scroll', handleUpdate, true);
      window.visualViewport?.removeEventListener('resize', handleUpdate);
    };
  }, [open, stepIndex, measureTarget]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        finishTutorial();
      } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
        advanceStep(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, finishTutorial, advanceStep]);

  if (!open || !currentStep || typeof document === 'undefined') {
    return null;
  }

  const cardHorizontalMargin = 16;
  const maxCardWidth = 420;
  const cardWidth = spotlight
    ? Math.min(maxCardWidth, spotlight.viewportWidth - cardHorizontalMargin * 2)
    : maxCardWidth;

  let cardLeft = cardHorizontalMargin;
  let cardStyle: React.CSSProperties = {};
  let handStyle: React.CSSProperties = {};

  if (spotlight) {
    const desiredLeft = spotlight.centerX - cardWidth / 2;
    cardLeft = Math.max(
      cardHorizontalMargin,
      Math.min(desiredLeft, spotlight.viewportWidth - cardWidth - cardHorizontalMargin)
    );

    const handCenterX = Math.max(24, Math.min(spotlight.centerX, spotlight.viewportWidth - 24));

    if (spotlight.placement === 'above') {
      const bottomOffset = spotlight.viewportHeight - spotlight.top + 30;
      cardStyle = {
        left: cardLeft,
        width: cardWidth,
        bottom: Math.max(16, bottomOffset),
      };
      handStyle = {
        left: handCenterX - 20,
        bottom: Math.max(8, spotlight.viewportHeight - spotlight.top - 10),
      };
    } else {
      const topOffset = spotlight.top + spotlight.height + 30;
      cardStyle = {
        left: cardLeft,
        width: cardWidth,
        top: Math.max(16, topOffset),
      };
      handStyle = {
        left: handCenterX - 20,
        top: Math.max(8, spotlight.top + spotlight.height - 8),
      };
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tutoriel guidé FJ-Tech"
      className="fixed inset-0 z-[65]"
    >
      {/* Dimmed Backdrop + Spotlight Cutout */}
      {spotlight ? (
        <>
          {/* Click-shield blocking unintended taps outside the target */}
          <div className="fixed inset-0 bg-transparent" aria-hidden="true" />

          {/* Glowing Spotlight Frame with full-screen cutout shadow */}
          <motion.div
            initial={false}
            animate={{
              top: spotlight.top,
              left: spotlight.left,
              width: spotlight.width,
              height: spotlight.height,
            }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'fixed',
              borderRadius: spotlight.radius,
              boxShadow:
                '0 0 0 3px #FFFFFF, 0 0 0 6px rgba(37, 99, 235, 0.65), 0 0 0 9999px rgba(15, 23, 42, 0.66)',
              pointerEvents: 'none',
            }}
          />

          {/* Interactive Hitbox Directly Over Highlighted Button */}
          <button
            type="button"
            onClick={() => advanceStep(true)}
            aria-label={currentStep.message}
            style={{
              position: 'fixed',
              top: spotlight.top,
              left: spotlight.left,
              width: spotlight.width,
              height: spotlight.height,
              borderRadius: spotlight.radius,
            }}
            className="bg-transparent cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
          />

          {/* Animated Pointing Hand */}
          <motion.div
            key={`hand-${currentStep.id}`}
            style={{ position: 'fixed', ...handStyle, pointerEvents: 'none' }}
            animate={{
              y: spotlight.placement === 'above' ? [0, 8, 0] : [0, -8, 0],
            }}
            transition={{
              duration: 1.05,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            className="z-[67]"
          >
            <PointingHandIcon direction={spotlight.placement === 'above' ? 'down' : 'up'} />
          </motion.div>
        </>
      ) : (
        <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-[2px]" aria-hidden="true" />
      )}

      {/* White Tooltip Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep.id}
          initial={{ opacity: 0, y: spotlight?.placement === 'above' ? 10 : -10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          style={
            spotlight
              ? { position: 'fixed', ...cardStyle }
              : {
                  position: 'fixed',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 'min(380px, calc(100vw - 32px))',
                }
          }
          className="z-[68] rounded-[22px] bg-white dark:bg-[#0F2145] border border-slate-100 dark:border-white/15 shadow-2xl px-6 py-5 text-slate-900 dark:text-white"
        >
          <p className="text-[16px] leading-snug font-medium text-slate-900 dark:text-white">
            {currentStep.message}
          </p>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {stepIndex + 1}/{TUTORIAL_STEPS.length}
            </span>

            <button
              type="button"
              onClick={finishTutorial}
              className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Quitter le tutoriel
            </button>

            <button
              type="button"
              onClick={() => advanceStep(false)}
              className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-all"
            >
              {isLastStep ? 'Terminer' : 'Suivant'}
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body
  );
};
