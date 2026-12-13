import { supabase } from './supabase';
import { sanitizeMediaUrl } from './url';
import type {
  AppNotification,
  BoutiqueOrder,
  BoutiqueProduct,
  CompanyListing,
  CompanyQuote,
  FavoriteItem,
  FjMessage,
  FollowItem,
  NotificationType,
  ReviewItem,
  ServiceRequest,
  ServiceRequestStatus,
  ShopStorefront,
  StoryInteraction,
  TechnicianProfile,
  UserAccount,
  VideoComment,
  VideoLike,
} from '../types';

export const SUPABASE_SYNC_EVENT = 'fj:supabase-sync';

export function emitSupabaseSync(scope: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SUPABASE_SYNC_EVENT, { detail: { scope } }));
  }
}

export function formatSupabaseError(error: unknown, fallbackMessage: string): string {
  if (!error) return fallbackMessage;
  const typed = error as { code?: string; message?: string; details?: string };
  const msg = String(typed.message || (error instanceof Error ? error.message : '') || '').trim();
  const code = String(typed.code || '').trim();
  const lower = msg.toLowerCase();

  if (code === 'PGRST205' || lower.includes('schema cache') || lower.includes('does not exist')) {
    return 'Configuration Supabase incomplète : exécutez le script supabase_schema.sql dans Supabase SQL Editor.';
  }
  if (
    code === '42501' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied')
  ) {
    return 'Autorisation refusée. Reconnectez-vous avec Google puis réessayez.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Connexion réseau instable. Vérifiez votre internet et réessayez.';
  }
  return msg || fallbackMessage;
}

function isMissingTableError(error: unknown): boolean {
  if (!error) return false;
  const typed = error as { code?: string; message?: string };
  const msg = String(typed.message || '').toLowerCase();
  return (
    typed.code === 'PGRST205' ||
    typed.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

// --- Mappers ---

function mapProfileRowToUserAccount(row: Record<string, unknown>): UserAccount {
  return {
    uid: String(row.id || ''),
    displayName: String(row.full_name || row.email || 'Membre FJ'),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    city: String(row.city || 'Bertoua'),
    accountType:
      row.account_type === 'technician' || row.role === 'technician' ? 'technician' : 'client',
    avatarUrl: sanitizeMediaUrl(String(row.avatar_url || '')),
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function mapTechnicianRow(row: Record<string, unknown>): TechnicianProfile {
  const mediaUrls = Array.isArray(row.media_urls)
    ? row.media_urls.map((u) => sanitizeMediaUrl(String(u))).filter(Boolean)
    : [];
  return {
    id: String(row.id || row.uid || ''),
    uid: String(row.uid || row.id || ''),
    name: String(row.name || ''),
    avatarUrl: sanitizeMediaUrl(String(row.avatar_url || '')),
    whatsappPhone: String(row.whatsapp_phone || ''),
    specialty: String(row.specialty || ''),
    city: String(row.city || ''),
    neighborhood: String(row.neighborhood || ''),
    bio: String(row.bio || ''),
    hourlyRateFcfa: Number(row.hourly_rate_fcfa || 5000),
    experienceYears: Number(row.experience_years || 1),
    rating: Number(row.rating || 5),
    reviewCount: Number(row.review_count || 0),
    available: Boolean(row.available ?? true),
    verified: Boolean(row.verified),
    mediaType: row.media_type === 'photos' && mediaUrls.length > 0 ? 'photos' : 'none',
    mediaUrls: row.media_type === 'photos' ? mediaUrls : [],
  };
}

function mapServiceRequestRow(row: Record<string, unknown>): ServiceRequest {
  return {
    id: String(row.id || ''),
    clientUid: String(row.client_uid || ''),
    clientName: String(row.client_name || ''),
    clientPhone: String(row.client_phone || ''),
    technicianUid: String(row.technician_uid || ''),
    technicianName: String(row.technician_name || ''),
    category: String(row.category || ''),
    city: String(row.city || ''),
    neighborhood: String(row.neighborhood || ''),
    description: String(row.description || ''),
    preferredDate: String(row.preferred_date || ''),
    estimatedBudgetFcfa: Number(row.estimated_budget_fcfa || 0),
    status: (row.status as ServiceRequestStatus) || 'pending',
    responseNote: row.response_note ? String(row.response_note) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

const ENCODED_TYPE_PREFIX_REGEX =
  /^\[(follow|publication|statut|comment|like|review|order|quote)\]\s*/;

const VALID_NOTIFICATION_TYPES = new Set<NotificationType>([
  'message',
  'service_request',
  'service_response',
  'follow',
  'publication',
  'statut',
  'comment',
  'like',
  'review',
  'order',
  'quote',
]);

function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  const rawType = String(row.type || 'message') as NotificationType;
  let resolvedType: NotificationType = VALID_NOTIFICATION_TYPES.has(rawType)
    ? rawType
    : 'service_response';
  let contextTitle = String(row.context_title || '');
  const prefixMatch = contextTitle.match(ENCODED_TYPE_PREFIX_REGEX);
  if (prefixMatch) {
    resolvedType = prefixMatch[1] as NotificationType;
    contextTitle = contextTitle.slice(prefixMatch[0].length);
  }

  return {
    id: String(row.id || ''),
    recipientUid: String(row.recipient_uid || ''),
    senderUid: String(row.sender_uid || ''),
    senderName: String(row.sender_name || ''),
    senderAvatarUrl: sanitizeMediaUrl(String(row.sender_avatar_url || '')),
    type: resolvedType,
    title: String(row.title || ''),
    body: String(row.body || ''),
    contextTitle,
    relatedId: String(row.related_id || ''),
    read: Boolean(row.read),
    createdAt: row.created_at,
  };
}

export async function insertSupabaseNotification(params: {
  recipientUid: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  type: NotificationType;
  title: string;
  body: string;
  contextTitle?: string;
  relatedId?: string;
  createdAt?: string;
}): Promise<boolean> {
  if (!params.recipientUid || !params.senderUid || params.recipientUid === params.senderUid) {
    return false;
  }

  const nowIso = params.createdAt || new Date().toISOString();
  const safeSenderName = (params.senderName || 'Membre FJ').trim().slice(0, 80) || 'Membre FJ';
  const safeTitle = (params.title || 'Nouvelle activité').trim().slice(0, 120);
  const safeBody = (params.body || 'Nouvelle activité sur FJ Cameroun.').trim().slice(0, 300);
  const safeContext = (params.contextTitle || '').trim().slice(0, 100);
  const safeAvatar = sanitizeMediaUrl(params.senderAvatarUrl || '').slice(0, 1000);
  const safeRelated = (params.relatedId || '').slice(0, 128);

  let { error } = await supabase.from('notifications').insert({
    recipient_uid: params.recipientUid,
    sender_uid: params.senderUid,
    sender_name: safeSenderName,
    sender_avatar_url: safeAvatar,
    type: params.type,
    title: safeTitle,
    body: safeBody,
    context_title: safeContext,
    related_id: safeRelated,
    read: false,
    created_at: nowIso,
  });

  if (
    error &&
    params.type !== 'message' &&
    params.type !== 'service_request' &&
    params.type !== 'service_response' &&
    (error.code === '23514' || String(error.message || '').toLowerCase().includes('check'))
  ) {
    const taggedContext = `[${params.type}] ${safeContext}`.trim().slice(0, 120);
    const fallbackRes = await supabase.from('notifications').insert({
      recipient_uid: params.recipientUid,
      sender_uid: params.senderUid,
      sender_name: safeSenderName,
      sender_avatar_url: safeAvatar,
      type: 'service_response',
      title: safeTitle,
      body: safeBody,
      context_title: taggedContext,
      related_id: safeRelated,
      read: false,
      created_at: nowIso,
    });
    error = fallbackRes.error;
  }

  if (error) {
    console.warn('Supabase notifications insert error:', error.code, error.message);
    return false;
  }

  emitSupabaseSync('notifications');
  return true;
}

export async function notifyFollowersAboutActivity(params: {
  followerUids: string[];
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  type: 'publication' | 'statut';
  title: string;
  body: string;
  contextTitle?: string;
  relatedId?: string;
}): Promise<void> {
  const uniqueRecipients = Array.from(
    new Set(
      params.followerUids
        .map((id) => String(id || '').trim())
        .filter((id) => Boolean(id) && id !== params.senderUid)
    )
  ).slice(0, 40);

  if (uniqueRecipients.length === 0) return;

  await Promise.allSettled(
    uniqueRecipients.map((recipientUid) =>
      insertSupabaseNotification({
        recipientUid,
        senderUid: params.senderUid,
        senderName: params.senderName,
        senderAvatarUrl: params.senderAvatarUrl,
        type: params.type,
        title: params.title,
        body: params.body,
        contextTitle: params.contextTitle,
        relatedId: params.relatedId,
      })
    )
  );
}

function mapFjMessageRow(row: Record<string, unknown>): FjMessage {
  return {
    id: String(row.id || ''),
    senderUid: String(row.sender_uid || ''),
    senderName: String(row.sender_name || ''),
    senderAvatarUrl: sanitizeMediaUrl(String(row.sender_avatar_url || '')),
    recipientUid: String(row.recipient_uid || ''),
    recipientName: String(row.recipient_name || ''),
    contextTitle: String(row.context_title || ''),
    text: String(row.text || ''),
    createdAt: row.created_at,
  };
}

function mapFollowRow(row: Record<string, unknown>): FollowItem {
  return {
    id: String(row.id || ''),
    followerUid: String(row.follower_uid || ''),
    targetTechId: String(row.target_tech_id || ''),
    targetName: String(row.target_name || ''),
    followerName: String(row.follower_name || ''),
    followerAvatarUrl: sanitizeMediaUrl(String(row.follower_avatar_url || '')),
    targetAvatarUrl: sanitizeMediaUrl(String(row.target_avatar_url || '')),
    createdAt: row.created_at,
  };
}

function mapFavoriteRow(row: Record<string, unknown>): FavoriteItem {
  return {
    id: String(row.id || ''),
    userUid: String(row.user_uid || ''),
    technicianId: String(row.technician_id || ''),
    technicianUid: String(row.technician_uid || ''),
    technicianName: String(row.technician_name || ''),
    specialty: String(row.specialty || ''),
    city: String(row.city || ''),
    neighborhood: String(row.neighborhood || ''),
    hourlyRateFcfa: Number(row.hourly_rate_fcfa || 0),
    avatarUrl: sanitizeMediaUrl(String(row.avatar_url || '')),
    whatsappPhone: String(row.whatsapp_phone || ''),
    createdAt: row.created_at,
  };
}

function mapReviewRow(row: Record<string, unknown>): ReviewItem {
  return {
    id: String(row.id || ''),
    authorUid: String(row.author_uid || ''),
    authorName: String(row.author_name || ''),
    technicianId: String(row.technician_id || ''),
    rating: Number(row.rating || 5),
    comment: String(row.comment || ''),
    createdAt: row.created_at,
  };
}

function mapShopRow(row: Record<string, unknown>): ShopStorefront {
  return {
    id: String(row.id || ''),
    ownerUid: String(row.owner_uid || ''),
    ownerName: String(row.owner_name || ''),
    ownerAvatarUrl: sanitizeMediaUrl(String(row.owner_avatar_url || '')),
    whatsappPhone: String(row.whatsapp_phone || ''),
    name: String(row.name || ''),
    city: String(row.city || ''),
    category: String(row.category || ''),
    description: String(row.description || ''),
    logoUrl: sanitizeMediaUrl(String(row.logo_url || '')),
    accentColor: String(row.accent_color || '#2563EB'),
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function mapBoutiqueItemRow(row: Record<string, unknown>): BoutiqueProduct {
  return {
    id: String(row.id || ''),
    ownerUid: String(row.owner_uid || ''),
    ownerName: String(row.owner_name || ''),
    ownerAvatarUrl: sanitizeMediaUrl(String(row.owner_avatar_url || '')),
    whatsappPhone: String(row.whatsapp_phone || ''),
    shopId: String(row.shop_id || ''),
    shopName: String(row.shop_name || ''),
    shopLogoUrl: sanitizeMediaUrl(String(row.shop_logo_url || '')),
    title: String(row.title || ''),
    category: String(row.category || ''),
    brand: String(row.brand || ''),
    priceFcfa: Number(row.price_fcfa || 0),
    stockCity: String(row.stock_city || ''),
    description: String(row.description || ''),
    imageUrls: Array.isArray(row.image_urls)
      ? row.image_urls.map((u) => sanitizeMediaUrl(String(u))).filter(Boolean)
      : [],
    specs: ['Vendeur vérifié FJ', 'Paiement à la livraison'],
    accentColor: String(row.accent_color || '#2563EB'),
  };
}

function mapOrderRow(row: Record<string, unknown>): BoutiqueOrder {
  return {
    id: String(row.id || ''),
    buyerUid: String(row.buyer_uid || ''),
    buyerName: String(row.buyer_name || ''),
    buyerPhone: String(row.buyer_phone || ''),
    city: String(row.city || ''),
    deliveryAddress: String(row.delivery_address || ''),
    itemTitles: Array.isArray(row.item_titles) ? row.item_titles.map(String) : [],
    totalFcfa: Number(row.total_fcfa || 0),
    status: (row.status as BoutiqueOrder['status']) || 'pending',
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function mapCompanyRow(row: Record<string, unknown>): CompanyListing {
  const mediaUrls = Array.isArray(row.media_urls)
    ? row.media_urls.map((u) => sanitizeMediaUrl(String(u))).filter(Boolean)
    : [];
  return {
    id: String(row.id || ''),
    ownerUid: String(row.owner_uid || ''),
    ownerName: String(row.owner_name || ''),
    ownerAvatarUrl: sanitizeMediaUrl(String(row.owner_avatar_url || '')),
    whatsappPhone: String(row.whatsapp_phone || ''),
    name: String(row.name || ''),
    sector: String(row.sector || ''),
    city: String(row.city || ''),
    neighborhood: String(row.neighborhood || ''),
    teamSize: String(row.team_size || ''),
    certifications: String(row.certifications || ''),
    description: String(row.description || ''),
    startingBudgetFcfa: Number(row.starting_budget_fcfa || 0),
    mediaType: row.media_type === 'photos' && mediaUrls.length > 0 ? 'photos' : 'none',
    mediaUrls: row.media_type === 'photos' ? mediaUrls : [],
  };
}

function mapQuoteRow(row: Record<string, unknown>): CompanyQuote {
  return {
    id: String(row.id || ''),
    clientUid: String(row.client_uid || ''),
    clientName: String(row.client_name || ''),
    clientPhone: String(row.client_phone || ''),
    companyId: String(row.company_id || ''),
    companyName: String(row.company_name || ''),
    city: String(row.city || ''),
    projectType: String(row.project_type || ''),
    details: String(row.details || ''),
    status: (row.status as CompanyQuote['status']) || 'pending',
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function mapVideoLikeRow(row: Record<string, unknown>): VideoLike {
  return {
    id: String(row.id || ''),
    videoId: String(row.video_id || ''),
    userUid: String(row.user_uid || ''),
    createdAt: row.created_at,
  };
}

function mapVideoCommentRow(row: Record<string, unknown>): VideoComment {
  return {
    id: String(row.id || ''),
    videoId: String(row.video_id || ''),
    authorUid: String(row.author_uid || ''),
    authorName: String(row.author_name || ''),
    authorAvatarUrl: sanitizeMediaUrl(String(row.author_avatar_url || '')),
    text: String(row.text || ''),
    createdAt: row.created_at,
  };
}

// --- Profiles / User Account ---

export interface PublicProfileInfo {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  city: string;
  accountType: 'client' | 'technician';
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchPublicSupabaseProfile(uid: string): Promise<PublicProfileInfo | null> {
  const cleanUid = uid.trim();
  if (!cleanUid || !UUID_REGEX.test(cleanUid)) return null;
  const { data, error } = await supabase
    .from('public_profiles')
    .select('id, full_name, avatar_url, city, account_type')
    .eq('id', cleanUid)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as Record<string, unknown>;
  return {
    uid: String(row.id || cleanUid),
    displayName: String(row.full_name || 'Membre FJ').trim() || 'Membre FJ',
    avatarUrl: typeof row.avatar_url === 'string' && row.avatar_url ? row.avatar_url : undefined,
    city: String(row.city || 'Cameroun').trim() || 'Cameroun',
    accountType: row.account_type === 'technician' ? 'technician' : 'client',
  };
}

export async function fetchMySupabaseProfile(uid: string): Promise<UserAccount | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  if (error || !data) return null;
  return mapProfileRowToUserAccount(data as Record<string, unknown>);
}

export async function saveSupabaseUserAccount(params: {
  uid: string;
  email: string;
  displayName: string;
  phone: string;
  city: string;
  accountType: 'client' | 'technician';
  avatarUrl: string;
}): Promise<UserAccount> {
  const nowIso = new Date().toISOString();
  const extendedPayload = {
    id: params.uid,
    email: params.email,
    full_name: params.displayName,
    avatar_url: params.avatarUrl,
    role: params.accountType,
    phone: params.phone,
    city: params.city,
    account_type: params.accountType,
    updated_at: nowIso,
  };

  let res = await supabase
    .from('profiles')
    .upsert(extendedPayload, { onConflict: 'id' })
    .select('*')
    .single();

  if (res.error) {
    // Fallback if optional profile columns haven't been altered yet
    res = await supabase
      .from('profiles')
      .upsert(
        {
          id: params.uid,
          email: params.email,
          full_name: params.displayName,
          avatar_url: params.avatarUrl,
          role: params.accountType,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
  }

  if (res.error) {
    throw new Error(
      formatSupabaseError(res.error, 'Impossible d’enregistrer votre profil pour le moment.')
    );
  }

  emitSupabaseSync('profile');
  return {
    ...mapProfileRowToUserAccount(res.data as Record<string, unknown>),
    phone: params.phone,
    city: params.city,
    accountType: params.accountType,
    avatarUrl: params.avatarUrl,
  };
}

// --- Technicians ---

export async function fetchSupabaseTechnicians(
  cityFilter = 'Toutes les villes',
  limitCount = 100
): Promise<TechnicianProfile[]> {
  let req = supabase
    .from('technicians')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(limitCount);

  if (cityFilter && cityFilter !== 'Toutes les villes') {
    req = req.ilike('city', `${cityFilter}%`);
  }

  const { data, error } = await req;
  if (error || !Array.isArray(data)) {
    if (error && !isMissingTableError(error)) {
      console.warn('Supabase technicians fetch error:', error.message);
    }
    return [];
  }
  return (data as Record<string, unknown>[]).map(mapTechnicianRow);
}

export async function fetchMySupabaseTechnician(uid: string): Promise<TechnicianProfile | null> {
  const { data, error } = await supabase
    .from('technicians')
    .select('*')
    .eq('uid', uid)
    .maybeSingle();

  if (error || !data) return null;
  return mapTechnicianRow(data as Record<string, unknown>);
}

export async function saveSupabaseTechnicianProfile(params: {
  uid: string;
  name: string;
  avatarUrl: string;
  whatsappPhone: string;
  specialty: string;
  city: string;
  neighborhood: string;
  bio: string;
  hourlyRateFcfa: number;
  experienceYears: number;
  available: boolean;
  mediaType: 'none' | 'photos';
  mediaUrls: string[];
  existingVerified?: boolean;
  existingRating?: number;
  existingReviewCount?: number;
}): Promise<TechnicianProfile> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({
      data: { session: null },
    }));
    if (!refreshed.session) {
      throw new Error('Votre session Google a expiré. Reconnectez-vous avec Google puis réessayez.');
    }
  }

  const nowIso = new Date().toISOString();
  const mutableFields = {
    name: params.name,
    avatar_url: params.avatarUrl,
    whatsapp_phone: params.whatsappPhone,
    specialty: params.specialty,
    city: params.city,
    neighborhood: params.neighborhood,
    bio: params.bio,
    hourly_rate_fcfa: params.hourlyRateFcfa,
    experience_years: params.experienceYears,
    available: params.available,
    media_type: params.mediaType,
    media_urls: params.mediaUrls,
    thumbnail_url: '',
    updated_at: nowIso,
  };

  // Detect existing technician row so updates use SQL UPDATE (never INSERT ... ON CONFLICT),
  // preventing PostgreSQL technicians_insert_own RLS (review_count = 0) from blocking unverified
  // technicians with reviews, while clearly explaining the lock when already verified.
  const { data: existingById } = await supabase
    .from('technicians')
    .select('id, verified')
    .eq('id', params.uid)
    .maybeSingle();

  let existingId = existingById?.id ? String(existingById.id) : '';
  let existingVerified = Boolean(existingById?.verified);
  if (!existingId) {
    const { data: existingByUid } = await supabase
      .from('technicians')
      .select('id, verified')
      .eq('uid', params.uid)
      .maybeSingle();
    existingId = existingByUid?.id ? String(existingByUid.id) : '';
    existingVerified = Boolean(existingByUid?.verified);
  }

  if (existingId && (existingVerified || params.existingVerified)) {
    throw new Error(
      "Autorisation refusée : votre fiche technicien est déjà vérifiée. Pour garantir la fiabilité et la sécurité des clients, les informations d'un profil vérifié sont verrouillées. Contactez le support FJ-Tech pour toute modification."
    );
  }

  let savedData: Record<string, unknown> | null = null;
  let saveError: unknown = null;

  if (existingId) {
    const res = await supabase
      .from('technicians')
      .update(mutableFields)
      .eq('id', existingId)
      .select('*')
      .single();
    savedData = res.data as Record<string, unknown> | null;
    saveError = res.error;
  } else {
    const insertRes = await supabase
      .from('technicians')
      .insert({
        id: params.uid,
        uid: params.uid,
        ...mutableFields,
        rating: 5,
        review_count: 0,
        verified: false,
      })
      .select('*')
      .single();

    if (insertRes.error && (insertRes.error as { code?: string }).code === '23505') {
      const updateRes = await supabase
        .from('technicians')
        .update(mutableFields)
        .eq('id', params.uid)
        .select('*')
        .single();
      savedData = updateRes.data as Record<string, unknown> | null;
      saveError = updateRes.error;
    } else {
      savedData = insertRes.data as Record<string, unknown> | null;
      saveError = insertRes.error;
    }
  }

  if (saveError || !savedData) {
    throw new Error(
      formatSupabaseError(saveError, 'Impossible d’enregistrer votre fiche technicien.')
    );
  }

  emitSupabaseSync('technicians');
  return mapTechnicianRow(savedData);
}

export async function toggleSupabaseTechnicianVerified(
  techId: string,
  nextVerified: boolean
): Promise<void> {
  const { error } = await supabase
    .from('technicians')
    .update({ verified: nextVerified, updated_at: new Date().toISOString() })
    .eq('id', techId);
  if (error) {
    throw new Error(
      formatSupabaseError(error, 'Impossible de modifier le statut de vérification.')
    );
  }
  emitSupabaseSync('technicians');
}

// --- Service Requests & Notifications ---

export async function fetchMySupabaseServiceRequests(uid: string): Promise<{
  sent: ServiceRequest[];
  received: ServiceRequest[];
}> {
  const [sentRes, recvRes] = await Promise.all([
    supabase
      .from('service_requests')
      .select('*')
      .eq('client_uid', uid)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('service_requests')
      .select('*')
      .eq('technician_uid', uid)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (sentRes.error && !isMissingTableError(sentRes.error)) {
    console.warn('Supabase sent service_requests error:', sentRes.error.message);
  }
  if (recvRes.error && !isMissingTableError(recvRes.error)) {
    console.warn('Supabase received service_requests error:', recvRes.error.message);
  }

  return {
    sent: Array.isArray(sentRes.data)
      ? (sentRes.data as Record<string, unknown>[]).map(mapServiceRequestRow)
      : [],
    received: Array.isArray(recvRes.data)
      ? (recvRes.data as Record<string, unknown>[]).map(mapServiceRequestRow)
      : [],
  };
}

export async function createSupabaseServiceRequest(params: {
  clientUid: string;
  clientName: string;
  clientPhone: string;
  senderAvatarUrl: string;
  technicianUid: string;
  technicianName: string;
  category: string;
  city: string;
  neighborhood: string;
  description: string;
  preferredDate: string;
  estimatedBudgetFcfa: number;
}): Promise<ServiceRequest> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('service_requests')
    .insert({
      client_uid: params.clientUid,
      client_name: params.clientName,
      client_phone: params.clientPhone,
      technician_uid: params.technicianUid,
      technician_name: params.technicianName,
      category: params.category,
      city: params.city,
      neighborhood: params.neighborhood,
      description: params.description,
      preferred_date: params.preferredDate,
      estimated_budget_fcfa: params.estimatedBudgetFcfa,
      status: 'pending',
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, "Impossible d'envoyer votre demande pour le moment.")
    );
  }

  const created = mapServiceRequestRow(data as Record<string, unknown>);

  if (params.technicianUid && params.technicianUid !== params.clientUid) {
    await insertSupabaseNotification({
      recipientUid: params.technicianUid,
      senderUid: params.clientUid,
      senderName: params.clientName,
      senderAvatarUrl: params.senderAvatarUrl,
      type: 'service_request',
      title: `Nouvelle demande de service de ${params.clientName}`,
      body: params.description,
      contextTitle: `${params.category} · ${params.city}`,
      relatedId: created.id,
      createdAt: nowIso,
    });
  }

  emitSupabaseSync('service_requests');
  return created;
}

export async function updateSupabaseServiceRequestStatus(params: {
  requestId: string;
  status: ServiceRequestStatus;
  responseNote?: string;
  actorUid: string;
  actorName: string;
  actorAvatarUrl: string;
  recipientUid: string;
  notificationTitle: string;
  notificationBody: string;
  contextTitle: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: params.status,
    updated_at: nowIso,
  };
  if (params.responseNote) {
    updatePayload.response_note = params.responseNote;
  }

  const { error } = await supabase
    .from('service_requests')
    .update(updatePayload)
    .eq('id', params.requestId);

  if (error) {
    throw new Error(
      formatSupabaseError(error, 'Impossible de mettre à jour le statut de la demande.')
    );
  }

  if (params.recipientUid && params.recipientUid !== params.actorUid) {
    await insertSupabaseNotification({
      recipientUid: params.recipientUid,
      senderUid: params.actorUid,
      senderName: params.actorName,
      senderAvatarUrl: params.actorAvatarUrl,
      type: 'service_response',
      title: params.notificationTitle,
      body: params.notificationBody,
      contextTitle: params.contextTitle,
      relatedId: params.requestId,
      createdAt: nowIso,
    });
  }

  emitSupabaseSync('service_requests');
}

export async function sendSupabaseServiceRequestResponse(params: {
  requestId: string;
  responseNote: string;
  actorUid: string;
  actorName: string;
  actorAvatarUrl: string;
  clientUid: string;
  contextTitle: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('service_requests')
    .update({
      response_note: params.responseNote,
      updated_at: nowIso,
    })
    .eq('id', params.requestId);

  if (error) {
    throw new Error(
      formatSupabaseError(error, 'Impossible d’envoyer la réponse au client.')
    );
  }

  if (params.clientUid && params.clientUid !== params.actorUid) {
    await insertSupabaseNotification({
      recipientUid: params.clientUid,
      senderUid: params.actorUid,
      senderName: params.actorName,
      senderAvatarUrl: params.actorAvatarUrl,
      type: 'service_response',
      title: `Réponse de ${params.actorName} à votre demande`,
      body: params.responseNote,
      contextTitle: params.contextTitle,
      relatedId: params.requestId,
      createdAt: nowIso,
    });
  }

  emitSupabaseSync('service_requests');
}

export async function fetchMySupabaseNotifications(uid: string): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('recipient_uid', uid)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error || !Array.isArray(data)) {
    if (error && !isMissingTableError(error)) {
      console.warn('Supabase notifications fetch error:', error.message);
    }
    return [];
  }
  return (data as Record<string, unknown>[]).map(mapNotificationRow);
}

export async function markSupabaseNotificationRead(notificationId: string): Promise<void> {
  await supabase.from('notifications').update({ read: true }).eq('id', notificationId);
  emitSupabaseSync('notifications');
}

export async function markAllSupabaseNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  await supabase.from('notifications').update({ read: true }).in('id', notificationIds);
  emitSupabaseSync('notifications');
}

export async function deleteSupabaseNotification(notificationId: string): Promise<void> {
  await supabase.from('notifications').delete().eq('id', notificationId);
  emitSupabaseSync('notifications');
}

// --- Direct FJ Messages ---

export async function fetchMySupabaseFjMessages(uid: string): Promise<FjMessage[]> {
  const [sentRes, recvRes] = await Promise.all([
    supabase
      .from('fj_messages')
      .select('*')
      .eq('sender_uid', uid)
      .order('created_at', { ascending: true })
      .limit(150),
    supabase
      .from('fj_messages')
      .select('*')
      .eq('recipient_uid', uid)
      .order('created_at', { ascending: true })
      .limit(150),
  ]);

  const combined = new Map<string, FjMessage>();
  for (const list of [sentRes.data, recvRes.data]) {
    if (Array.isArray(list)) {
      for (const row of list as Record<string, unknown>[]) {
        const msg = mapFjMessageRow(row);
        combined.set(msg.id, msg);
      }
    }
  }
  return Array.from(combined.values()).sort(
    (a, b) => Date.parse(String(a.createdAt || '')) - Date.parse(String(b.createdAt || ''))
  );
}

export async function sendSupabaseFjMessage(params: {
  senderUid: string;
  senderName: string;
  senderAvatarUrl: string;
  recipientUid: string;
  recipientName: string;
  contextTitle: string;
  text: string;
  notificationTitle?: string;
}): Promise<FjMessage> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('fj_messages')
    .insert({
      sender_uid: params.senderUid,
      sender_name: params.senderName,
      sender_avatar_url: params.senderAvatarUrl,
      recipient_uid: params.recipientUid,
      recipient_name: params.recipientName,
      context_title: params.contextTitle,
      text: params.text,
      created_at: nowIso,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, "Impossible d'envoyer le message pour le moment.")
    );
  }

  const created = mapFjMessageRow(data as Record<string, unknown>);

  if (params.recipientUid && params.recipientUid !== params.senderUid) {
    await insertSupabaseNotification({
      recipientUid: params.recipientUid,
      senderUid: params.senderUid,
      senderName: params.senderName,
      senderAvatarUrl: params.senderAvatarUrl,
      type: 'message',
      title: params.notificationTitle || `Nouveau message de ${params.senderName}`,
      body: params.text,
      contextTitle: params.contextTitle || 'Discussion FJ Cameroun',
      relatedId: created.id,
      createdAt: nowIso,
    });
  }

  emitSupabaseSync('fj_messages');
  return created;
}

export interface UrgentDispatchRecipient {
  uid: string;
  name: string;
  avatarUrl?: string;
  whatsappPhone?: string;
}

export async function sendSupabaseUrgentDispatchMessages(params: {
  senderUid: string;
  senderName: string;
  senderAvatarUrl: string;
  category: string;
  city: string;
  details?: string;
  recipients: UrgentDispatchRecipient[];
}): Promise<{
  sentCount: number;
  failedCount: number;
  sentRecipients: UrgentDispatchRecipient[];
  messageText: string;
}> {
  const uniqueMap = new Map<string, UrgentDispatchRecipient>();
  for (const r of params.recipients) {
    const uid = String(r.uid || '').trim();
    if (!uid || uid === params.senderUid || uniqueMap.has(uid)) continue;
    uniqueMap.set(uid, { ...r, uid });
  }

  const targets = Array.from(uniqueMap.values());
  const cleanDetails = String(params.details || '').trim().slice(0, 600);
  const messageText = cleanDetails
    ? `Dépannage urgent (${params.category} · ${params.city}) : ${cleanDetails}`
    : `Dépannage urgent — ${params.category} (${params.city})`;
  const contextTitle = `Dépannage urgent · ${params.category} (${params.city})`.slice(0, 120);
  const notifTitle = `Dépannage urgent de ${params.senderName}`.slice(0, 120);

  const sentRecipients: UrgentDispatchRecipient[] = [];
  let failedCount = 0;

  for (let i = 0; i < targets.length; i += 5) {
    const batch = targets.slice(i, i + 5);
    const results = await Promise.allSettled(
      batch.map((tech) =>
        sendSupabaseFjMessage({
          senderUid: params.senderUid,
          senderName: params.senderName,
          senderAvatarUrl: params.senderAvatarUrl,
          recipientUid: tech.uid,
          recipientName: (tech.name || 'Technicien FJ').slice(0, 80),
          contextTitle,
          text: messageText,
          notificationTitle: notifTitle,
        })
      )
    );
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        sentRecipients.push(batch[idx]);
      } else {
        failedCount += 1;
      }
    });
  }

  return {
    sentCount: sentRecipients.length,
    failedCount,
    sentRecipients,
    messageText,
  };
}

// --- Statut Views & Reactions ---

const LOCAL_STATUT_INTERACTIONS_KEY = 'fj_statut_interactions_v1';

function readLocalStatutInteractions(statutId: string): StoryInteraction[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_STATUT_INTERACTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, StoryInteraction[]>;
    const list = parsed?.[statutId];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function upsertLocalStatutInteraction(item: StoryInteraction): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(LOCAL_STATUT_INTERACTIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, StoryInteraction[]>) : {};
    const current = Array.isArray(parsed[item.statutId]) ? parsed[item.statutId] : [];
    const existingIdx = current.findIndex((x) => x.viewerUid === item.viewerUid);
    if (existingIdx >= 0) {
      const existing = current[existingIdx];
      current[existingIdx] = {
        ...existing,
        ...item,
        reaction: item.reaction || existing.reaction || '',
        reactedAt: item.reactedAt || existing.reactedAt,
      };
    } else {
      current.unshift(item);
    }
    parsed[item.statutId] = current.slice(0, 150);
    // Keep cache bounded to most recent 40 stories
    const keys = Object.keys(parsed);
    if (keys.length > 40) {
      for (const oldKey of keys.slice(0, keys.length - 40)) {
        delete parsed[oldKey];
      }
    }
    localStorage.setItem(LOCAL_STATUT_INTERACTIONS_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage quota errors
  }
}

function mapStatutInteractionRow(row: Record<string, unknown>): StoryInteraction {
  return {
    id: String(row.id || ''),
    statutId: String(row.statut_id || ''),
    viewerUid: String(row.viewer_uid || ''),
    viewerName: String(row.viewer_name || 'Membre FJ'),
    viewerAvatarUrl: sanitizeMediaUrl(String(row.viewer_avatar_url || '')),
    reaction: row.reaction ? String(row.reaction) : '',
    viewedAt: row.viewed_at,
    reactedAt: row.reacted_at || undefined,
  };
}

export async function fetchSupabaseStatutInteractions(
  statutId: string,
  viewerUid?: string,
  isAuthor = false
): Promise<StoryInteraction[]> {
  if (!statutId || !viewerUid) return [];
  const localList = readLocalStatutInteractions(statutId).filter((item) =>
    isAuthor ? true : item.viewerUid === viewerUid
  );

  let req = supabase
    .from('statut_interactions')
    .select('*')
    .eq('statut_id', statutId);

  if (!isAuthor) {
    req = req.eq('viewer_uid', viewerUid);
  }

  const { data, error } = await req
    .order('viewed_at', { ascending: false })
    .limit(isAuthor ? 200 : 1);

  if (error || !Array.isArray(data)) {
    if (error && !isMissingTableError(error)) {
      console.warn('Supabase statut_interactions fetch error:', error.message);
    }
    return localList;
  }

  const merged = new Map<string, StoryInteraction>();
  for (const localItem of localList) {
    merged.set(localItem.viewerUid, localItem);
  }
  for (const row of data as Record<string, unknown>[]) {
    const mapped = mapStatutInteractionRow(row);
    if (!isAuthor && mapped.viewerUid !== viewerUid) continue;
    merged.set(mapped.viewerUid, mapped);
  }

  return Array.from(merged.values()).sort(
    (a, b) =>
      Date.parse(String(b.reactedAt || b.viewedAt || '')) -
      Date.parse(String(a.reactedAt || a.viewedAt || ''))
  );
}

export async function recordSupabaseStatutView(params: {
  statutId: string;
  viewerUid: string;
  viewerName: string;
  viewerAvatarUrl?: string;
}): Promise<void> {
  if (!params.statutId || !params.viewerUid) return;
  const interactionId = `${params.statutId}_${params.viewerUid}`;
  const nowIso = new Date().toISOString();
  const safeName = (params.viewerName || 'Membre FJ').trim().slice(0, 100) || 'Membre FJ';
  const safeAvatar = sanitizeMediaUrl(params.viewerAvatarUrl || '').slice(0, 1000);

  upsertLocalStatutInteraction({
    id: interactionId,
    statutId: params.statutId,
    viewerUid: params.viewerUid,
    viewerName: safeName,
    viewerAvatarUrl: safeAvatar,
    viewedAt: nowIso,
  });

  const { error } = await supabase.from('statut_interactions').upsert(
    {
      id: interactionId,
      statut_id: params.statutId,
      viewer_uid: params.viewerUid,
      viewer_name: safeName,
      viewer_avatar_url: safeAvatar,
      viewed_at: nowIso,
    },
    { onConflict: 'id', ignoreDuplicates: true }
  );

  if (error && !isMissingTableError(error)) {
    console.warn('Supabase statut view record error:', error.message);
  }
  emitSupabaseSync('statut_interactions');
}

export async function recordSupabaseStatutReaction(params: {
  statutId: string;
  viewerUid: string;
  viewerName: string;
  viewerAvatarUrl?: string;
  reaction: string;
}): Promise<void> {
  if (!params.statutId || !params.viewerUid || !params.reaction.trim()) return;
  const interactionId = `${params.statutId}_${params.viewerUid}`;
  const nowIso = new Date().toISOString();
  const safeName = (params.viewerName || 'Membre FJ').trim().slice(0, 100) || 'Membre FJ';
  const safeAvatar = sanitizeMediaUrl(params.viewerAvatarUrl || '').slice(0, 1000);
  const safeReaction = params.reaction.trim().slice(0, 16);

  upsertLocalStatutInteraction({
    id: interactionId,
    statutId: params.statutId,
    viewerUid: params.viewerUid,
    viewerName: safeName,
    viewerAvatarUrl: safeAvatar,
    reaction: safeReaction,
    viewedAt: nowIso,
    reactedAt: nowIso,
  });

  const { error } = await supabase.from('statut_interactions').upsert(
    {
      id: interactionId,
      statut_id: params.statutId,
      viewer_uid: params.viewerUid,
      viewer_name: safeName,
      viewer_avatar_url: safeAvatar,
      reaction: safeReaction,
      viewed_at: nowIso,
      reacted_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && !isMissingTableError(error)) {
    console.warn('Supabase statut reaction record error:', error.message);
  }
  emitSupabaseSync('statut_interactions');
}

// --- Follows, Favorites, Reviews ---

export async function fetchMySupabaseFollows(uid: string): Promise<{
  follows: FollowItem[];
  followers: FollowItem[];
}> {
  const [f1, f2] = await Promise.all([
    supabase.from('follows').select('*').eq('follower_uid', uid).limit(300),
    supabase.from('follows').select('*').eq('target_tech_id', uid).limit(150),
  ]);
  return {
    follows: Array.isArray(f1.data) ? (f1.data as Record<string, unknown>[]).map(mapFollowRow) : [],
    followers: Array.isArray(f2.data)
      ? (f2.data as Record<string, unknown>[]).map(mapFollowRow)
      : [],
  };
}

export async function toggleSupabaseFollow(params: {
  followerUid: string;
  targetTechId: string;
  targetName: string;
  followerName: string;
  followerAvatarUrl: string;
  targetAvatarUrl: string;
  existingId?: string;
}): Promise<'added' | 'removed'> {
  const followId = params.existingId || `${params.followerUid}_${params.targetTechId}`;
  if (params.existingId) {
    const { error } = await supabase.from('follows').delete().eq('id', followId);
    if (error) {
      throw new Error(formatSupabaseError(error, 'Impossible de modifier votre abonnement.'));
    }
    emitSupabaseSync('follows');
    return 'removed';
  }

  const { error } = await supabase.from('follows').upsert(
    {
      id: followId,
      follower_uid: params.followerUid,
      target_tech_id: params.targetTechId,
      target_name: params.targetName,
      follower_name: params.followerName,
      follower_avatar_url: params.followerAvatarUrl,
      target_avatar_url: params.targetAvatarUrl,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw new Error(formatSupabaseError(error, 'Impossible de vous abonner pour le moment.'));
  }

  await insertSupabaseNotification({
    recipientUid: params.targetTechId,
    senderUid: params.followerUid,
    senderName: params.followerName || 'Membre FJ',
    senderAvatarUrl: params.followerAvatarUrl,
    type: 'follow',
    title: `${params.followerName || 'Un membre'} s'est abonné(e) à vous`,
    body: 'Vous avez un nouvel abonné sur FJ Cameroun.',
    contextTitle: 'Nouvel abonné',
    relatedId: followId,
  });

  emitSupabaseSync('follows');
  return 'added';
}

export async function fetchMySupabaseFavorites(uid: string): Promise<FavoriteItem[]> {
  const { data, error } = await supabase
    .from('favorites')
    .select('*')
    .eq('user_uid', uid)
    .limit(200);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapFavoriteRow);
}

export async function toggleSupabaseFavorite(params: {
  userUid: string;
  tech: TechnicianProfile;
  existingId?: string;
}): Promise<'added' | 'removed'> {
  const favId = params.existingId || `${params.userUid}_${params.tech.uid}`;
  if (params.existingId) {
    const { error } = await supabase.from('favorites').delete().eq('id', favId);
    if (error) {
      throw new Error(formatSupabaseError(error, 'Impossible de retirer ce favori.'));
    }
    emitSupabaseSync('favorites');
    return 'removed';
  }

  const { error } = await supabase.from('favorites').upsert(
    {
      id: favId,
      user_uid: params.userUid,
      technician_id: params.tech.id,
      technician_uid: params.tech.uid,
      technician_name: params.tech.name.slice(0, 80),
      specialty: params.tech.specialty.slice(0, 50),
      city: params.tech.city.slice(0, 50),
      neighborhood: (params.tech.neighborhood || '').slice(0, 80),
      hourly_rate_fcfa: Math.min(5000000, Math.max(0, Number(params.tech.hourlyRateFcfa) || 0)),
      avatar_url: (params.tech.avatarUrl || '').slice(0, 1000),
      whatsapp_phone: (params.tech.whatsappPhone || '').slice(0, 30),
      created_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw new Error(formatSupabaseError(error, 'Impossible d’ajouter aux favoris.'));
  }
  emitSupabaseSync('favorites');
  return 'added';
}

export async function fetchSupabaseReviews(
  technicianId?: string,
  limitCount = 100
): Promise<ReviewItem[]> {
  let req = supabase
    .from('reviews')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (technicianId) {
    req = req.eq('technician_id', technicianId);
  }
  const { data, error } = await req;
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapReviewRow);
}

export async function createSupabaseReview(params: {
  authorUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  technicianId: string;
  rating: number;
  comment: string;
}): Promise<ReviewItem> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('reviews')
    .insert({
      author_uid: params.authorUid,
      author_name: params.authorName,
      technician_id: params.technicianId,
      rating: params.rating,
      comment: params.comment,
      created_at: nowIso,
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(formatSupabaseError(error, "Impossible d'enregistrer votre avis pour le moment."));
  }
  const created = mapReviewRow(data as Record<string, unknown>);
  if (params.technicianId && params.technicianId !== params.authorUid) {
    await insertSupabaseNotification({
      recipientUid: params.technicianId,
      senderUid: params.authorUid,
      senderName: params.authorName,
      senderAvatarUrl: params.authorAvatarUrl,
      type: 'review',
      title: `Nouvel avis (${params.rating}★) de ${params.authorName}`,
      body: params.comment,
      contextTitle: 'Avis client',
      relatedId: created.id,
      createdAt: nowIso,
    });
  }
  emitSupabaseSync('reviews');
  return created;
}

// --- Boutique (Shops, Products, Orders) ---

export async function fetchSupabaseShops(limitCount = 100): Promise<ShopStorefront[]> {
  const { data, error } = await supabase
    .from('shops')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapShopRow);
}

export async function createSupabaseShop(params: {
  ownerUid: string;
  ownerName: string;
  ownerAvatarUrl: string;
  whatsappPhone: string;
  name: string;
  city: string;
  category: string;
  description: string;
  logoUrl: string;
  accentColor: string;
}): Promise<ShopStorefront> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('shops')
    .insert({
      owner_uid: params.ownerUid,
      owner_name: params.ownerName,
      owner_avatar_url: params.ownerAvatarUrl,
      whatsapp_phone: params.whatsappPhone,
      name: params.name,
      city: params.city,
      category: params.category,
      description: params.description,
      logo_url: params.logoUrl,
      accent_color: params.accentColor,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(formatSupabaseError(error, 'Impossible de créer la boutique pour le moment.'));
  }
  emitSupabaseSync('shops');
  return mapShopRow(data as Record<string, unknown>);
}

export async function fetchSupabaseBoutiqueItems(limitCount = 100): Promise<BoutiqueProduct[]> {
  const { data, error } = await supabase
    .from('boutique_items')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapBoutiqueItemRow);
}

export async function createSupabaseBoutiqueItem(params: {
  ownerUid: string;
  ownerName: string;
  ownerAvatarUrl: string;
  whatsappPhone: string;
  shopId: string;
  shopName: string;
  shopLogoUrl: string;
  title: string;
  category: string;
  brand: string;
  priceFcfa: number;
  stockCity: string;
  description: string;
  imageUrls: string[];
  accentColor: string;
}): Promise<BoutiqueProduct> {
  const { data, error } = await supabase
    .from('boutique_items')
    .insert({
      owner_uid: params.ownerUid,
      owner_name: params.ownerName,
      owner_avatar_url: params.ownerAvatarUrl,
      whatsapp_phone: params.whatsappPhone,
      shop_id: params.shopId,
      shop_name: params.shopName,
      shop_logo_url: params.shopLogoUrl,
      title: params.title,
      category: params.category,
      brand: params.brand,
      price_fcfa: params.priceFcfa,
      stock_city: params.stockCity,
      description: params.description,
      image_urls: params.imageUrls,
      accent_color: params.accentColor,
      created_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(formatSupabaseError(error, 'Impossible de publier le produit pour le moment.'));
  }
  emitSupabaseSync('boutique_items');
  return mapBoutiqueItemRow(data as Record<string, unknown>);
}

export async function fetchMySupabaseOrders(uid: string): Promise<BoutiqueOrder[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .eq('buyer_uid', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapOrderRow);
}

export async function createSupabaseOrder(params: {
  buyerUid: string;
  buyerName: string;
  buyerPhone: string;
  buyerAvatarUrl?: string;
  city: string;
  deliveryAddress: string;
  itemTitles: string[];
  totalFcfa: number;
  sellerNotices?: Array<{ ownerUid: string; summary: string }>;
}): Promise<BoutiqueOrder> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('orders')
    .insert({
      buyer_uid: params.buyerUid,
      buyer_name: params.buyerName,
      buyer_phone: params.buyerPhone,
      city: params.city,
      delivery_address: params.deliveryAddress,
      item_titles: params.itemTitles,
      total_fcfa: params.totalFcfa,
      status: 'pending',
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, 'Impossible d’enregistrer la commande. Réessayez.')
    );
  }
  const created = mapOrderRow(data as Record<string, unknown>);
  if (Array.isArray(params.sellerNotices) && params.sellerNotices.length > 0) {
    await Promise.allSettled(
      params.sellerNotices
        .filter((notice) => notice.ownerUid && notice.ownerUid !== params.buyerUid)
        .map((notice) =>
          insertSupabaseNotification({
            recipientUid: notice.ownerUid,
            senderUid: params.buyerUid,
            senderName: params.buyerName,
            senderAvatarUrl: params.buyerAvatarUrl,
            type: 'order',
            title: `Nouvelle commande de ${params.buyerName}`,
            body: notice.summary,
            contextTitle: `${params.city} · ${params.deliveryAddress}`,
            relatedId: created.id,
            createdAt: nowIso,
          })
        )
    );
  }
  emitSupabaseSync('orders');
  return created;
}

export async function updateSupabaseOrderStatus(
  orderId: string,
  status: BoutiqueOrder['status']
): Promise<void> {
  const { error } = await supabase
    .from('orders')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Impossible de mettre à jour cette commande.'));
  }
  emitSupabaseSync('orders');
}

// --- Companies & Quotes ---

export async function fetchSupabaseCompanies(limitCount = 100): Promise<CompanyListing[]> {
  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapCompanyRow);
}

export async function createSupabaseCompany(params: {
  ownerUid: string;
  ownerName: string;
  ownerAvatarUrl: string;
  whatsappPhone: string;
  name: string;
  sector: string;
  city: string;
  neighborhood: string;
  teamSize: string;
  certifications: string;
  description: string;
  startingBudgetFcfa: number;
  mediaType: 'none' | 'photos';
  mediaUrls: string[];
}): Promise<CompanyListing> {
  const { data, error } = await supabase
    .from('companies')
    .insert({
      owner_uid: params.ownerUid,
      owner_name: params.ownerName,
      owner_avatar_url: params.ownerAvatarUrl,
      whatsapp_phone: params.whatsappPhone,
      name: params.name,
      sector: params.sector,
      city: params.city,
      neighborhood: params.neighborhood,
      team_size: params.teamSize,
      certifications: params.certifications,
      description: params.description,
      starting_budget_fcfa: params.startingBudgetFcfa,
      media_type: params.mediaType,
      media_urls: params.mediaUrls,
      thumbnail_url: '',
      created_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, "Impossible d'inscrire l'entreprise pour le moment.")
    );
  }
  emitSupabaseSync('companies');
  return mapCompanyRow(data as Record<string, unknown>);
}

export async function fetchMySupabaseQuotes(uid: string): Promise<CompanyQuote[]> {
  const { data, error } = await supabase
    .from('quotes')
    .select('*')
    .eq('client_uid', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapQuoteRow);
}

export async function createSupabaseQuote(params: {
  clientUid: string;
  clientName: string;
  clientPhone: string;
  clientAvatarUrl?: string;
  companyId: string;
  companyOwnerUid?: string;
  companyName: string;
  city: string;
  projectType: string;
  details: string;
}): Promise<CompanyQuote> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('quotes')
    .insert({
      client_uid: params.clientUid,
      client_name: params.clientName,
      client_phone: params.clientPhone,
      company_id: params.companyId,
      company_name: params.companyName,
      city: params.city,
      project_type: params.projectType,
      details: params.details,
      status: 'pending',
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, "Impossible d'envoyer la demande de devis pour le moment.")
    );
  }
  const created = mapQuoteRow(data as Record<string, unknown>);
  if (params.companyOwnerUid && params.companyOwnerUid !== params.clientUid) {
    await insertSupabaseNotification({
      recipientUid: params.companyOwnerUid,
      senderUid: params.clientUid,
      senderName: params.clientName,
      senderAvatarUrl: params.clientAvatarUrl,
      type: 'quote',
      title: `Demande de devis de ${params.clientName}`,
      body: `${params.projectType} · ${params.details}`,
      contextTitle: `${params.companyName} · ${params.city}`,
      relatedId: created.id,
      createdAt: nowIso,
    });
  }
  emitSupabaseSync('quotes');
  return created;
}

export async function updateSupabaseQuoteStatus(
  quoteId: string,
  status: CompanyQuote['status']
): Promise<void> {
  const { error } = await supabase
    .from('quotes')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', quoteId);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Impossible de mettre à jour ce devis.'));
  }
  emitSupabaseSync('quotes');
}

// --- Video Likes & Comments ---

export async function fetchSupabaseVideoLikes(limitCount = 400): Promise<VideoLike[]> {
  const { data, error } = await supabase.from('video_likes').select('*').limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapVideoLikeRow);
}

export async function fetchMySupabaseVideoLikes(uid: string): Promise<VideoLike[]> {
  const { data, error } = await supabase
    .from('video_likes')
    .select('*')
    .eq('user_uid', uid)
    .limit(300);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapVideoLikeRow);
}

export async function toggleSupabaseVideoLike(params: {
  videoId: string;
  userUid: string;
  existingId?: string;
  videoAuthorUid?: string;
  likerName?: string;
  likerAvatarUrl?: string;
  videoTitle?: string;
}): Promise<'added' | 'removed'> {
  const likeId = params.existingId || `${params.videoId}_${params.userUid}`;
  if (params.existingId) {
    const { error } = await supabase.from('video_likes').delete().eq('id', likeId);
    if (error) {
      throw new Error(formatSupabaseError(error, "Impossible d'enregistrer votre J'aime."));
    }
    emitSupabaseSync('video_likes');
    return 'removed';
  }

  const { error } = await supabase.from('video_likes').upsert(
    {
      id: likeId,
      video_id: params.videoId,
      user_uid: params.userUid,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw new Error(formatSupabaseError(error, "Impossible d'enregistrer votre J'aime."));
  }
  if (params.videoAuthorUid && params.videoAuthorUid !== params.userUid) {
    const cleanLiker = (params.likerName || 'Un membre FJ').trim();
    await insertSupabaseNotification({
      recipientUid: params.videoAuthorUid,
      senderUid: params.userUid,
      senderName: cleanLiker,
      senderAvatarUrl: params.likerAvatarUrl,
      type: 'like',
      title: `${cleanLiker} aime votre publication`,
      body: params.videoTitle || 'Votre publication a reçu une nouvelle mention J’aime.',
      contextTitle: 'Publication',
      relatedId: params.videoId,
    });
  }
  emitSupabaseSync('video_likes');
  return 'added';
}

export async function fetchSupabaseVideoComments(
  videoId?: string,
  limitCount = 150
): Promise<VideoComment[]> {
  let req = supabase
    .from('video_comments')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (videoId) {
    req = req.eq('video_id', videoId);
  }
  const { data, error } = await req;
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map(mapVideoCommentRow);
}

export async function createSupabaseVideoComment(params: {
  videoId: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  text: string;
  videoAuthorUid?: string;
  videoTitle?: string;
}): Promise<VideoComment> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('video_comments')
    .insert({
      video_id: params.videoId,
      author_uid: params.authorUid,
      author_name: params.authorName,
      author_avatar_url: params.authorAvatarUrl,
      text: params.text,
      created_at: nowIso,
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, 'Impossible de publier le commentaire pour le moment.')
    );
  }
  if (params.videoAuthorUid && params.videoAuthorUid !== params.authorUid) {
    await insertSupabaseNotification({
      recipientUid: params.videoAuthorUid,
      senderUid: params.authorUid,
      senderName: params.authorName,
      senderAvatarUrl: params.authorAvatarUrl,
      type: 'comment',
      title: `${params.authorName} a commenté votre publication`,
      body: params.text,
      contextTitle: params.videoTitle || 'Publication',
      relatedId: params.videoId,
      createdAt: nowIso,
    });
  }
  emitSupabaseSync('video_comments');
  return mapVideoCommentRow(data as Record<string, unknown>);
}

export async function deleteSupabaseTableRow(
  table: 'technicians' | 'shops' | 'boutique_items' | 'companies' | 'video_comments',
  id: string
): Promise<void> {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Suppression refusée ou impossible.'));
  }
  emitSupabaseSync(table);
}

// --- Admin Bulk Fetch ---

export async function fetchAdminSupabaseSnapshot(): Promise<{
  users: UserAccount[];
  serviceRequests: ServiceRequest[];
  orders: BoutiqueOrder[];
  quotes: CompanyQuote[];
  messages: FjMessage[];
  follows: FollowItem[];
}> {
  const [profRes, reqRes, ordRes, quoRes, msgRes, folRes] = await Promise.all([
    supabase.from('profiles').select('*').limit(300),
    supabase.from('service_requests').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.from('quotes').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.from('fj_messages').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.from('follows').select('*').limit(300),
  ]);

  return {
    users: Array.isArray(profRes.data)
      ? (profRes.data as Record<string, unknown>[]).map(mapProfileRowToUserAccount)
      : [],
    serviceRequests: Array.isArray(reqRes.data)
      ? (reqRes.data as Record<string, unknown>[]).map(mapServiceRequestRow)
      : [],
    orders: Array.isArray(ordRes.data)
      ? (ordRes.data as Record<string, unknown>[]).map(mapOrderRow)
      : [],
    quotes: Array.isArray(quoRes.data)
      ? (quoRes.data as Record<string, unknown>[]).map(mapQuoteRow)
      : [],
    messages: Array.isArray(msgRes.data)
      ? (msgRes.data as Record<string, unknown>[]).map(mapFjMessageRow)
      : [],
    follows: Array.isArray(folRes.data)
      ? (folRes.data as Record<string, unknown>[]).map(mapFollowRow)
      : [],
  };
}
