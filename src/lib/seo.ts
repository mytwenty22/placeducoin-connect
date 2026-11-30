// SEO des fiches commerces (/commerce/$slug) et des Sites Pro (/site/$slug).
//
// Les deux routes affichent le même commerce : une seule URL doit être indexée par Google, sinon
// les deux pages se concurrencent sur le nom du commerce. L'URL canonique est le Site Pro quand
// il est actif (site_actif), la fiche gratuite sinon -- la même règle que les liens de la
// marketplace (OfferCard) et que le sitemap (src/routes/sitemap[.]xml.ts).
import { getSiteUrl } from "@/lib/site-url";

export type CommerceSeoInput = {
  slug: string;
  nom: string;
  trade: string;
  city: string;
  premium: boolean;
  adresse?: string | null;
  codePostal?: string | null;
  telephone?: string | null;
  description?: string | null;
  photoUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Fiche de démonstration (is_demo) : affichée sur SpotLocal mais jamais indexée. */
  demo?: boolean;
  /** Accroche facultative (offre ou événement du moment) placée en tête de la meta description. */
  highlight?: string | null;
};

export function commerceCanonicalPath(slug: string, premium: boolean) {
  return premium ? `/site/${slug}` : `/commerce/${slug}`;
}

export function commerceCanonicalUrl(slug: string, premium: boolean) {
  return `${getSiteUrl()}${commerceCanonicalPath(slug, premium)}`;
}

/** "Nom du commerce – Métier à Ville | SpotLocal" (sans "à Ville" si la ville est inconnue). */
export function commerceSeoTitle(c: Pick<CommerceSeoInput, "nom" | "trade" | "city">) {
  const where = c.city ? ` à ${c.city}` : "";
  return `${c.nom} – ${c.trade}${where} | SpotLocal`;
}

function truncate(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

export function commerceSeoDescription(c: CommerceSeoInput) {
  const where = c.city ? ` à ${c.city}` : "";
  const base = `${c.nom}, ${c.trade.toLowerCase()}${where}`;
  const parts = [
    c.highlight ? `${c.highlight}.` : null,
    c.description ? `${base} : ${c.description}` : `${base}.`,
    `Horaires, adresse, téléphone et offres du moment sur SpotLocal.`,
  ].filter(Boolean);
  return truncate(parts.join(" "), 160);
}

/** Schema.org LocalBusiness : nom, métier, adresse, coordonnées, URL canonique. */
export function commerceJsonLd(c: CommerceSeoInput) {
  const url = commerceCanonicalUrl(c.slug, c.premium);
  const hasGeo = c.latitude != null && c.longitude != null;
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${url}#business`,
    name: c.nom,
    url,
    ...(c.description ? { description: c.description } : {}),
    ...(c.photoUrl ? { image: c.photoUrl } : {}),
    ...(c.telephone ? { telephone: c.telephone } : {}),
    knowsAbout: c.trade,
    address: {
      "@type": "PostalAddress",
      ...(c.adresse ? { streetAddress: c.adresse } : {}),
      ...(c.codePostal ? { postalCode: c.codePostal } : {}),
      ...(c.city ? { addressLocality: c.city } : {}),
      addressRegion: "Gironde",
      addressCountry: "FR",
    },
    ...(hasGeo
      ? { geo: { "@type": "GeoCoordinates", latitude: c.latitude, longitude: c.longitude } }
      : {}),
    ...(c.city ? { areaServed: c.city } : {}),
  };
}

/** Balises <head> complètes d'une page commerce : title, description, OpenGraph, canonical, JSON-LD. */
export function commerceHead(c: CommerceSeoInput) {
  const title = commerceSeoTitle(c);
  const description = commerceSeoDescription(c);
  const url = commerceCanonicalUrl(c.slug, c.premium);
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: c.demo ? "noindex, nofollow" : "index, follow" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { property: "og:type", content: "business.business" },
      { property: "og:site_name", content: "SpotLocal" },
      { property: "og:locale", content: "fr_FR" },
      ...(c.photoUrl ? [{ property: "og:image", content: c.photoUrl }] : []),
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      ...(c.photoUrl ? [{ name: "twitter:image", content: c.photoUrl }] : []),
      { "script:ld+json": commerceJsonLd(c) },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
