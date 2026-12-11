import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.4.0";
import { corsHeaders } from "../_shared/cors.ts";
import { isValidSiret } from "../_shared/siret.ts";
import {
  BANNER_PRICE_KEYS,
  BIENVENUE9_CODE,
  type BannerTierKey,
  bannerSlotAvailable,
  bannerWindowFromNow,
  findBienvenue9PromotionCode,
  verifiedPriceId,
} from "../_shared/stripe-prices.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", {
  apiVersion: "2024-12-18.acacia",
});

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Même domaine de secours que src/lib/site-url.ts côté client -- garantit une redirection valide
// même si la variable d'env SITE_URL n'est pas configurée sur ce projet Supabase.
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://spotlocal.fr";

function isBoostActive(commerce: { boost_actif: boolean; boost_expires_at: string | null }) {
  if (!commerce.boost_actif) return false;
  if (!commerce.boost_expires_at) return true;
  return new Date(commerce.boost_expires_at).getTime() > Date.now();
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) return jsonResponse({ error: "Non authentifié." }, 401);

    const body = await req.json();
    const type = body.type as "site_pro" | "boost" | "banner";

    // Freemium : une association paie librement (option "Sponsoriser"), une entreprise doit avoir
    // renseigné un SIRET valide avant toute formule payante -- "En cours d'immatriculation" ne
    // suffit pas. Revérifié ici car le client peut être contourné.
    const { data: profile, error: profileError } = await userClient
      .from("profiles")
      .select("role, siret, verification_status")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (
      profile?.role === "pro" &&
      (!isValidSiret(profile.siret) || profile.verification_status === "refuse")
    ) {
      return jsonResponse(
        { error: "Un N° SIRET valide est requis pour souscrire une formule payante." },
        403,
      );
    }

    const { data: commerce, error: commerceError } = await userClient
      .from("commerces")
      .select(
        "id, slug, nom, ville_id, logo_url, photo_url, site_actif, boost_actif, boost_expires_at",
      )
      .eq("owner_id", user.id)
      .maybeSingle();
    if (commerceError) throw commerceError;
    if (!commerce) return jsonResponse({ error: "Commerce introuvable." }, 404);

    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    let lineItem: Stripe.Checkout.SessionCreateParams.LineItem;
    let mode: Stripe.Checkout.SessionCreateParams.Mode;
    const metadata: Record<string, string> = { commerce_id: commerce.id, type };

    if (type === "site_pro") {
      if (commerce.site_actif) return jsonResponse({ error: "Site Pro déjà actif." }, 400);
      mode = "subscription";
      lineItem = { price: await verifiedPriceId(stripe, "site_pro"), quantity: 1 };
    } else if (type === "boost") {
      if (isBoostActive(commerce)) return jsonResponse({ error: "Option déjà active." }, 400);
      // Comptes Pro offert (pro_offert_emails, ex. le compte test du créateur) : option activée
      // sans Stripe, pour 24h comme après un paiement (voir stripe-webhook).
      const { data: offert, error: offertError } = await userClient.rpc("mon_pro_offert");
      if (offertError) throw offertError;
      if (offert === true) {
        const { error: boostError } = await adminClient
          .from("commerces")
          .update({
            boost_actif: true,
            boost_expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          })
          .eq("id", commerce.id);
        if (boostError) throw boostError;
        return jsonResponse({ url: `${SITE_URL}/pro?checkout=success` });
      }
      mode = "payment";
      lineItem = { price: await verifiedPriceId(stripe, "boost"), quantity: 1 };
    } else if (type === "banner") {
      const position = body.position as "top" | "bottom";
      const tier = body.tier as BannerTierKey;
      const imageUrl =
        (body.imageUrl as string | undefined)?.trim() || commerce.logo_url || commerce.photo_url;
      if (!["top", "bottom"].includes(position) || !Object.hasOwn(BANNER_PRICE_KEYS, tier)) {
        return jsonResponse({ error: "Paramètres de bannière invalides." }, 400);
      }
      if (!imageUrl) {
        return jsonResponse({ error: "Ajoutez une image pour la bannière avant de payer." }, 400);
      }
      const { data: ville, error: villeError } = await userClient
        .from("villes")
        .select("slug, department_code")
        .eq("id", commerce.ville_id)
        .maybeSingle();
      if (villeError) throw villeError;
      if (!ville?.department_code) {
        return jsonResponse({ error: "Ville ou département introuvable." }, 400);
      }
      // Contrôle serveur de l'exclusivité (le client peut être contourné) : un Sponsor Exclusif
      // actif d'un autre commerçant verrouille l'emplacement tant que son abonnement court.
      // Revérifié par le webhook au paiement (remboursement automatique en cas de conflit).
      const { start, end } = bannerWindowFromNow(tier);
      const available = await bannerSlotAvailable(adminClient, {
        departmentCode: ville.department_code,
        position,
        tier,
        start,
        end,
        commerceId: commerce.id,
      });
      if (!available) {
        return jsonResponse(
          {
            error:
              tier === "exclusif"
                ? "Emplacement déjà occupé : le Sponsor Exclusif exige un emplacement entièrement libre."
                : "Emplacement indisponible (capacité atteinte ou Sponsor Exclusif en cours).",
          },
          409,
        );
      }
      // Test : paiement unique de 7 jours. Standard / Sponsor Exclusif : abonnement mensuel
      // récurrent, sans engagement, diffusé jusqu'à la résiliation.
      mode = tier === "test" ? "payment" : "subscription";
      lineItem = { price: await verifiedPriceId(stripe, BANNER_PRICE_KEYS[tier]), quantity: 1 };
      Object.assign(metadata, {
        position,
        tier,
        image_url: imageUrl,
        city_slug: ville.slug,
        department_code: ville.department_code,
        target_url: commerce.site_actif ? `/site/${commerce.slug}` : `/commerce/${commerce.slug}`,
      });
    } else {
      return jsonResponse({ error: "Type de paiement inconnu." }, 400);
    }

    // Client Stripe : table privée commerce_billing (service_role uniquement).
    const { data: billing, error: billingError } = await adminClient
      .from("commerce_billing")
      .select("stripe_customer_id, bienvenue9_used_at")
      .eq("commerce_id", commerce.id)
      .maybeSingle();
    if (billingError) throw billingError;

    // BIENVENUE9 : une seule fois par commerce. Après une première utilisation, plus aucun code
    // promo n'est accepté sur le Site Pro de ce commerce (Stripe ne sait pas limiter un code
    // existant à un usage par client). Demandé depuis le bandeau : code pré-appliqué.
    let siteProDiscounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined;
    let allowPromotionCodes = false;
    if (type === "site_pro") {
      const bienvenueAvailable = !billing?.bienvenue9_used_at;
      if (body.promo === BIENVENUE9_CODE && bienvenueAvailable) {
        const promo = await findBienvenue9PromotionCode(stripe);
        if (promo) {
          siteProDiscounts = [{ promotion_code: promo }];
          metadata.promo = BIENVENUE9_CODE;
        }
      }
      allowPromotionCodes = bienvenueAvailable && !siteProDiscounts;
    }
    let customerId = billing?.stripe_customer_id ?? undefined;
    // Un client créé sur l'ancien compte Stripe n'existe pas dans le compte SpotLocal : on en
    // recrée un plutôt que de faire échouer la session.
    if (customerId) {
      try {
        const existing = await stripe.customers.retrieve(customerId);
        if ((existing as Stripe.DeletedCustomer).deleted) customerId = undefined;
      } catch (error) {
        if ((error as { code?: string }).code !== "resource_missing") throw error;
        customerId = undefined;
      }
    }
    if (!customerId && user.email) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: { commerce_id: commerce.id },
      });
      customerId = customer.id;
      const { error: upsertError } = await adminClient.from("commerce_billing").upsert({
        commerce_id: commerce.id,
        stripe_customer_id: customerId,
        updated_at: new Date().toISOString(),
      });
      if (upsertError) throw upsertError;
    }

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode,
      customer: customerId,
      line_items: [lineItem],
      // Champ "Code promo" de Stripe sur l'abonnement Site Pro uniquement (BIENVENUE9 : 1er mois
      // à 9 €, LANCEMENT3M : 3 mois offerts). Pas sur l'option Vedette ni les bannières : un code
      // non limité au produit Site Pro s'y appliquerait aussi. Stripe interdit de combiner un
      // code pré-appliqué (discounts) et le champ de saisie.
      ...(siteProDiscounts
        ? { discounts: siteProDiscounts }
        : { allow_promotion_codes: allowPromotionCodes }),
      // Même avec un code à 100 %, la carte est enregistrée : l'abonnement repasse au plein tarif
      // à la fin de la période offerte. Le webhook active le Site Pro sur une session à 0 €
      // (payment_status "no_payment_required").
      ...(mode === "subscription" ? { payment_method_collection: "always" as const } : {}),
      // Bannières : session courte (minimum Stripe, 30 min) pour que la disponibilité vérifiée
      // ci-dessus reste vraie au moment du paiement.
      ...(type === "banner" ? { expires_at: Math.floor(Date.now() / 1000) + 30 * 60 } : {}),
      success_url: `${SITE_URL}/pro?checkout=success`,
      cancel_url: `${SITE_URL}/pro?checkout=cancel`,
      client_reference_id: commerce.id,
      metadata,
      subscription_data: mode === "subscription" ? { metadata } : undefined,
    };

    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.create(sessionParams);
    } catch (error) {
      // BIENVENUE9 est limité dans Stripe à une première transaction : un commerce ayant déjà payé
      // (option 9 €, bannière…) est refusé par Stripe. Message clair plutôt qu'une erreur brute.
      if (siteProDiscounts && error instanceof Stripe.errors.StripeInvalidRequestError) {
        console.warn("BIENVENUE9 refusé par Stripe :", error.message);
        return jsonResponse(
          {
            error:
              "Le code BIENVENUE9 est réservé à un premier paiement sur SpotLocal. Vous pouvez souscrire le Site Pro à 19 €/mois depuis l'onglet Visibilité.",
          },
          409,
        );
      }
      throw error;
    }

    return jsonResponse({ url: session.url });
  } catch (error) {
    console.error(error);
    return jsonResponse({ error: (error as Error).message }, 500);
  }
});
