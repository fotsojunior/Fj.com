export type TabId = 'accueil' | 'boutique' | 'videos' | 'entreprises' | 'compte' | 'admin';
export type AccountSubTab = 'requests' | 'favorites' | 'profile' | 'orders' | 'community';

export interface UserAccount {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  city: string;
  accountType: 'client' | 'technician';
  avatarUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserUsageRecord {
  uid: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  city: string;
  totalSeconds: number;
  todaySeconds: number;
  todayDateKey: string;
  sessionCount: number;
  currentTab: string;
  deviceType: 'mobile' | 'desktop';
  lastActiveAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TechnicianProfile {
  id: string;
  uid: string;
  name: string;
  avatarUrl?: string;
  whatsappPhone?: string;
  specialty: string;
  city: string;
  neighborhood: string;
  bio: string;
  hourlyRateFcfa: number;
  experienceYears: number;
  rating: number;
  reviewCount: number;
  available: boolean;
  verified: boolean;
  mediaType?: 'none' | 'photos';
  mediaUrls?: string[];
  avatarVariant?: 'fotso' | 'dibril' | 'electric' | 'plomb' | 'clim' | 'solar' | 'masonry' | 'wood';
}

export interface StoryItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  whatsappPhone?: string;
  city: string;
  category: string;
  title: string;
  caption: string;
  accentColor: string;
  mediaType?: 'text' | 'image' | 'video';
  mediaUrl?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  variant?: 'fotso' | 'dibril' | 'solar' | 'clim' | 'plomb' | 'default';
  createdAt?: unknown;
}

export interface StoryInteraction {
  id: string;
  statutId: string;
  viewerUid: string;
  viewerName: string;
  viewerAvatarUrl?: string;
  reaction?: string;
  viewedAt?: unknown;
  reactedAt?: unknown;
}

export type ServiceRequestStatus = 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';

export interface ServiceRequest {
  id: string;
  clientUid: string;
  clientName: string;
  clientPhone: string;
  technicianUid: string;
  technicianName: string;
  category: string;
  city: string;
  neighborhood: string;
  description: string;
  preferredDate: string;
  estimatedBudgetFcfa: number;
  status: ServiceRequestStatus;
  responseNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReviewItem {
  id: string;
  authorUid: string;
  authorName: string;
  technicianId: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
}

export interface FollowItem {
  id: string;
  followerUid: string;
  targetTechId: string;
  targetName: string;
  followerName?: string;
  followerAvatarUrl?: string;
  targetAvatarUrl?: string;
  createdAt?: unknown;
}

export interface FavoriteItem {
  id: string;
  userUid: string;
  technicianId: string;
  technicianUid: string;
  technicianName: string;
  specialty: string;
  city: string;
  neighborhood: string;
  hourlyRateFcfa: number;
  avatarUrl?: string;
  whatsappPhone?: string;
  createdAt?: unknown;
}

export interface ShopStorefront {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerAvatarUrl?: string;
  whatsappPhone?: string;
  name: string;
  city: string;
  category: string;
  description: string;
  logoUrl?: string;
  accentColor: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BoutiqueProduct {
  id: string;
  ownerUid?: string;
  ownerName?: string;
  ownerAvatarUrl?: string;
  whatsappPhone?: string;
  shopId?: string;
  shopName?: string;
  shopLogoUrl?: string;
  title: string;
  category: string;
  brand: string;
  priceFcfa: number;
  stockCity: string;
  description: string;
  imageUrls?: string[];
  specs: string[];
  accentColor: string;
}

export interface CartItem {
  product: BoutiqueProduct;
  quantity: number;
}

export interface BoutiqueOrder {
  id: string;
  buyerUid: string;
  buyerName: string;
  buyerPhone: string;
  city: string;
  deliveryAddress: string;
  itemTitles: string[];
  totalFcfa: number;
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoPost {
  id: string;
  authorUid?: string;
  authorAvatarUrl?: string;
  whatsappPhone?: string;
  title: string;
  authorName: string;
  technicianId: string;
  city: string;
  category: string;
  duration: string;
  durationSeconds?: number;
  viewsLabel: string;
  viewsCount?: number;
  sharesCount?: number;
  summary: string;
  steps: string[];
  mediaType?: 'video' | 'photos' | 'text';
  postKind?: 'video' | 'chantier' | 'materiel' | 'text';
  photoUrls?: string[];
  videoUrl?: string;
  thumbnailUrl?: string;
  accentColor: string;
  createdAt?: unknown;
}

export interface VideoLike {
  id: string;
  videoId: string;
  userUid: string;
  createdAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  createdAt?: unknown;
}

export interface CompanyListing {
  id: string;
  ownerUid?: string;
  ownerName?: string;
  ownerAvatarUrl?: string;
  whatsappPhone?: string;
  name: string;
  sector: string;
  city: string;
  neighborhood: string;
  teamSize: string;
  certifications: string;
  description: string;
  startingBudgetFcfa: number;
  mediaType?: 'none' | 'photos';
  mediaUrls?: string[];
}

export interface CompanyQuote {
  id: string;
  clientUid: string;
  clientName: string;
  clientPhone: string;
  companyId: string;
  companyName: string;
  city: string;
  projectType: string;
  details: string;
  status: 'pending' | 'reviewed' | 'closed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FjMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  recipientUid: string;
  recipientName: string;
  contextTitle?: string;
  text: string;
  createdAt?: unknown;
}

export interface ChatTarget {
  recipientUid: string;
  recipientName: string;
  recipientAvatarUrl?: string;
  whatsappPhone?: string;
  contextTitle?: string;
}

export interface ProfileViewTarget {
  uid: string;
  name?: string;
  avatarUrl?: string;
  whatsappPhone?: string;
  city?: string;
  specialty?: string;
  technician?: TechnicianProfile;
}

export type NotificationType =
  | 'message'
  | 'service_request'
  | 'service_response'
  | 'follow'
  | 'publication'
  | 'statut'
  | 'comment'
  | 'like'
  | 'review'
  | 'order'
  | 'quote';

export interface AppNotification {
  id: string;
  recipientUid: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  type: NotificationType;
  title: string;
  body: string;
  contextTitle?: string;
  relatedId: string;
  read: boolean;
  createdAt?: unknown;
}
