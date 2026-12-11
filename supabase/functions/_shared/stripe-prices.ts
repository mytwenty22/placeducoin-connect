import type Stripe from "npm:stripe@17.4.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Tarifs du compte Stripe "SpotLocal" (mode Production). Les montants affichés dans l'Espace Pro
// (src/routes/pro.tsx) doivent rester identiques ; ils sont revérifiés contre Stripe à chaque
// création de session pour qu'un ID erroné ou une clé du mauvais mode échoue avant le paiement.
export const STRIPE_PRICES = {
  site_pro: { id: "price_1UlVrXLWT7Uw4Tn8jVK9jRGQ", amountCents: 1900, recurring: true },
  boost: { id: "price_1UlVueLWT7Uw4Tn84eZDyETj", amountCents: 900, recurring: false },
  banner_test: { id: "price_1UlVzfLWT7Uw4Tn8C1lA5aJm", amountCents: 2900, recurring: false },
  banner_standard: { id: "price_1UlW0GLWT7Uw4Tn8c065m4YH", amountCents: 9900, recurring: true },
  banner_exclusif: { id: "price_1UlW6dLWT7Uw4Tn8e33GyElX", amountCents: 24900, recurring: true },
} as const;

export type StripePriceKey = keyof typeof STRIPE_PRICES;

export async function verifiedPriceId(stripe: Stripe, key: StripePriceKey): Promise<string> {
  const expected = STRIPE_PRICES[key];
  let price: Stripe.Price;
  try {
    price = await stripe.prices.retrieve(expected.id);
  } catch (error) {
    if ((error as { code?: string }).code === "resource_missing") {
      throw new Error(
        `Tarif Stripe ${expected.id} introuvable : STRIPE_SECRET_KEY doit être la clé secrète de Production (sk_live_…) du compte SpotLocal.`,
      );
    }
    throw error;
  }
  const isRecurring = price.type === "recurring" && price.recurring?.interval === "month";
  if (
    !price.active ||
    price.currency !== "eur" ||
    price.unit_amount !== expected.amountCents ||
    isRecurring !== expected.recurring
  ) {
    throw new Error(
      `Tarif Stripe ${expected.id} incohérent (attendu : ${expected.amountCents / 100} €${expected.recurring ? "/mois" : " en paiement unique"}, actif).`,
    );
  }
  return price.id;
}

export type BannerTierKey = "test" | "standard" | "exclusif";

export const BANNER_PRICE_KEYS: Record<BannerTierKey, StripePriceKey> = {
  test: "banner_test",
  standard: "banner_standard",
  exclusif: "banner_exclusif",
};

export const BANNER_TEST_DURATION_MS = 7 * 24 * 3600 * 1000;

// Fenêtre de diffusion à partir de maintenant : 7 jours pour le Test, ouverte (jusqu'à l'arrêt de
// l'abonnement) pour Standard et Sponsor Exclusif.
export function bannerWindowFromNow(tier: BannerTierKey): { start: Date; end: Date | null } {
  const start = new Date();
  return {
    start,
    end: tier === "test" ? new Date(start.getTime() + BANNER_TEST_DURATION_MS) : null,
  };
}

// Même règle que l'Espace Pro : un Sponsor Exclusif exige l'emplacement entièrement libre ; les
// autres formules exigent une place libre et aucun Sponsor Exclusif d'un autre commerçant.
export async function bannerSlotAvailable(
  admin: SupabaseClient,
  params: {
    departmentCode: string;
    position: "top" | "bottom";
    tier: BannerTierKey;
    start: Date;
    end: Date | null;
    commerceId: string;
  },
): Promise<boolean> {
  const { data, error } = await admin
    .rpc("banner_slot_usage", {
      p_department_code: params.departmentCode,
      p_position: params.position,
      p_start: params.start.toISOString(),
      p_end: params.end ? params.end.toISOString() : null,
      p_commerce_id: params.commerceId,
    })
    .single();
  if (error) throw new Error(error.message);
  const usage = data as { used: number; has_exclusive: boolean; max_slots: number };
  if (params.tier === "exclusif") return usage.used === 0;
  return !usage.has_exclusive && usage.used < usage.max_slots;
}

// Offre de lancement du Site Pro : 1er mois à 9 € au lieu de 19 € (coupon -10 € sur 1 mois),
// une seule fois par commerce (commerce_billing.bienvenue9_used_at).
export const BIENVENUE9_CODE = "BIENVENUE9";

async function bienvenue9PromotionCodes(stripe: Stripe) {
  const { data } = await stripe.promotionCodes.list({ code: BIENVENUE9_CODE, limit: 10 });
  return data;
}

/** Identifiant du code promo BIENVENUE9 actif, ou null s'il n'existe pas / plus. */
export async function findBienvenue9PromotionCode(stripe: Stripe): Promise<string | null> {
  const codes = await bienvenue9PromotionCodes(stripe);
  return codes.find((c) => c.active)?.id ?? null;
}

/** Vrai si la session Checkout a été payée avec BIENVENUE9 (pré-appliqué ou saisi). */
export async function sessionUsedBienvenue9(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  if (session.metadata?.promo === BIENVENUE9_CODE) return true;
  const expanded = await stripe.checkout.sessions.retrieve(session.id, {
    expand: ["total_details.breakdown"],
  });
  const usedIds = (expanded.total_details?.breakdown?.discounts ?? [])
    .map((d) => d.discount.promotion_code)
    .map((p) => (typeof p === "string" ? p : (p?.id ?? null)))
    .filter((id): id is string => !!id);
  if (usedIds.length === 0) return false;
  const bienvenueIds = new Set((await bienvenue9PromotionCodes(stripe)).map((c) => c.id));
  return usedIds.some((id) => bienvenueIds.has(id));
}
