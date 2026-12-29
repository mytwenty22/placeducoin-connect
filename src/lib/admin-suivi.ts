import { CATEGORIES } from "./placeducoin-data";
import { normalizeSearch } from "./utils";

/** Une ligne de la RPC admin_suivi_inscriptions. */
export type SuiviCommerce = {
  id: string;
  nom: string;
  trade: string | null;
  category: string;
  telephone: string | null;
  email: string | null;
  a_un_gerant: boolean;
  inscrit_le: string;
  source: "admin" | "direct";
  valide: boolean;
  suspendu: boolean;
};

export type Suivi = { utilisateurs: number; promos: number; commerces: SuiviCommerce[] };

// Le métier est un texte libre (« Boucher », « Boucherie Martin »…) : on le ramène à une famille.
// Premier motif trouvé dans le texte = famille retenue.
const FAMILLES: [RegExp, string][] = [
  [/\bbouch(er|ere|erie)s?\b/, "Boucherie"],
  [/\bcharcut/, "Charcuterie"],
  [/\b(poissonn|ecailler)/, "Poissonnerie"],
  [/\bboulang/, "Boulangerie"],
  [/\bpatiss/, "Pâtisserie"],
  [/\bchocolat/, "Chocolaterie"],
  [/\b(epicier|epicerie)/, "Épicerie fine"],
  [/\bfromag/, "Fromagerie"],
  [/\b(primeur|maraicher)/, "Primeur"],
  [/\b(caviste|cave a vins?)\b/, "Caviste"],
  [/\bpret[- ]a[- ]porter\b/, "Prêt-à-porter"],
  [/\bfleurist/, "Fleuriste"],
  [/\blibrair/, "Librairie"],
  [/\boptic/, "Opticien"],
  [/\bcoiff/, "Coiffeur"],
];

/** Catégorie affichée : famille de métier, sinon le métier saisi, sinon le rayon du site. */
export function categorieOf(c: Pick<SuiviCommerce, "trade" | "category">): string {
  const trade = c.trade?.trim() ?? "";
  const text = normalizeSearch(trade);
  let best: { index: number; label: string } | null = null;
  for (const [pattern, label] of FAMILLES) {
    const index = text.search(pattern);
    if (index >= 0 && (!best || index < best.index)) best = { index, label };
  }
  if (best) return best.label;
  if (trade) return trade.charAt(0).toLocaleUpperCase("fr") + trade.slice(1);
  return CATEGORIES.find((cat) => cat.key === c.category)?.label ?? "Autre";
}

/** Nombre de commerces par catégorie, de la plus fournie à la moins fournie. */
export function countByCategorie(commerces: SuiviCommerce[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const c of commerces) {
    const label = categorieOf(c);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Commerçants inscrits = commerces ayant un gérant ; les fiches sans gérant sont à part. */
export function countInscrits(commerces: SuiviCommerce[], now = Date.now()) {
  const inscrits = commerces.filter((c) => c.a_un_gerant);
  return {
    total: inscrits.length,
    nouveaux: inscrits.filter((c) => now - Date.parse(c.inscrit_le) <= SEVEN_DAYS_MS).length,
    sansGerant: commerces.length - inscrits.length,
  };
}
