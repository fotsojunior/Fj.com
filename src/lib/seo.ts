import type { TabId } from '../types';

export type AppRouteView =
  | { kind: 'tab'; tab: TabId }
  | { kind: 'privacy' }
  | { kind: 'terms' }
  | { kind: 'not-found' };

interface SeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
}

const DEFAULT_OG_IMAGE_PATH = '/og-preview.jpg';

function resolveOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/^http:\/\//i, (match) =>
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? match
        : 'https://'
    );
  }
  return 'https://ais-pre-l5omwnwee45oxoiog7cmlh-1019905571467.europe-west2.run.app';
}

export function resolveRouteFromLocation(): AppRouteView {
  if (typeof window === 'undefined') {
    return { kind: 'tab', tab: 'accueil' };
  }
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/confidentialite') {
    return { kind: 'privacy' };
  }
  if (pathname === '/conditions-generales') {
    return { kind: 'terms' };
  }
  if (pathname === '/admin') {
    return { kind: 'tab', tab: 'admin' };
  }
  if (pathname !== '/' && pathname !== '/index.html') {
    return { kind: 'not-found' };
  }

  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get('tab');
  if (
    tabParam === 'accueil' ||
    tabParam === 'boutique' ||
    tabParam === 'videos' ||
    tabParam === 'entreprises' ||
    tabParam === 'compte' ||
    tabParam === 'admin'
  ) {
    return { kind: 'tab', tab: tabParam };
  }
  if (params.get('video')) return { kind: 'tab', tab: 'videos' };
  if (params.get('shop')) return { kind: 'tab', tab: 'boutique' };
  if (params.get('company')) return { kind: 'tab', tab: 'entreprises' };
  return { kind: 'tab', tab: 'accueil' };
}

export function getSeoMetaForRoute(
  route: AppRouteView,
  selectedCity?: string,
  selectedCategory?: string
): SeoMeta {
  if (route.kind === 'privacy') {
    return {
      title: 'Politique de confidentialité — FJ-Tech Cameroun',
      description:
        'Découvrez comment FJ-Tech Cameroun protège vos données personnelles, numéros de téléphone, localisation et transactions au Cameroun.',
      canonicalPath: '/confidentialite',
    };
  }
  if (route.kind === 'terms') {
    return {
      title: "Conditions Générales (CGU / CGV) — FJ-Tech Cameroun",
      description:
        "Règles d'utilisation, tarification en FCFA, Mobile Money et garanties entre clients, techniciens et vendeurs quincaillerie au Cameroun.",
      canonicalPath: '/conditions-generales',
    };
  }
  if (route.kind === 'not-found') {
    return {
      title: 'Page introuvable (404) — FJ-Tech Cameroun',
      description:
        "La page demandée n'existe pas sur FJ-Tech Cameroun. Retrouvez nos techniciens vérifiés et boutiques quincaillerie.",
      canonicalPath: '/404',
      robots: 'noindex, nofollow',
    };
  }

  const cityLabel =
    selectedCity && selectedCity !== 'Toutes les villes'
      ? selectedCity
      : 'Douala, Yaoundé, Bertoua, Bafoussam, Garoua & Kribi';
  const tradeLabel =
    selectedCategory && selectedCategory !== 'Toutes'
      ? selectedCategory
      : 'Plombier, Électricien, Frigoriste & Artisan';

  switch (route.tab) {
    case 'boutique':
      return {
        title: 'Boutique & Quincaillerie en FCFA — FJ-Tech Cameroun',
        description:
          'Commandez du matériel électrique, plomberie, climatisation et outillage pro en FCFA auprès de quincailleries vérifiées au Cameroun.',
        canonicalPath: '/?tab=boutique',
      };
    case 'videos':
      return {
        title: "Fil d'actualité & Vidéos — FJ-Tech Cameroun",
        description:
          'Fil social FJ Cameroun : stories, publications vidéo et démonstrations des techniciens qualifiés partout au Cameroun.',
        canonicalPath: '/?tab=videos',
      };
    case 'entreprises':
      return {
        title: 'Entreprises BTP, Énergie & Froid Industriel — FJ-Tech Cameroun',
        description:
          'Demandez des devis aux entreprises techniques et BTP agréées à Douala, Yaoundé, Bertoua, Bafoussam, Garoua et Kribi.',
        canonicalPath: '/?tab=entreprises',
      };
    case 'compte':
      return {
        title: 'Mon Espace Pro & Client — FJ-Tech Cameroun',
        description:
          'Gérez vos demandes d’intervention, commandes FCFA, favoris et fiche technicien sur FJ-Tech Cameroun.',
        canonicalPath: '/?tab=compte',
        robots: 'noindex, nofollow',
      };
    case 'admin':
      return {
        title: 'Console Administrateur — FJ-Tech Cameroun',
        description:
          'Supervision en temps réel des utilisateurs, publications et temps d’utilisation.',
        canonicalPath: '/admin',
        robots: 'noindex, nofollow',
      };
    case 'accueil':
    default:
      return {
        title:
          selectedCategory && selectedCategory !== 'Toutes'
            ? `${tradeLabel} à ${cityLabel} — FJ-Tech Cameroun`
            : 'FJ-Tech Cameroun — Technicien près de chez vous (Douala, Yaoundé, Bertoua)',
        description: `Trouvez un ${tradeLabel.toLowerCase()} vérifié près de chez vous à ${cityLabel}. Devis rapide, tarifs transparents en FCFA et contact WhatsApp direct.`,
        canonicalPath: '/',
      };
  }
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applyDynamicSeo(
  route: AppRouteView,
  selectedCity?: string,
  selectedCategory?: string
): void {
  if (typeof document === 'undefined') return;
  const meta = getSeoMetaForRoute(route, selectedCity, selectedCategory);
  const origin = resolveOrigin();
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const ogImageUrl = `${origin}${DEFAULT_OG_IMAGE_PATH}`;

  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.robots || 'index, follow');
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', ogImageUrl);
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', ogImageUrl);
  upsertCanonical(canonicalUrl);
}
