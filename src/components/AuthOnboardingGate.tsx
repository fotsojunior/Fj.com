import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  HardHat,
  ImagePlus,
  LogOut,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  SERVICE_CATEGORIES,
  VALIDATION_LIMITS,
} from '../data/cameroonData';
import {
  compressImageFile,
  uploadCompressedMedia,
  type CompressedImageResult,
} from '../lib/mediaCompression';
import type { OnboardingRole } from '../lib/onboardingRole';
import type { AppUser as User, OAuthProviderId } from '../lib/supabase';
import {
  createSupabaseCompany,
  saveSupabaseTechnicianProfile,
  saveSupabaseUserAccount,
} from '../lib/supabaseDb';
import {
  HoneypotField,
  checkFormAntiSpam,
  validateCameroonPhone,
  validatePositiveFcfa,
  validateTextRange,
} from '../lib/validation';
import type { CompanyListing, TechnicianProfile, UserAccount } from '../types';
import { AuthProviderButtons } from './AuthChoiceModal';

const ROLE_OPTIONS: {
  id: OnboardingRole;
  label: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'client',
    label: 'Client',
    description: 'Trouver un technicien et commander',
    icon: UserIcon,
  },
  {
    id: 'technician',
    label: 'Technicien',
    description: 'Publier ma fiche artisan vérifiable',
    icon: HardHat,
  },
  {
    id: 'vendor',
    label: 'Vendeur',
    description: 'Ouvrir ma boutique et vendre en FCFA',
    icon: Store,
  },
  {
    id: 'company',
    label: 'Entreprise',
    description: 'Inscrire ma société et recevoir des devis',
    icon: Building2,
  },
];

interface RoleSelectorGridProps {
  selectedRole: OnboardingRole;
  onSelect: (role: OnboardingRole) => void;
}

export const RoleSelectorGrid: React.FC<RoleSelectorGridProps> = ({
  selectedRole,
  onSelect,
}) => (
  <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-left">
    {ROLE_OPTIONS.map((role) => {
      const Icon = role.icon;
      const isSelected = selectedRole === role.id;
      return (
        <button
          key={role.id}
          type="button"
          onClick={() => onSelect(role.id)}
          aria-pressed={isSelected}
          className={`relative min-h-[88px] rounded-2xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
            isSelected
              ? 'border-[#2563EB] bg-blue-50/90 dark:bg-[#1A3569] dark:border-[#60A5FA] shadow-sm'
              : 'border-slate-200 bg-slate-50/80 hover:border-blue-300 dark:border-white/10 dark:bg-[#0B1A36] dark:hover:border-white/25'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isSelected
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#152B56] dark:text-slate-200 dark:border-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
            </span>
            {isSelected && (
              <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 stroke-[2.8]" />
              </span>
            )}
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
              {role.label}
            </p>
            <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">
              {role.description}
            </p>
          </div>
        </button>
      );
    })}
  </div>
);

interface RealizationPhotosPickerProps {
  photos: CompressedImageResult[];
  disabled?: boolean;
  onAddFiles: (files: File[]) => void;
  onRemoveAt: (index: number) => void;
  uploadPct: number | null;
}

const MAX_REALIZATION_PHOTOS = 3;

const RealizationPhotosPicker: React.FC<RealizationPhotosPickerProps> = ({
  photos,
  disabled = false,
  onAddFiles,
  onRemoveAt,
  uploadPct,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const remaining = Math.max(0, MAX_REALIZATION_PHOTOS - photos.length);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
          Photos de réalisations (optionnel · max 3)
        </label>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {photos.length}/{MAX_REALIZATION_PHOTOS}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={disabled || remaining === 0}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) {
            onAddFiles(files);
          }
        }}
        className="hidden"
      />

      <div className="grid grid-cols-3 gap-2.5">
        {photos.map((photo, idx) => (
          <div
            key={photo.previewUrl}
            className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-[#152B56]"
          >
            <img
              src={photo.previewUrl}
              alt={`Réalisation ${idx + 1}`}
              className="w-full h-full object-cover"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemoveAt(idx)}
              aria-label={`Supprimer la photo ${idx + 1}`}
              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}

        {remaining > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="aspect-square rounded-xl border border-dashed border-slate-300 dark:border-white/25 bg-slate-50 hover:bg-blue-50/70 hover:border-blue-400 dark:bg-[#152B56] dark:hover:bg-[#1A3569] text-slate-600 dark:text-slate-300 flex flex-col items-center justify-center gap-1 p-2 cursor-pointer transition-colors disabled:opacity-60"
          >
            <ImagePlus className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span className="text-[11px] font-medium leading-tight text-center">
              Ajouter
            </span>
          </button>
        )}
      </div>

      {uploadPct !== null && (
        <p className="text-[11px] font-medium text-blue-600 dark:text-[#60A5FA] tabular-nums">
          Envoi des photos... {Math.round(uploadPct)}%
        </p>
      )}
    </div>
  );
};

interface AuthOnboardingGateProps {
  mode: 'auth' | 'role' | 'technician' | 'company';
  currentUser: User | null;
  userAccount: UserAccount | null;
  selectedRole: OnboardingRole;
  onSelectRole: (role: OnboardingRole) => void;
  onSignIn: (provider: OAuthProviderId, role: OnboardingRole) => Promise<void>;
  onConfirmRole: (role: OnboardingRole) => Promise<void>;
  onChangeMode: (nextMode: 'role' | 'technician' | 'company') => void;
  onTechnicianCompleted: (account: UserAccount, tech: TechnicianProfile) => void;
  onCompanyCompleted: (account: UserAccount, company: CompanyListing) => void;
  onSignOut: () => Promise<void>;
  onOpenLegal: (kind: 'privacy' | 'terms') => void;
}

const CITY_OPTIONS = CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes');
const SPECIALTY_OPTIONS = SERVICE_CATEGORIES.filter((c) => c.id !== 'Toutes').map(
  (c) => c.label
);

export const AuthOnboardingGate: React.FC<AuthOnboardingGateProps> = ({
  mode,
  currentUser,
  userAccount,
  selectedRole,
  onSelectRole,
  onSignIn,
  onConfirmRole,
  onChangeMode,
  onTechnicianCompleted,
  onCompanyCompleted,
  onSignOut,
  onOpenLegal,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [honeypot, setHoneypot] = useState('');

  // Technician form fields
  const defaultName =
    userAccount?.displayName ||
    currentUser?.displayName ||
    currentUser?.email?.split('@')[0] ||
    '';
  const [techName, setTechName] = useState(defaultName);
  const [techPhone, setTechPhone] = useState(userAccount?.phone || '');
  const [techSpecialty, setTechSpecialty] = useState(SPECIALTY_OPTIONS[0] || 'Électricien');
  const [techCity, setTechCity] = useState(
    CITY_OPTIONS.includes(userAccount?.city || '') ? userAccount!.city : CITY_OPTIONS[0] || 'Douala'
  );
  const [techNeighborhood, setTechNeighborhood] = useState('');
  const [techHourlyRate, setTechHourlyRate] = useState('5000');
  const [techExperience, setTechExperience] = useState('3');
  const [techBio, setTechBio] = useState('');

  // Company form fields
  const [compName, setCompName] = useState('');
  const [compPhone, setCompPhone] = useState(userAccount?.phone || '');
  const [compSector, setCompSector] = useState('');
  const [compCity, setCompCity] = useState(
    CITY_OPTIONS.includes(userAccount?.city || '') ? userAccount!.city : CITY_OPTIONS[0] || 'Douala'
  );
  const [compNeighborhood, setCompNeighborhood] = useState('');
  const [compTeamSize, setCompTeamSize] = useState('5-15 techniciens');
  const [compBudget, setCompBudget] = useState('50000');
  const [compCertifications, setCompCertifications] = useState('');
  const [compDescription, setCompDescription] = useState('');

  // Optional realization photos (max 3) for technician & company profiles
  const [techPhotos, setTechPhotos] = useState<CompressedImageResult[]>([]);
  const [compPhotos, setCompPhotos] = useState<CompressedImageResult[]>([]);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const techPhotosRef = useRef<CompressedImageResult[]>([]);
  const compPhotosRef = useRef<CompressedImageResult[]>([]);
  techPhotosRef.current = techPhotos;
  compPhotosRef.current = compPhotos;

  useEffect(() => {
    return () => {
      for (const p of techPhotosRef.current) URL.revokeObjectURL(p.previewUrl);
      for (const p of compPhotosRef.current) URL.revokeObjectURL(p.previewUrl);
    };
  }, []);

  const handleAddPhotos = async (
    files: File[],
    current: CompressedImageResult[],
    setter: React.Dispatch<React.SetStateAction<CompressedImageResult[]>>
  ) => {
    const slots = Math.max(0, MAX_REALIZATION_PHOTOS - current.length);
    if (slots === 0) {
      setErrorMsg('Maximum 3 photos de réalisations autorisées.');
      return;
    }
    setErrorMsg('');
    try {
      const added: CompressedImageResult[] = [];
      for (const file of files.slice(0, slots)) {
        const compressed = await compressImageFile(file, {
          maxDimension: 1080,
          quality: 0.78,
        });
        added.push(compressed);
      }
      setter((prev) => [...prev, ...added].slice(0, MAX_REALIZATION_PHOTOS));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de préparer vos photos.'
      );
    }
  };

  const handleRemovePhoto = (
    index: number,
    setter: React.Dispatch<React.SetStateAction<CompressedImageResult[]>>
  ) => {
    setter((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  };

  const uploadPhotosBatch = async (
    photos: CompressedImageResult[]
  ): Promise<string[]> => {
    if (photos.length === 0) return [];
    const uploaded: string[] = [];
    for (let i = 0; i < photos.length; i += 1) {
      const photo = photos[i];
      const url = await uploadCompressedMedia(photo.blob, photo.mimeType, (pct) => {
        const overall = ((i + pct / 100) / photos.length) * 100;
        setUploadPct(overall);
      });
      uploaded.push(url);
    }
    setUploadPct(null);
    return uploaded;
  };

  const handleAuthSubmit = async (provider: OAuthProviderId) => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onSignIn(provider, selectedRole);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de lancer la connexion.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleContinue = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onConfirmRole(selectedRole);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Impossible d'enregistrer votre choix."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTechnicianSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    const spamErr = checkFormAntiSpam('onboarding-tech', honeypot, 800);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    const nameErr = validateTextRange(
      techName,
      'Votre nom ou atelier',
      VALIDATION_LIMITS.NAME_MIN,
      VALIDATION_LIMITS.NAME_MAX
    );
    if (nameErr) {
      setErrorMsg(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(techPhone, true);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const hoodErr = validateTextRange(techNeighborhood, 'Le quartier', 2, 80);
    if (hoodErr) {
      setErrorMsg(hoodErr);
      return;
    }
    const rateErr = validatePositiveFcfa(
      techHourlyRate,
      'Le tarif',
      500,
      5_000_000
    );
    if (rateErr) {
      setErrorMsg(rateErr);
      return;
    }
    const parsedRate = Math.round(Number(techHourlyRate));
    const bioErr = validateTextRange(techBio, 'La présentation', 10, 800);
    if (bioErr) {
      setErrorMsg(bioErr);
      return;
    }

    const parsedYears = Math.max(
      0,
      Math.min(60, Number.parseInt(techExperience, 10) || 1)
    );

    setErrorMsg('');
    setSubmitting(true);
    try {
      const cleanName = techName.trim().slice(0, VALIDATION_LIMITS.NAME_MAX);
      const cleanPhone = techPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
      const avatarUrl = userAccount?.avatarUrl || currentUser.photoURL || '';

      const savedAccount = await saveSupabaseUserAccount({
        uid: currentUser.uid,
        email: currentUser.email || userAccount?.email || '',
        displayName: cleanName,
        phone: cleanPhone,
        city: techCity,
        accountType: 'technician',
        avatarUrl,
      });

      const uploadedUrls = await uploadPhotosBatch(techPhotos);

      const savedTech = await saveSupabaseTechnicianProfile({
        uid: currentUser.uid,
        name: cleanName,
        avatarUrl,
        whatsappPhone: cleanPhone,
        specialty: techSpecialty,
        city: techCity,
        neighborhood: techNeighborhood.trim().slice(0, 80),
        bio: techBio.trim().slice(0, 800),
        hourlyRateFcfa: parsedRate,
        experienceYears: parsedYears,
        available: true,
        mediaType: uploadedUrls.length > 0 ? 'photos' : 'none',
        mediaUrls: uploadedUrls,
      });

      onTechnicianCompleted(savedAccount, savedTech);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer votre fiche technicien.'
      );
    } finally {
      setUploadPct(null);
      setSubmitting(false);
    }
  };

  const handleCompanySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    const spamErr = checkFormAntiSpam('onboarding-company', honeypot, 800);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    const nameErr = validateTextRange(compName, "Le nom de l'entreprise", 2, 100);
    if (nameErr) {
      setErrorMsg(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(compPhone, true);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const sectorErr = validateTextRange(compSector, "Le secteur d'activité", 3, 80);
    if (sectorErr) {
      setErrorMsg(sectorErr);
      return;
    }
    const hoodErr = validateTextRange(compNeighborhood, 'Le quartier / siège', 2, 80);
    if (hoodErr) {
      setErrorMsg(hoodErr);
      return;
    }
    const budgetErr = validatePositiveFcfa(
      compBudget,
      'Le budget de départ',
      1000,
      500_000_000
    );
    if (budgetErr) {
      setErrorMsg(budgetErr);
      return;
    }
    const parsedBudget = Math.round(Number(compBudget));
    const descErr = validateTextRange(compDescription, 'La description', 15, 1000);
    if (descErr) {
      setErrorMsg(descErr);
      return;
    }

    setErrorMsg('');
    setSubmitting(true);
    try {
      const cleanCompName = compName.trim().slice(0, 100);
      const cleanPhone = compPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
      const ownerName = (
        userAccount?.displayName ||
        currentUser.displayName ||
        cleanCompName
      ).slice(0, VALIDATION_LIMITS.NAME_MAX);
      const avatarUrl = userAccount?.avatarUrl || currentUser.photoURL || '';

      const savedAccount = await saveSupabaseUserAccount({
        uid: currentUser.uid,
        email: currentUser.email || userAccount?.email || '',
        displayName: ownerName,
        phone: cleanPhone,
        city: compCity,
        accountType: 'client',
        avatarUrl,
      });

      const uploadedUrls = await uploadPhotosBatch(compPhotos);

      const savedCompany = await createSupabaseCompany({
        ownerUid: currentUser.uid,
        ownerName,
        ownerAvatarUrl: avatarUrl,
        whatsappPhone: cleanPhone,
        name: cleanCompName,
        sector: compSector.trim().slice(0, 80),
        city: compCity,
        neighborhood: compNeighborhood.trim().slice(0, 80),
        teamSize: compTeamSize.trim().slice(0, 60) || '5-15 techniciens',
        certifications: compCertifications.trim().slice(0, 200),
        description: compDescription.trim().slice(0, 1000),
        startingBudgetFcfa: parsedBudget,
        mediaType: uploadedUrls.length > 0 ? 'photos' : 'none',
        mediaUrls: uploadedUrls,
      });

      onCompanyCompleted(savedAccount, savedCompany);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer votre entreprise."
      );
    } finally {
      setUploadPct(null);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-gradient-to-b dark:from-[#0B1A36] dark:via-[#0F2043] dark:to-[#09152C] text-slate-900 dark:text-white flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-[28px] bg-white dark:bg-[#0F2145] border border-slate-200 dark:border-white/10 shadow-2xl p-6 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#2563EB] flex items-center justify-center shadow-md shadow-blue-600/25 shrink-0">
            <HardHat className="w-6 h-6 text-white" />
          </div>
          <div className="text-left">
            <p className="font-display text-2xl font-extrabold leading-none tracking-tight text-slate-900 dark:text-white">
              FJ<span className="text-[#2563EB] dark:text-[#60A5FA]">-Tech</span>
            </p>
            <p className="text-[11px] font-bold tracking-wider text-blue-600 dark:text-[#60A5FA] uppercase mt-0.5">
              Cameroun
            </p>
          </div>
        </div>

        {mode === 'auth' && (
          <div className="space-y-5">
            <div className="text-center space-y-1.5">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-balance">
                Bienvenue sur FJ-Tech
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Choisissez votre profil puis connectez-vous pour accéder aux publications, techniciens, boutiques et entreprises.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                1. Choisissez votre profil
              </p>
              <RoleSelectorGrid
                selectedRole={selectedRole}
                onSelect={(role) => {
                  setErrorMsg('');
                  onSelectRole(role);
                }}
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                2. Connectez-vous pour entrer
              </p>
              <AuthProviderButtons
                disabled={submitting}
                onSelectProvider={handleAuthSubmit}
              />
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-white/10 flex items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="hover:text-slate-800 dark:hover:text-white underline underline-offset-4 cursor-pointer"
              >
                Confidentialité
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-slate-800 dark:hover:text-white underline underline-offset-4 cursor-pointer"
              >
                Conditions d&apos;utilisation
              </button>
            </div>
          </div>
        )}

        {mode === 'role' && (
          <div className="space-y-5">
            <div className="text-center space-y-1.5">
              <h1 className="font-display text-2xl font-extrabold tracking-tight">
                Quel est votre profil ?
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Sélectionnez votre compte pour personnaliser votre accès à FJ-Tech.
              </p>
            </div>

            <RoleSelectorGrid
              selectedRole={selectedRole}
              onSelect={(role) => {
                setErrorMsg('');
                onSelectRole(role);
              }}
            />

            {errorMsg && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleRoleContinue()}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {submitting ? 'Enregistrement...' : 'Continuer'}
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Se déconnecter
            </button>
          </div>
        )}

        {mode === 'technician' && (
          <form onSubmit={(e) => void handleTechnicianSubmit(e)} className="space-y-4">
            <HoneypotField value={honeypot} onChange={setHoneypot} />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  onChangeMode('role');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Changer de profil
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Déconnexion
              </button>
            </div>

            <div className="text-center space-y-1">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                Complétez votre fiche technicien
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Ces informations permettent aux clients de vous trouver et de vous contacter.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom complet / Atelier
                </label>
                <input
                  type="text"
                  value={techName}
                  onChange={(e) => setTechName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.NAME_MAX}
                  required
                  placeholder="Ex: Paul Électricité"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Téléphone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={techPhone}
                  onChange={(e) => setTechPhone(e.target.value)}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  required
                  placeholder="+237 6XX XX XX XX"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Métier / Spécialité
              </label>
              <select
                value={techSpecialty}
                onChange={(e) => setTechSpecialty(e.target.value)}
                className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
              >
                {SPECIALTY_OPTIONS.map((spec) => (
                  <option key={spec} value={spec}>
                    {spec}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ville
                </label>
                <select
                  value={techCity}
                  onChange={(e) => setTechCity(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 text-sm focus:outline-none focus:border-blue-500"
                >
                  {CITY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Quartier
                </label>
                <input
                  type="text"
                  value={techNeighborhood}
                  onChange={(e) => setTechNeighborhood(e.target.value)}
                  maxLength={80}
                  required
                  placeholder="Ex: Akwa, Biyem-Assi..."
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tarif indicatif (FCFA)
                </label>
                <input
                  type="number"
                  min={500}
                  max={5000000}
                  value={techHourlyRate}
                  onChange={(e) => setTechHourlyRate(e.target.value)}
                  required
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm tabular-nums focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Expérience (ans)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={techExperience}
                  onChange={(e) => setTechExperience(e.target.value)}
                  required
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm tabular-nums focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Présentation de vos services
              </label>
              <textarea
                value={techBio}
                onChange={(e) => setTechBio(e.target.value)}
                rows={3}
                maxLength={800}
                required
                placeholder="Décrivez brièvement vos compétences et interventions..."
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>

            <RealizationPhotosPicker
              photos={techPhotos}
              disabled={submitting}
              uploadPct={uploadPct}
              onAddFiles={(files) => void handleAddPhotos(files, techPhotos, setTechPhotos)}
              onRemoveAt={(idx) => handleRemovePhoto(idx, setTechPhotos)}
            />

            {errorMsg && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {submitting ? 'Publication...' : 'Publier ma fiche et entrer'}
            </button>
          </form>
        )}

        {mode === 'company' && (
          <form onSubmit={(e) => void handleCompanySubmit(e)} className="space-y-4">
            <HoneypotField value={honeypot} onChange={setHoneypot} />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  onChangeMode('role');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Changer de profil
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Déconnexion
              </button>
            </div>

            <div className="text-center space-y-1">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                Complétez votre fiche entreprise
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Inscrivez votre société dans l’annuaire pour recevoir des demandes de devis.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom de l&apos;entreprise
                </label>
                <input
                  type="text"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  maxLength={100}
                  required
                  placeholder="Ex: Ingénierie Cameroun SARL"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Téléphone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={compPhone}
                  onChange={(e) => setCompPhone(e.target.value)}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  required
                  placeholder="+237 6XX XX XX XX"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Secteur d&apos;activité
              </label>
              <input
                type="text"
                value={compSector}
                onChange={(e) => setCompSector(e.target.value)}
                maxLength={80}
                required
                placeholder="Ex: BTP, Énergie Solaire, Froid Industriel"
                className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ville
                </label>
                <select
                  value={compCity}
                  onChange={(e) => setCompCity(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 text-sm focus:outline-none focus:border-blue-500"
                >
                  {CITY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Quartier / Siège
                </label>
                <input
                  type="text"
                  value={compNeighborhood}
                  onChange={(e) => setCompNeighborhood(e.target.value)}
                  maxLength={80}
                  required
                  placeholder="Ex: Akwa, Bastos..."
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Effectif / Équipe
                </label>
                <input
                  type="text"
                  value={compTeamSize}
                  onChange={(e) => setCompTeamSize(e.target.value)}
                  maxLength={60}
                  placeholder="Ex: 5-15 techniciens"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Budget départ (FCFA)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={500000000}
                  value={compBudget}
                  onChange={(e) => setCompBudget(e.target.value)}
                  required
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm tabular-nums focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Certifications / Références (optionnel)
              </label>
              <input
                type="text"
                value={compCertifications}
                onChange={(e) => setCompCertifications(e.target.value)}
                maxLength={200}
                placeholder="Ex: Agrément BTP, ISO, RCCM..."
                className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Présentation de l&apos;entreprise
              </label>
              <textarea
                value={compDescription}
                onChange={(e) => setCompDescription(e.target.value)}
                rows={3}
                maxLength={1000}
                required
                placeholder="Présentez vos domaines d'expertise et chantiers réalisés..."
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>

            <RealizationPhotosPicker
              photos={compPhotos}
              disabled={submitting}
              uploadPct={uploadPct}
              onAddFiles={(files) => void handleAddPhotos(files, compPhotos, setCompPhotos)}
              onRemoveAt={(idx) => handleRemovePhoto(idx, setCompPhotos)}
            />

            {errorMsg && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {submitting ? 'Enregistrement...' : 'Inscrire mon entreprise et entrer'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
