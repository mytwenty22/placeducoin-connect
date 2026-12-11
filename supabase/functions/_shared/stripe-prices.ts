import type Stripe from "npm:stripe@17.4.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Tarifs du compte Stripe "SpotLocal" (mode Production). Les montants affichés dans l'Espace Pro
// (src/routes/pro.tsx) doivent rester identiques ; ils sont revérifiés contre Stripe à chaque
// création de session pour qu'un ID erroné ou une clé du mauvais mode échoue avant le paiement.
export const STRIPE_PRICES = {
  site_pro: { id: "price_1UIVrXLWT7Uw4Tn8jVK9jRGQ", amountCents: 1900, recurring: true },
  boost: { id: "price_1UIVueLWT7Uw4Tn84eZDyETj", amountCents: 900, recurring: false },
  banner_test: { id: "price_1UIVzfLWT7Uw4Tn8C1IA5aJm", amountCents: 2900, recurring: false },
  banner_standard: { id: "price_1UIW0GLWT7Uw4Tn8c065m4YH", amountCents: 9900, recurring: true },
  banner_exclusif: { id: "price_1UIW6dLWT7Uw4Tn8e33GyEIX", amountCents: 24900, recurring: true },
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
