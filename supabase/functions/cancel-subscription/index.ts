import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.4.0";
import { corsHeaders } from "../_shared/cors.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", {
  apiVersion: "2024-12-18.acacia",
});
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Abonnement créé sur l'ancien compte Stripe : introuvable dans le compte SpotLocal.
function isMissing(error: unknown) {
  return (error as { code?: string }).code === "resource_missing";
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

    const { data: commerce, error: commerceError } = await userClient
      .from("commerces")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (commerceError) throw commerceError;
    if (!commerce) return jsonResponse({ error: "Commerce introuvable." }, 404);

    const body = await req.json().catch(() => ({}));
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Bannière sur abonnement (Standard / Sponsor Exclusif) : résiliation en fin de période payée,
    // la bannière reste visible jusque-là puis le webhook (customer.subscription.deleted) la coupe
    // et libère l'emplacement.
    if (typeof body.bannerId === "string") {
      const { data: banner, error: bannerError } = await adminClient
        .from("banners")
        .select("id, recurring")
        .eq("id", body.bannerId)
        .eq("commerce_id", commerce.id)
        .maybeSingle();
      if (bannerError) throw bannerError;
      if (!banner) return jsonResponse({ error: "Bannière introuvable." }, 404);

      const { data: link, error: linkError } = await adminClient
        .from("banner_subscriptions")
        .select("stripe_subscription_id")
        .eq("banner_id", banner.id)
        .maybeSingle();
      if (linkError) throw linkError;

      let expiresAt = new Date().toISOString();
      let active = false;
      if (link?.stripe_subscription_id) {
        try {
          const subscription = await stripe.subscriptions.update(link.stripe_subscription_id, {
            cancel_at_period_end: true,
          });
          if (subscription.status !== "canceled") {
            expiresAt = new Date(subscription.current_period_end * 1000).toISOString();
            active = true;
          }
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
      const { error: updateError } = await adminClient
        .from("banners")
        .update({ active, expires_at: expiresAt })
        .eq("id", banner.id);
      if (updateError) throw updateError;
      return jsonResponse({ ok: true, expires_at: active ? expiresAt : null });
    }

    // Site Pro : un abonnement réellement payé via Stripe doit être annulé côté Stripe (sinon la
    // facturation continue même si le flag est désactivé côté site) ; un abonnement activé
    // gratuitement n'a pas de stripe_subscription_id, on se contente alors du flag.
    // Identifiants Stripe : table privée commerce_billing (service_role uniquement).
    const { data: billing, error: billingError } = await adminClient
      .from("commerce_billing")
      .select("stripe_subscription_id")
      .eq("commerce_id", commerce.id)
      .maybeSingle();
    if (billingError) throw billingError;
    if (billing?.stripe_subscription_id) {
      try {
        await stripe.subscriptions.cancel(billing.stripe_subscription_id);
      } catch (error) {
        if (!isMissing(error)) throw error;
        console.warn(
          `Abonnement ${billing.stripe_subscription_id} introuvable dans le compte Stripe actuel (ancien compte ?) : à résilier manuellement.`,
        );
      }
    }

    const { error: updateError } = await adminClient
      .from("commerces")
      .update({ site_actif: false })
      .eq("id", commerce.id);
    if (updateError) throw updateError;
    if (billing) {
      const { error: billingUpdateError } = await adminClient
        .from("commerce_billing")
        .update({ stripe_subscription_id: null, updated_at: new Date().toISOString() })
        .eq("commerce_id", commerce.id);
      if (billingUpdateError) throw billingUpdateError;
    }

    return jsonResponse({ ok: true });
  } catch (error) {
    console.error(error);
    return jsonResponse({ error: (error as Error).message }, 500);
  }
});
