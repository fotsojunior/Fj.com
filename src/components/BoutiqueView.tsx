import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ImagePlus,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Minus,
  Package,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  SERVICE_CATEGORIES,
  VALIDATION_LIMITS,
  formatFcfa,
} from '../data/cameroonData';
import { useBackHandler } from '../lib/backNavigation';
import {
  createSupabaseBoutiqueItem,
  createSupabaseOrder,
  createSupabaseShop,
} from '../lib/supabaseDb';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import {
  compressImageFile,
  fastDownloadMedia,
  formatFileSize,
  uploadCompressedMedia,
  type CompressedImageResult,
} from '../lib/mediaCompression';
import { buildProfileShareUrl } from '../lib/share';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { sanitizeMediaUrl } from '../lib/url';
import {
  HoneypotField,
  checkFormAntiSpam,
  validateCameroonPhone,
  validatePositiveFcfa,
  validateTextRange,
} from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type {
  BoutiqueProduct,
  CartItem,
  ChatTarget,
  ProfileViewTarget,
  ShopStorefront,
  UserAccount,
} from '../types';
import { AdBanner } from './AdBanner';
import type { LightboxPhoto } from './PhotoLightboxModal';
import { SocialShareBar } from './SocialShareBar';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface BoutiqueViewProps {
  remoteShops: ShopStorefront[];
  remoteProducts: BoutiqueProduct[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  hasMoreProducts?: boolean;
  loadingMoreProducts?: boolean;
  onLoadMoreProducts?: () => void;
  requestedShopId?: string | null;
  requestedProductId?: string | null;
  onClearRequestedShopId?: () => void;
  onClearRequestedProductId?: () => void;
  onRequestAuth: () => void;
  onNotify: (msg: string) => void;
  onOpenPhotos: (photos: LightboxPhoto[], initialIndex: number) => void;
  onOpenChat: (target: ChatTarget) => void;
  onOpenProfile?: (target: ProfileViewTarget) => void;
  onProductPublished?: (productTitle: string, shopName: string) => void;
}

export const BoutiqueView: React.FC<BoutiqueViewProps> = ({
  remoteShops,
  remoteProducts,
  currentUser,
  userAccount,
  hasMoreProducts = false,
  loadingMoreProducts = false,
  onLoadMoreProducts,
  requestedShopId,
  requestedProductId,
  onClearRequestedShopId,
  onClearRequestedProductId,
  onRequestAuth,
  onNotify,
  onOpenPhotos,
  onOpenChat,
  onOpenProfile,
  onProductPublished,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Toutes');
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const [detailShop, setDetailShop] = useState<ShopStorefront | null>(null);
  const [activePhotoIndexByProduct, setActivePhotoIndexByProduct] = useState<Record<string, number>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Modals
  const [createShopOpen, setCreateShopOpen] = useState(false);
  const [addProductOpen, setAddProductOpen] = useState(false);

  // Order checkout state
  const [buyerName, setBuyerName] = useState(
    userAccount?.displayName || currentUser?.displayName || ''
  );
  const [buyerPhone, setBuyerPhone] = useState(userAccount?.phone || '');
  const [city, setCity] = useState(userAccount?.city || 'Bertoua');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderErrorMsg, setOrderErrorMsg] = useState('');
  const [orderHoneypot, setOrderHoneypot] = useState('');

  // Create Shop form state
  const [shopName, setShopName] = useState('');
  const [shopWhatsappPhone, setShopWhatsappPhone] = useState(userAccount?.phone || '');
  const [shopCity, setShopCity] = useState(userAccount?.city || 'Douala');
  const [shopCategory, setShopCategory] = useState<string>('Électricité');
  const [shopDesc, setShopDesc] = useState('');
  const [shopColor, setShopColor] = useState('#2563EB');
  const [shopLogo, setShopLogo] = useState<CompressedImageResult | null>(null);
  const [shopUploadPct, setShopUploadPct] = useState<number | null>(null);
  const [creatingShop, setCreatingShop] = useState(false);
  const [shopErrorMsg, setShopErrorMsg] = useState('');
  const [shopHoneypot, setShopHoneypot] = useState('');

  // Add Product form state
  const [targetShopId, setTargetShopId] = useState('');
  const [productTitle, setProductTitle] = useState('');
  const [productCategory, setProductCategory] = useState<string>('Électricité');
  const [productBrand, setProductBrand] = useState('');
  const [productPrice, setProductPrice] = useState('15000');
  const [stockCity, setStockCity] = useState(userAccount?.city || 'Douala');
  const [productDesc, setProductDesc] = useState('');
  const [productPhotos, setProductPhotos] = useState<CompressedImageResult[]>([]);
  const [productUploadPct, setProductUploadPct] = useState<number | null>(null);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [productErrorMsg, setProductErrorMsg] = useState('');
  const [productHoneypot, setProductHoneypot] = useState('');

  const shopLogoRef = useRef<CompressedImageResult | null>(null);
  const productPhotosRef = useRef<CompressedImageResult[]>([]);
  const storefrontTopRef = useRef<HTMLDivElement | null>(null);
  const productCardRefs = useRef<Record<string, HTMLElement | null>>({});
  shopLogoRef.current = shopLogo;
  productPhotosRef.current = productPhotos;

  useEffect(() => {
    return () => {
      if (shopLogoRef.current) URL.revokeObjectURL(shopLogoRef.current.previewUrl);
      for (const photo of productPhotosRef.current) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    };
  }, []);

  useBackHandler(Boolean(activeShopId), () => setActiveShopId(null));
  useBackHandler(detailShop !== null, () => setDetailShop(null));
  useBackHandler(createShopOpen, () => setCreateShopOpen(false));
  useBackHandler(addProductOpen, () => setAddProductOpen(false));
  useBackHandler(cartOpen, () => setCartOpen(false));

  useEffect(() => {
    if (!cartOpen && !addProductOpen && !createShopOpen && !detailShop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (cartOpen) setCartOpen(false);
      else if (addProductOpen) setAddProductOpen(false);
      else if (createShopOpen) setCreateShopOpen(false);
      else if (detailShop) setDetailShop(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cartOpen, addProductOpen, createShopOpen, detailShop]);

  React.useEffect(() => {
    if (userAccount) {
      setBuyerName((prev) => prev || userAccount.displayName);
      setBuyerPhone((prev) => prev || userAccount.phone);
      setShopWhatsappPhone((prev) => prev || userAccount.phone);
      setCity((prev) => prev || userAccount.city);
      setShopCity((prev) => prev || userAccount.city);
      setStockCity((prev) => prev || userAccount.city);
    } else if (currentUser?.displayName) {
      setBuyerName((prev) => prev || currentUser.displayName || '');
    }
  }, [userAccount, currentUser]);

  const enterShopStorefront = (shopId?: string, ownerUid?: string, productId?: string) => {
    const targetShop =
      (shopId ? remoteShops.find((s) => s.id === shopId) : undefined) ||
      (ownerUid ? remoteShops.find((s) => s.ownerUid === ownerUid) : undefined);

    if (!targetShop) return;
    setActiveShopId(targetShop.id);
    setSelectedCategory('Toutes');
    setSearch('');
    setHighlightedProductId(productId || null);

    window.setTimeout(() => {
      if (productId && productCardRefs.current[productId]) {
        productCardRefs.current[productId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      } else {
        storefrontTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  React.useEffect(() => {
    if (!requestedShopId || remoteShops.length === 0) return;
    const found = remoteShops.find((s) => s.id === requestedShopId);
    if (found) {
      setActiveShopId(found.id);
      setSelectedCategory('Toutes');
      setSearch('');
      setHighlightedProductId(requestedProductId || null);
      onClearRequestedShopId?.();
      onClearRequestedProductId?.();

      if (requestedProductId) {
        window.setTimeout(() => {
          productCardRefs.current[requestedProductId]?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 120);
      }
    }
  }, [
    requestedShopId,
    requestedProductId,
    remoteShops,
    onClearRequestedShopId,
    onClearRequestedProductId,
  ]);

  const myShops = useMemo(() => {
    if (!currentUser) return [];
    return remoteShops.filter((s) => s.ownerUid === currentUser.uid);
  }, [remoteShops, currentUser]);

  React.useEffect(() => {
    if (myShops.length > 0 && !myShops.some((s) => s.id === targetShopId)) {
      setTargetShopId(myShops[0].id);
    }
  }, [myShops, targetShopId]);

  const allProducts = useMemo(() => remoteProducts, [remoteProducts]);

  const activeShop = useMemo(
    () => remoteShops.find((s) => s.id === activeShopId) || null,
    [remoteShops, activeShopId]
  );

  const productCountByShop = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of allProducts) {
      if (p.shopId) {
        counts[p.shopId] = (counts[p.shopId] || 0) + 1;
      }
    }
    return counts;
  }, [allProducts]);

  const categories = useMemo(() => {
    const source = activeShopId
      ? allProducts.filter((p) => p.shopId === activeShopId)
      : allProducts;
    return ['Toutes', ...Array.from(new Set(source.map((p) => p.category)))];
  }, [allProducts, activeShopId]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allProducts.filter((p) => {
      const shopMatch = !activeShopId || p.shopId === activeShopId;
      const catMatch = selectedCategory === 'Toutes' || p.category === selectedCategory;
      const queryMatch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        (p.shopName || '').toLowerCase().includes(q) ||
        (p.ownerName || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return shopMatch && catMatch && queryMatch;
    });
  }, [allProducts, activeShopId, search, selectedCategory]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce((sum, item) => sum + item.product.priceFcfa * item.quantity, 0);

  const addToCart = (product: BoutiqueProduct) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, quantity: Math.min(i.quantity + 1, 10) } : i
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    onNotify(`${product.title} ajouté au panier.`);
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: Math.min(10, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleShopLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setShopErrorMsg('');
    try {
      const compressed = await compressImageFile(file, { maxDimension: 400, quality: 0.82 });
      if (shopLogo) URL.revokeObjectURL(shopLogo.previewUrl);
      setShopLogo(compressed);
    } catch (err) {
      setShopErrorMsg(err instanceof Error ? err.message : 'Erreur lors du traitement du logo.');
    }
    e.target.value = '';
  };

  const handleProductPhotosSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setProductErrorMsg('');

    const remainingSlots = Math.max(0, 4 - productPhotos.length);
    if (remainingSlots === 0) {
      setProductErrorMsg('Maximum 4 photos par produit.');
      e.target.value = '';
      return;
    }

    try {
      const nextPhotos: CompressedImageResult[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        const compressed = await compressImageFile(file, { maxDimension: 1080, quality: 0.78 });
        nextPhotos.push(compressed);
      }
      setProductPhotos((prev) => [...prev, ...nextPhotos]);
    } catch (err) {
      setProductErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de la compression des photos.'
      );
    }
    e.target.value = '';
  };

  const removeProductPhoto = (index: number) => {
    setProductPhotos((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const spamErr = checkFormAntiSpam('create-shop', shopHoneypot, 6000);
    if (spamErr) {
      setShopErrorMsg(spamErr);
      return;
    }

    const cleanName = shopName.trim();
    const cleanPhone = (shopWhatsappPhone || userAccount?.phone || '').trim();
    const cleanDesc = shopDesc.trim();
    const ownerName = (userAccount?.displayName || currentUser.displayName || 'Marchand FJ')
      .trim()
      .slice(0, 80);
    const ownerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    const nameErr = validateTextRange(cleanName, 'Le nom de votre boutique', 2, 80);
    if (nameErr) {
      setShopErrorMsg(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(cleanPhone, true);
    if (phoneErr) {
      setShopErrorMsg(phoneErr);
      return;
    }
    const descErr = validateTextRange(cleanDesc, 'La présentation de la boutique', 8, 400);
    if (descErr) {
      setShopErrorMsg(descErr);
      return;
    }

    setCreatingShop(true);
    setShopErrorMsg('');
    setShopUploadPct(shopLogo ? 0 : null);
    try {
      let logoUrl = '';
      if (shopLogo) {
        logoUrl = await uploadCompressedMedia(
          shopLogo.blob,
          shopLogo.mimeType,
          setShopUploadPct
        );
      }

      const createdShop = await createSupabaseShop({
        ownerUid: currentUser.uid,
        ownerName,
        ownerAvatarUrl,
        whatsappPhone: cleanPhone.slice(0, 30),
        name: cleanName.slice(0, 80),
        city: shopCity.slice(0, 50),
        category: shopCategory.slice(0, 50),
        description: cleanDesc.slice(0, 400),
        logoUrl: logoUrl.slice(0, 1000),
        accentColor: shopColor,
      });

      trackAnalyticsEvent('profile_publish', { kind: 'shop', city: shopCity });
      if (shopLogo) URL.revokeObjectURL(shopLogo.previewUrl);
      setShopLogo(null);
      setShopName('');
      setShopDesc('');
      setShopUploadPct(null);
      setCreateShopOpen(false);
      setTargetShopId(createdShop.id);
      setActiveShopId(createdShop.id);
      setAddProductOpen(true);
      onNotify(`Boutique « ${cleanName} » créée ! Ajoutez maintenant vos produits.`);
    } catch (error) {
      setShopErrorMsg(
        error instanceof Error ? error.message : 'Impossible de créer la boutique pour le moment.'
      );
    } finally {
      setCreatingShop(false);
      setShopUploadPct(null);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const chosenShop = myShops.find((s) => s.id === targetShopId) || myShops[0];
    if (!chosenShop) {
      setProductErrorMsg('Créez d’abord votre boutique pour y ajouter des produits.');
      return;
    }

    const spamErr = checkFormAntiSpam('add-product', productHoneypot, 4000);
    if (spamErr) {
      setProductErrorMsg(spamErr);
      return;
    }

    const cleanTitle = productTitle.trim();
    const cleanBrand = productBrand.trim();
    const cleanDesc = productDesc.trim();
    const cleanCity = stockCity.trim();
    const priceNum = Math.min(100000000, Math.max(0, Number(productPrice) || 0));
    const ownerName = (userAccount?.displayName || currentUser.displayName || 'Marchand FJ')
      .trim()
      .slice(0, 80);
    const ownerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    const titleErr = validateTextRange(cleanTitle, 'Le nom du produit', 2, 100);
    if (titleErr) {
      setProductErrorMsg(titleErr);
      return;
    }
    const brandErr = validateTextRange(cleanBrand, 'La marque ou le modèle', 2, 60);
    if (brandErr) {
      setProductErrorMsg(brandErr);
      return;
    }
    const priceErr = validatePositiveFcfa(productPrice, 'Le prix du produit', 100, 100000000);
    if (priceErr) {
      setProductErrorMsg(priceErr);
      return;
    }
    const descErr = validateTextRange(cleanDesc, 'La description du produit', 8, 400);
    if (descErr) {
      setProductErrorMsg(descErr);
      return;
    }

    setCreatingProduct(true);
    setProductErrorMsg('');
    setProductUploadPct(productPhotos.length > 0 ? 0 : null);
    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < productPhotos.length; i += 1) {
        const photo = productPhotos[i];
        const url = await uploadCompressedMedia(photo.blob, photo.mimeType, (pct) => {
          const overall = Math.round(((i + pct / 100) / productPhotos.length) * 100);
          setProductUploadPct(overall);
        });
        uploadedUrls.push(url);
      }

      await createSupabaseBoutiqueItem({
        ownerUid: currentUser.uid,
        ownerName,
        ownerAvatarUrl,
        whatsappPhone: (chosenShop.whatsappPhone || shopWhatsappPhone || userAccount?.phone || '')
          .trim()
          .slice(0, 30),
        shopId: chosenShop.id,
        shopName: chosenShop.name.slice(0, 80),
        shopLogoUrl: (chosenShop.logoUrl || '').slice(0, 1000),
        title: cleanTitle.slice(0, 100),
        category: productCategory.slice(0, 50),
        brand: cleanBrand.slice(0, 60),
        priceFcfa: priceNum,
        stockCity: cleanCity.slice(0, 60),
        description: cleanDesc.slice(0, 400),
        imageUrls: uploadedUrls,
        accentColor: chosenShop.accentColor || '#2563EB',
      });

      trackAnalyticsEvent('profile_publish', { kind: 'product', city: cleanCity });
      for (const p of productPhotos) {
        URL.revokeObjectURL(p.previewUrl);
      }
      setProductPhotos([]);
      setProductTitle('');
      setProductBrand('');
      setProductDesc('');
      setAddProductOpen(false);
      onNotify(`Produit ajouté à « ${chosenShop.name} » !`);
      onProductPublished?.(cleanTitle, chosenShop.name);
    } catch (error) {
      setProductErrorMsg(
        error instanceof Error ? error.message : 'Impossible de publier le produit pour le moment.'
      );
    } finally {
      setCreatingProduct(false);
      setProductUploadPct(null);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    if (cart.length === 0) return;

    const spamErr = checkFormAntiSpam('place-order', orderHoneypot, 5000);
    if (spamErr) {
      setOrderErrorMsg(spamErr);
      return;
    }

    const cleanName = buyerName.trim();
    const cleanPhone = buyerPhone.trim();
    const cleanAddress = deliveryAddress.trim();

    const nameErr = validateTextRange(
      cleanName,
      'Votre nom complet',
      VALIDATION_LIMITS.NAME_MIN,
      VALIDATION_LIMITS.NAME_MAX
    );
    if (nameErr) {
      setOrderErrorMsg(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(cleanPhone, true);
    if (phoneErr) {
      setOrderErrorMsg(phoneErr);
      return;
    }
    const addrErr = validateTextRange(
      cleanAddress,
      'Le quartier ou point de livraison',
      VALIDATION_LIMITS.ADDRESS_MIN,
      VALIDATION_LIMITS.ADDRESS_MAX
    );
    if (addrErr) {
      setOrderErrorMsg(addrErr);
      return;
    }

    const itemTitles = cart
      .slice(0, 20)
      .map((c) => `${c.quantity}x ${c.product.title}`.slice(0, 100));

    const sellerGroups = new Map<string, string[]>();
    for (const c of cart.slice(0, 20)) {
      const ownerUid = (c.product.ownerUid || '').trim();
      if (ownerUid && ownerUid !== currentUser.uid) {
        const prevList = sellerGroups.get(ownerUid) || [];
        prevList.push(`${c.quantity}x ${c.product.title}`);
        sellerGroups.set(ownerUid, prevList);
      }
    }
    const sellerNotices = Array.from(sellerGroups.entries()).map(([ownerUid, titles]) => ({
      ownerUid,
      summary: titles.join(', ').slice(0, 220),
    }));

    setSubmittingOrder(true);
    setOrderErrorMsg('');
    try {
      const safeBuyerName = cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX);
      const createdOrder = await createSupabaseOrder({
        buyerUid: currentUser.uid,
        buyerName: safeBuyerName,
        buyerPhone: cleanPhone.slice(0, VALIDATION_LIMITS.PHONE_MAX),
        buyerAvatarUrl: (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000),
        city,
        deliveryAddress: cleanAddress.slice(0, VALIDATION_LIMITS.ADDRESS_MAX),
        itemTitles,
        totalFcfa: Math.min(100000000, Math.max(0, cartTotal)),
        sellerNotices,
      });
      for (const notice of sellerNotices) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: notice.ownerUid,
          type: 'order',
          title: `Nouvelle commande de ${safeBuyerName}`,
          body: notice.summary,
          relatedId: createdOrder.id,
          senderName: safeBuyerName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      trackAnalyticsEvent('shop_order_submit', {
        city,
        itemsCount: cartCount,
        totalFcfa: cartTotal,
      });
      setCart([]);
      setDeliveryAddress('');
      setCartOpen(false);
      onNotify('Commande enregistrée ! Retrouvez-la dans votre espace Compte.');
    } catch (error) {
      setOrderErrorMsg(
        error instanceof Error
          ? error.message
          : 'Impossible d’enregistrer la commande. Vérifiez votre connexion et réessayez.'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Boutiques & Marketplace Pro</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Créez votre boutique en ligne, publiez vos produits avec photos et vendez partout au Cameroun.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            data-tour="publish-shop"
            onClick={() => setCreateShopOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/40 dark:text-blue-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-sm dark:shadow-none"
          >
            <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Créer une boutique
          </button>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequestAuth();
                return;
              }
              if (myShops.length === 0) {
                setCreateShopOpen(true);
                onNotify('Commencez par créer le nom et le logo de votre boutique.');
                return;
              }
              setAddProductOpen(true);
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Ajouter un produit
          </button>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-4 h-4" />
            Panier ({cartCount}) · {formatFcfa(cartTotal)}
          </button>
        </div>
      </div>

      {/* Storefronts Strip (when viewing the global multi-shop marketplace) */}
      {!activeShop && remoteShops.length > 0 && (
        <section aria-label="Boutiques partenaires" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-blue-700 dark:text-blue-200 flex items-center gap-2">
              <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Boutiques officielles ({remoteShops.length})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
              Touchez une boutique ou un produit pour entrer dans sa vitrine
            </span>
          </div>

          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
            {remoteShops.map((shop) => {
              const count = productCountByShop[shop.id] || 0;
              return (
                <div
                  key={shop.id}
                  onClick={() => enterShopStorefront(shop.id, shop.ownerUid)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      enterShopStorefront(shop.id, shop.ownerUid);
                    }
                  }}
                  className="min-w-[235px] max-w-[265px] rounded-2xl p-3.5 text-left border transition-colors shrink-0 flex flex-col justify-between gap-2.5 bg-white border-slate-200 hover:border-blue-500 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 dark:hover:border-blue-400/60 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 text-left">
                    {sanitizeMediaUrl(shop.logoUrl) ? (
                      <img
                        src={sanitizeMediaUrl(shop.logoUrl)}
                        alt={shop.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-white/15 shrink-0 bg-slate-100 dark:bg-[#0B1A36]"
                      />
                    ) : (
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white font-bold"
                        style={{ backgroundColor: shop.accentColor || '#2563EB' }}
                      >
                        <Store className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{shop.name}</p>
                      <p className="text-[11px] text-blue-700 dark:text-blue-300 truncate">
                        {shop.city} · {count} article{count > 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
                    <div className="flex items-center gap-2 min-w-0">
                      <StoryAvatarVisual
                        name={shop.ownerName}
                        avatarUrl={shop.ownerAvatarUrl}
                        size="xs"
                      />
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">{shop.ownerName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailShop(shop);
                      }}
                      className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 dark:bg-white/10 dark:hover:bg-white/15 dark:text-blue-200 dark:hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                      aria-label={`Partager ${shop.name}`}
                    >
                      <Share2 className="w-3 h-3" />
                      Partager
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Selected Seller Storefront View ("Vitrine de la boutique") */}
      {activeShop && (
        <div ref={storefrontTopRef} className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveShopId(null);
                setHighlightedProductId(null);
                setSelectedCategory('Toutes');
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-white/15 dark:text-blue-200 dark:hover:text-white inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm dark:shadow-none"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour à tous les produits &amp; boutiques
            </button>
            <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
              Vitrine officielle · {productCountByShop[activeShop.id] || 0} produit
              {(productCountByShop[activeShop.id] || 0) > 1 ? 's' : ''}
            </span>
          </div>

          <div
            className="rounded-2xl border border-blue-400/40 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            style={{
              background: `linear-gradient(135deg, ${activeShop.accentColor || '#2563EB'}33 0%, #122449 90%)`,
            }}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              {sanitizeMediaUrl(activeShop.logoUrl) ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenPhotos([{ url: sanitizeMediaUrl(activeShop.logoUrl), caption: activeShop.name }], 0)
                  }
                  className="shrink-0 cursor-pointer group relative rounded-2xl overflow-hidden"
                  aria-label={`Voir le logo de ${activeShop.name} en plein écran`}
                >
                  <img
                    src={sanitizeMediaUrl(activeShop.logoUrl)}
                    alt={activeShop.name}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-2xl object-cover border border-white/20 bg-[#0B1A36] group-hover:scale-105 transition-transform"
                  />
                </button>
              ) : (
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 text-white"
                  style={{ backgroundColor: activeShop.accentColor || '#2563EB' }}
                >
                  <Store className="w-7 h-7" />
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-extrabold text-white">{activeShop.name}</h3>
                  <span className="text-xs text-blue-200">
                    {activeShop.city} · {activeShop.category}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                  {activeShop.description}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onOpenProfile?.({
                      uid: activeShop.ownerUid,
                      name: activeShop.ownerName,
                      avatarUrl: activeShop.ownerAvatarUrl,
                      whatsappPhone: activeShop.whatsappPhone,
                      city: activeShop.city,
                      specialty: activeShop.name,
                    })
                  }
                  className="flex items-center gap-2 pt-0.5 text-left cursor-pointer hover:underline"
                >
                  <StoryAvatarVisual
                    name={activeShop.ownerName}
                    avatarUrl={activeShop.ownerAvatarUrl}
                    size="xs"
                  />
                  <span className="text-xs text-slate-300">Boutique gérée par {activeShop.ownerName}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={buildWhatsAppUrl(
                  activeShop.whatsappPhone,
                  `Bonjour ${activeShop.ownerName}, je vous contacte depuis votre boutique « ${activeShop.name} » sur FJ Cameroun.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackAnalyticsEvent('whatsapp_click', {
                    context: 'boutique_storefront',
                    city: activeShop.city,
                  })
                }
                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp vendeur
              </a>
              {(!currentUser || currentUser.uid !== activeShop.ownerUid) && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenChat({
                      recipientUid: activeShop.ownerUid,
                      recipientName: activeShop.name,
                      recipientAvatarUrl: activeShop.ownerAvatarUrl || activeShop.logoUrl,
                      whatsappPhone: activeShop.whatsappPhone,
                      contextTitle: `Boutique : ${activeShop.name}`,
                    })
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#1D3B72] hover:bg-[#254A8D] border border-blue-400/30 text-blue-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-4 h-4" />
                  Discuter sur FJ
                </button>
              )}
              {currentUser && currentUser.uid === activeShop.ownerUid && (
                <button
                  type="button"
                  onClick={() => {
                    setTargetShopId(activeShop.id);
                    setAddProductOpen(true);
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Ajouter un produit
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailShop(activeShop)}
                className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4 text-blue-300" />
                Partager
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            {activeShop
              ? `Tous les produits en vitrine de ${activeShop.name} (${filteredProducts.length})`
              : `Tous les produits des boutiques (${filteredProducts.length})`}
          </h3>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeShop
                  ? `Rechercher dans ${activeShop.name}...`
                  : 'Rechercher un produit, marque, boutique, vendeur...'
              }
              className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 hover:text-slate-900 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:hover:text-white dark:border-white/10'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Products Grid */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-2xl p-8 text-center space-y-4">
          <Package className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {activeShop
              ? `Aucun produit publié dans « ${activeShop.name} » pour le moment.`
              : allProducts.length === 0
                ? 'Aucun produit en boutique pour le moment. Créez votre boutique pour vendre vos articles.'
                : 'Aucun produit trouvé dans cette sélection pour le moment.'}
          </p>
          {activeShop && currentUser?.uid === activeShop.ownerUid ? (
            <button
              type="button"
              onClick={() => {
                setTargetShopId(activeShop.id);
                setAddProductOpen(true);
              }}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
            >
              Ajouter mon premier produit
            </button>
          ) : (
            allProducts.length === 0 && (
              <button
                type="button"
                onClick={() => setCreateShopOpen(true)}
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
              >
                Créer ma boutique
              </button>
            )
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product, prodIdx) => {
            const photos = (product.imageUrls || []).map(sanitizeMediaUrl).filter(Boolean);
            const activePhotoIdx = Math.min(
              activePhotoIndexByProduct[product.id] || 0,
              Math.max(0, photos.length - 1)
            );
            const activePhotoUrl = photos[activePhotoIdx];
            const canEnterSellerShop =
              !activeShop && Boolean(product.shopId || product.ownerUid);
            const isHighlighted = activeShop && highlightedProductId === product.id;

            const handleCardClick = () => {
              if (!activeShop && (product.shopId || product.ownerUid)) {
                enterShopStorefront(product.shopId, product.ownerUid, product.id);
              }
            };

            return (
              <React.Fragment key={product.id}>
              <article
                ref={(el) => {
                  productCardRefs.current[product.id] = el;
                }}
                onClick={canEnterSellerShop ? handleCardClick : undefined}
                className={`bg-white shadow-sm dark:shadow-none dark:bg-[#122449] border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-colors ${
                  isHighlighted
                    ? 'border-blue-500 ring-2 ring-blue-500/40 shadow-lg shadow-blue-500/20 dark:border-blue-400 dark:ring-blue-400/60'
                    : 'border-slate-200 hover:border-blue-400 dark:border-white/10 dark:hover:border-blue-400/50'
                } ${canEnterSellerShop ? 'cursor-pointer' : ''}`}
              >
                <div className="space-y-3">
                  {/* Product Visual / Photo Gallery */}
                  {activePhotoUrl ? (
                    <div className="relative h-52 rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0B1A36] group">
                      <button
                        type="button"
                        onClick={(e) => {
                          if (!activeShop && (product.shopId || product.ownerUid)) {
                            e.stopPropagation();
                            enterShopStorefront(product.shopId, product.ownerUid, product.id);
                            return;
                          }
                          onOpenPhotos(
                            photos.map((url, idx) => ({
                              url,
                              caption: `${product.title} (${idx + 1}/${photos.length}) · ${formatFcfa(product.priceFcfa)}`,
                            })),
                            activePhotoIdx
                          );
                        }}
                        className="w-full h-full block cursor-pointer"
                        aria-label={
                          !activeShop
                            ? `Entrer dans la boutique ${product.shopName || 'du vendeur'} pour voir ${product.title}`
                            : `Agrandir ${product.title}`
                        }
                      >
                        <img
                          src={activePhotoUrl}
                          alt={`${product.title} (${product.brand})`}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </button>
                      <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-end justify-between gap-2 pointer-events-none">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {product.brand} · {product.category}
                        </span>
                        <span className="text-sm font-extrabold text-white tabular-nums shrink-0">
                          {formatFcfa(product.priceFcfa)}
                        </span>
                      </div>
                      <div className="absolute top-2 right-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPhotos(
                              photos.map((url, idx) => ({
                                url,
                                caption: `${product.title} (${idx + 1}/${photos.length})`,
                              })),
                              activePhotoIdx
                            );
                          }}
                          className="w-8 h-8 rounded-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                          title="Plein écran"
                          aria-label="Afficher en plein écran"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                        {activePhotoUrl && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                await fastDownloadMedia(
                                  activePhotoUrl,
                                  `${product.title}-${activePhotoIdx + 1}`,
                                  undefined,
                                  { mediaKind: 'image' }
                                );
                                onNotify('Photo enregistrée dans vos téléchargements !');
                              } catch (err) {
                                onNotify(
                                  err instanceof Error && err.message
                                    ? err.message
                                    : 'Impossible de télécharger cette photo.'
                                );
                              }
                            }}
                            className="w-8 h-8 rounded-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                            title="Télécharger l'image"
                            aria-label="Télécharger l'image du produit"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {photos.length > 1 && (
                        <div className="absolute top-2 left-2 flex items-center gap-1">
                          {photos.map((url, idx) => (
                            <button
                              key={`${url}-${idx}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActivePhotoIndexByProduct((prev) => ({
                                  ...prev,
                                  [product.id]: idx,
                                }));
                              }}
                              className={`w-7 h-7 rounded-md overflow-hidden border cursor-pointer ${
                                idx === activePhotoIdx
                                  ? 'border-blue-400 ring-1 ring-blue-400'
                                  : 'border-white/30 opacity-75 hover:opacity-100'
                              }`}
                              aria-label={`Photo ${idx + 1} de ${product.title}`}
                            >
                              <img
                                src={url}
                                alt={`${product.title} miniature ${idx + 1}`}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      className="h-36 rounded-xl p-4 flex flex-col justify-between border border-white/10"
                      style={{
                        background: `linear-gradient(135deg, ${product.accentColor}33 0%, #0B1A36 90%)`,
                      }}
                    >
                      <div className="flex items-center justify-between text-xs text-slate-200 gap-2">
                        <span className="font-medium truncate">{product.brand}</span>
                        <span className="shrink-0">{product.category}</span>
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <Package className="w-8 h-8 text-blue-300" />
                        <span className="text-base font-extrabold text-white tabular-nums">
                          {formatFcfa(product.priceFcfa)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Shop Name + Logo + Publisher Avatar */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (product.shopId || product.ownerUid) {
                          enterShopStorefront(product.shopId, product.ownerUid, product.id);
                        }
                      }}
                      className={`flex items-center gap-2 min-w-0 ${
                        product.shopId || product.ownerUid
                          ? 'hover:text-blue-700 dark:hover:text-blue-200 cursor-pointer'
                          : 'cursor-default'
                      }`}
                    >
                      {sanitizeMediaUrl(product.shopLogoUrl) ? (
                        <img
                          src={sanitizeMediaUrl(product.shopLogoUrl)}
                          alt={product.shopName || 'Boutique'}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-white/15 shrink-0"
                        />
                      ) : (
                        <Store className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 truncate">
                        {product.shopName || 'Boutique FJ Cameroun'}
                      </span>
                    </button>

                    {product.ownerUid ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProfile?.({
                            uid: product.ownerUid!,
                            name: product.ownerName,
                            avatarUrl: product.ownerAvatarUrl,
                            whatsappPhone: product.whatsappPhone,
                            city: product.stockCity,
                            specialty: product.shopName || 'Vendeur Boutique',
                          });
                        }}
                        className="flex items-center gap-1.5 min-w-0 shrink-0 cursor-pointer hover:underline"
                        aria-label={`Voir le profil de ${product.ownerName || 'vendeur'}`}
                      >
                        <StoryAvatarVisual
                          name={product.ownerName || 'FJ Cameroun'}
                          avatarUrl={product.ownerAvatarUrl}
                          size="xs"
                        />
                        <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[95px]">
                          {product.ownerName || 'FJ Cameroun'}
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                        <StoryAvatarVisual
                          name={product.ownerName || 'FJ Cameroun'}
                          avatarUrl={product.ownerAvatarUrl}
                          size="xs"
                        />
                        <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[95px]">
                          {product.ownerName || 'FJ Cameroun'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">{product.title}</h3>
                      {isHighlighted && (
                        <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 dark:text-blue-200 dark:bg-blue-600/35 dark:border-blue-400/50 rounded-md px-2 py-0.5 shrink-0">
                          Sélectionné
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed line-clamp-2">
                      {product.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">{product.stockCity}</span>
                    </span>
                    {!activeShop && (product.shopId || product.ownerUid) && (
                      <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-300 shrink-0">
                        Voir la boutique →
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => addToCart(product)}
                    className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter au panier
                  </button>
                  <div
                    className={`grid ${
                      product.ownerUid && (!currentUser || currentUser.uid !== product.ownerUid)
                        ? 'grid-cols-2'
                        : 'grid-cols-1'
                    } gap-2`}
                  >
                    <a
                      href={buildWhatsAppUrl(
                        product.whatsappPhone,
                        `Bonjour ${product.ownerName || 'vendeur'}, je suis intéressé par « ${product.title} » (${formatFcfa(product.priceFcfa)}) sur FJ Cameroun.`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackAnalyticsEvent('whatsapp_click', {
                          context: 'boutique_product',
                          city: product.stockCity,
                        })
                      }
                      className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    {product.ownerUid && (!currentUser || currentUser.uid !== product.ownerUid) && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChat({
                            recipientUid: product.ownerUid!,
                            recipientName: product.ownerName || product.shopName || 'Vendeur FJ',
                            recipientAvatarUrl: product.ownerAvatarUrl || product.shopLogoUrl,
                            whatsappPhone: product.whatsappPhone,
                            contextTitle: `${product.title} · ${formatFcfa(product.priceFcfa)}`,
                          })
                        }
                        className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Sur FJ
                      </button>
                    )}
                  </div>
                </div>
              </article>
              {(prodIdx + 1) % 5 === 0 && (
                <AdBanner
                  slotId={import.meta.env.VITE_ADSENSE_FEED_SLOT}
                  variant="feed"
                  className="col-span-full"
                />
              )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {hasMoreProducts && onLoadMoreProducts && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMoreProducts}
            onClick={onLoadMoreProducts}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/15 dark:text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {loadingMoreProducts ? 'Chargement des articles...' : "Charger plus d'articles"}
          </button>
        </div>
      )}

      {/* Modal 1: Create Shop (Name + Logo + Description) */}
      {createShopOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateShopOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-blue-600 dark:text-blue-300 font-medium">Espace Marchand FJ Cameroun</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Créer votre boutique en ligne</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateShopOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!currentUser ? (
              <div className="text-center py-6 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connectez-vous avec Google pour créer votre boutique avec votre logo et publier plusieurs produits.
                </p>
                <button
                  type="button"
                  onClick={onRequestAuth}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Continuer avec Google
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreateShop} noValidate className="relative space-y-3.5">
                <HoneypotField value={shopHoneypot} onChange={setShopHoneypot} fieldName="shop_site" />
                {shopErrorMsg && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                    {shopErrorMsg}
                  </p>
                )}

                {/* Shop Logo Picker */}
                <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5">
                  {shopLogo ? (
                    <img
                      src={shopLogo.previewUrl}
                      alt="Aperçu du logo"
                      className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-white/20 shrink-0"
                    />
                  ) : (
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: shopColor }}
                    >
                      <Store className="w-7 h-7" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">Logo de la boutique</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {shopLogo
                        ? `Logo compressé (${formatFileSize(shopLogo.blob.size)})`
                        : 'Depuis la galerie ou Google Drive (compression automatique).'}
                    </p>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {shopLogo ? 'Changer le logo' : 'Choisir un logo'}
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif"
                        onChange={handleShopLogoSelect}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nom de votre boutique
                    </label>
                    <input
                      type="text"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      maxLength={80}
                      placeholder="Ex: Quincaillerie Centrale Bertoua"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Numéro WhatsApp vendeur
                    </label>
                    <input
                      type="tel"
                      value={shopWhatsappPhone}
                      onChange={(e) => setShopWhatsappPhone(e.target.value)}
                      maxLength={30}
                      placeholder="+237 6XX XX XX XX"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Spécialité principale
                    </label>
                    <select
                      value={shopCategory}
                      onChange={(e) => setShopCategory(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                    >
                      {SERVICE_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ville</label>
                    <select
                      value={shopCity}
                      onChange={(e) => setShopCity(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                    >
                      {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Présentation de la boutique
                  </label>
                  <textarea
                    rows={3}
                    value={shopDesc}
                    onChange={(e) => setShopDesc(e.target.value)}
                    maxLength={400}
                    placeholder="Décrivez vos produits, garanties et zones de livraison..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Couleur de la vitrine
                  </label>
                  <div className="flex items-center gap-3">
                    {['#2563EB', '#D97706', '#0D9488', '#4F46E5', '#DC2626'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setShopColor(color)}
                        className={`w-8 h-8 rounded-full cursor-pointer transition-transform ${
                          shopColor === color ? 'ring-2 ring-slate-900 dark:ring-white scale-110' : 'opacity-70'
                        }`}
                        style={{ backgroundColor: color }}
                        aria-label={`Couleur ${color}`}
                      />
                    ))}
                  </div>
                </div>

                {shopUploadPct !== null && (
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{ width: `${shopUploadPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-blue-700 dark:text-blue-200 text-right tabular-nums">
                      Envoi du logo : {shopUploadPct}%
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creatingShop}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {creatingShop ? 'Création de la boutique...' : 'Créer ma boutique et ajouter des produits'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal 2: Add Product to Shop (with up to 4 compressed product photos) */}
      {addProductOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setAddProductOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-emerald-600 dark:text-emerald-300 font-medium">Catalogue Marchand</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Ajouter un produit à ma boutique</h3>
              </div>
              <button
                type="button"
                onClick={() => setAddProductOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddProduct} noValidate className="relative space-y-3.5">
              <HoneypotField value={productHoneypot} onChange={setProductHoneypot} fieldName="product_site" />
              {productErrorMsg && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                  {productErrorMsg}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Boutique de destination
                </label>
                <select
                  value={targetShopId}
                  onChange={(e) => setTargetShopId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                >
                  {myShops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>

              {/* Product Photos (1 to 4 compressed images from gallery/Drive) */}
              <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Photos du produit ({productPhotos.length}/4)
                  </span>
                  {productPhotos.length < 4 && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      Galerie / Drive
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif"
                        multiple
                        onChange={handleProductPhotosSelect}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>

                {productPhotos.length > 0 ? (
                  <div className="grid grid-cols-4 gap-2">
                    {productPhotos.map((photo, idx) => (
                      <div key={photo.previewUrl} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-white/15">
                        <img src={photo.previewUrl} alt={`Aperçu photo ${idx + 1} du produit`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeProductPhoto(idx)}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                          aria-label="Supprimer cette photo"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Sélectionnez jusqu&apos;à 4 photos. Elles sont compressées automatiquement pour un affichage instantané.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom du produit
                </label>
                <input
                  type="text"
                  value={productTitle}
                  onChange={(e) => setProductTitle(e.target.value)}
                  maxLength={100}
                  placeholder="Ex: Perceuse sans fil 20V + 2 batteries"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Catégorie</label>
                  <select
                    value={productCategory}
                    onChange={(e) => setProductCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                  >
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Marque</label>
                  <input
                    type="text"
                    value={productBrand}
                    onChange={(e) => setProductBrand(e.target.value)}
                    maxLength={60}
                    placeholder="Ex: Ingco, Total, Schneider"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prix (FCFA)</label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    step={500}
                    value={productPrice}
                    onChange={(e) => setProductPrice(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ville de stock</label>
                  <select
                    value={stockCity}
                    onChange={(e) => setStockCity(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                  >
                    {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description & garantie
                </label>
                <textarea
                  rows={3}
                  value={productDesc}
                  onChange={(e) => setProductDesc(e.target.value)}
                  maxLength={400}
                  placeholder="Caractéristiques, état, livraison..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                  required
                />
              </div>

              {productUploadPct !== null && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${productUploadPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-200 text-right tabular-nums">
                    Envoi des photos : {productUploadPct}%
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={creatingProduct}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {creatingProduct ? 'Publication en cours...' : 'Publier ce produit dans ma boutique'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Cart Drawer Modal */}
      {cartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCartOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Mon Panier ({cartCount})</h3>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="text-center py-8 space-y-2">
                <ShoppingBag className="w-10 h-10 text-slate-400 dark:text-slate-500 mx-auto" />
                <p className="text-sm text-slate-600 dark:text-slate-300">Votre panier est vide.</p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                  {cart.map(({ product, quantity }) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl p-3 border border-slate-200 dark:bg-[#132955] dark:border-white/10"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{product.title}</p>
                        <p className="text-xs text-blue-700 dark:text-blue-300 tabular-nums">
                          {formatFcfa(product.priceFcfa * quantity)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, -1)}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white flex items-center justify-center cursor-pointer"
                          aria-label="Diminuer la quantité"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, 1)}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white flex items-center justify-center cursor-pointer"
                          aria-label="Augmenter la quantité"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, -quantity)}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-500/15 dark:hover:bg-red-500/25 dark:text-red-300 flex items-center justify-center cursor-pointer ml-1"
                          aria-label="Retirer l'article"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 dark:border-white/10 pt-3">
                  <span className="text-sm text-slate-600 dark:text-slate-300">
                    Total à régler (paiement à la livraison)
                  </span>
                  <span className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatFcfa(cartTotal)}
                  </span>
                </div>

                {!currentUser ? (
                  <button
                    type="button"
                    onClick={onRequestAuth}
                    className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                  >
                    Se connecter avec Google pour commander
                  </button>
                ) : (
                  <form onSubmit={handlePlaceOrder} noValidate className="relative space-y-3">
                    <HoneypotField value={orderHoneypot} onChange={setOrderHoneypot} fieldName="order_site" />
                    {orderErrorMsg && (
                      <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                        {orderErrorMsg}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        placeholder="Nom complet"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                        required
                      />
                      <input
                        type="tel"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                        placeholder="+237 6XX XX XX XX"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                      >
                        {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Quartier / Repère de livraison"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submittingOrder}
                      className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submittingOrder
                        ? 'Validation...'
                        : `Commander en FCFA (${formatFcfa(cartTotal)})`}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {/* Boutique Detail Modal */}
      {detailShop && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailShop(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {sanitizeMediaUrl(detailShop.logoUrl) ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPhotos([{ url: sanitizeMediaUrl(detailShop.logoUrl), caption: detailShop.name }], 0)
                    }
                    className="relative group cursor-pointer shrink-0 rounded-2xl overflow-hidden"
                    title="Afficher le logo en plein écran"
                  >
                    <img
                      src={sanitizeMediaUrl(detailShop.logoUrl)}
                      alt={detailShop.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-2xl object-cover border border-slate-200 bg-slate-100 dark:border-white/20 dark:bg-[#0B1A36] group-hover:scale-105 transition-transform"
                    />
                    <span className="absolute bottom-1 right-1 w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center border border-white dark:border-[#0F2145]">
                      <Maximize2 className="w-3 h-3" />
                    </span>
                  </button>
                ) : (
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: detailShop.accentColor || '#2563EB' }}
                  >
                    <Store className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white truncate">{detailShop.name}</h3>
                  <p className="text-sm text-blue-600 dark:text-blue-300 font-medium">{detailShop.category}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {detailShop.city} · {productCountByShop[detailShop.id] || 0} article
                    {(productCountByShop[detailShop.id] || 0) > 1 ? 's' : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailShop(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer shrink-0"
                aria-label="Fermer les détails de la boutique"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3 bg-slate-50 rounded-2xl p-3.5 border border-slate-200 dark:bg-[#132955] dark:border-white/10">
              <StoryAvatarVisual
                name={detailShop.ownerName}
                avatarUrl={detailShop.ownerAvatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Responsable de la boutique</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{detailShop.ownerName}</p>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">À propos de la boutique</h4>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{detailShop.description}</p>
            </div>

            {(() => {
              const shopProducts = allProducts.filter((p) => p.shopId === detailShop.id);
              if (shopProducts.length === 0) return null;
              return (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Articles en vitrine ({shopProducts.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        enterShopStorefront(detailShop.id, detailShop.ownerUid);
                        setDetailShop(null);
                      }}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-800 dark:text-blue-300 dark:hover:text-white cursor-pointer"
                    >
                      Entrer dans la boutique →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
                    {shopProducts.map((prod) => {
                      const thumb = sanitizeMediaUrl(prod.imageUrls?.[0]);
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            enterShopStorefront(detailShop.id, detailShop.ownerUid, prod.id);
                            setDetailShop(null);
                          }}
                          className="bg-slate-50 hover:bg-slate-100 rounded-xl p-2.5 border border-slate-200 hover:border-blue-400 dark:bg-[#132955] dark:hover:bg-[#19356C] dark:border-white/10 dark:hover:border-blue-400/40 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={prod.title}
                              className="w-11 h-11 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-white/10"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg bg-slate-200 dark:bg-[#0B1A36] flex items-center justify-center shrink-0">
                              <Package className="w-5 h-5 text-blue-600 dark:text-blue-300" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{prod.title}</p>
                            <p className="text-xs font-bold text-blue-700 dark:text-blue-300 tabular-nums mt-0.5">
                              {formatFcfa(prod.priceFcfa)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div
              className={`grid grid-cols-1 ${
                !currentUser || currentUser.uid !== detailShop.ownerUid ? 'sm:grid-cols-2' : ''
              } gap-2.5`}
            >
              <a
                href={buildWhatsAppUrl(
                  detailShop.whatsappPhone,
                  `Bonjour ${detailShop.ownerName}, je vous contacte depuis votre boutique « ${detailShop.name} » sur FJ Cameroun.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp vendeur
              </a>
              {(!currentUser || currentUser.uid !== detailShop.ownerUid) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailShop;
                    setDetailShop(null);
                    onOpenChat({
                      recipientUid: target.ownerUid,
                      recipientName: target.name,
                      recipientAvatarUrl: target.ownerAvatarUrl || target.logoUrl,
                      whatsappPhone: target.whatsappPhone,
                      contextTitle: `Boutique : ${target.name}`,
                    });
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/40 dark:text-blue-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Discuter sur FJ
                </button>
              )}
            </div>

            <SocialShareBar
              title="Partager cette boutique"
              shareUrl={buildProfileShareUrl('shop', detailShop.id)}
              shareText={`Découvrez la boutique « ${detailShop.name} » (${detailShop.category} à ${detailShop.city}) sur FJ Cameroun :`}
              onNotify={onNotify}
            />
          </div>
        </div>
      )}
    </div>
  );
};
