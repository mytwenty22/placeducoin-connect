import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.4.0";
import {
  type BannerTierKey,
  bannerSlotAvailable,
  bannerWindowFromNow,
  sessionUsedBienvenue9,
} from "../_shared/stripe-prices.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", {
  apiVersion: "2024-12-18.acacia",
});
const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";

const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

// Une écriture en échec doit faire échouer le webhook (500) pour que Stripe renvoie l'événement,
// sinon la base reste désynchronisée sans que personne ne le voie.
async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

// Abonnement en règle : le service reste actif. "past_due" aussi, le temps des relances de
// paiement de Stripe ; la suite (annulation ou "unpaid") arrive par un nouvel événement.
const ACTIVE_STATUSES = new Set<Stripe.Subscription.Status>(["active", "trialing", "past_due"]);
const ENDED_STATUSES = new Set<Stripe.Subscription.Status>([
  "canceled",
  "unpaid",
  "incomplete_expired",
  "paused",
]);

// Emplacement pris entre l'ouverture de la session et le paiement (deux commerçants en même
// temps) : on n'accorde pas l'emplacement, on rembourse et on arrête l'abonnement.
async function refundUnavailableBanner(session: Stripe.Checkout.Session) {
  if (typeof session.subscription === "string") {
    const subscription = await stripe.subscriptions.retrieve(session.subscription, {
      expand: ["latest_invoice"],
    });
    const invoice = subscription.latest_invoice as Stripe.Invoice | null;
    if (invoice && invoice.amount_paid > 0 && typeof invoice.payment_intent === "string") {
      await stripe.refunds.create({ payment_intent: invoice.payment_intent });
    }
    if (!ENDED_STATUSES.has(subscription.status)) {
      await stripe.subscriptions.cancel(subscription.id);
    }
  } else if (typeof session.payment_intent === "string") {
    await stripe.refunds.create({ payment_intent: session.payment_intent });
  }
  console.warn(
    `Bannière refusée (emplacement pris entre-temps), paiement remboursé : session ${session.id}`,
  );
}

async function activateBanner(session: Stripe.Checkout.Session, metadata: Stripe.Metadata) {
  const commerceId = metadata.commerce_id;
  const position = metadata.position as "top" | "bottom";
  const tier = metadata.tier as BannerTierKey;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;

  // Événement rejoué : l'abonnement a déjà sa bannière.
  if (subscriptionId) {
    const existing = await must(
      admin
        .from("banner_subscriptions")
        .select("banner_id")
        .eq("stripe_subscription_id", subscriptionId)
        .maybeSingle(),
    );
    if (existing) return;
  }

  const { start, end } = bannerWindowFromNow(tier);
  const available = await bannerSlotAvailable(admin, {
    departmentCode: metadata.department_code,
    position,
    tier,
    start,
    end,
    commerceId,
  });
  if (!available) {
    await refundUnavailableBanner(session);
    return;
  }

  // Test : remplace un Test actif du même commerce sur cette position (pas de doublon).
  if (tier === "test") {
    await must(
      admin
        .from("banners")
        .delete()
        .eq("commerce_id", commerceId)
        .eq("position", position)
        .eq("tier", "test")
        .eq("active", true),
    );
  }

  const banner = await must(
    admin
      .from("banners")
      .insert({
        city_slug: metadata.city_slug,
        image_url: metadata.image_url,
        target_url: metadata.target_url,
        position,
        active: true,
        commerce_id: commerceId,
        tier,
        recurring: !!subscriptionId,
        starts_at: start.toISOString(),
        // Abonnement : pas de date de fin, la bannière court jusqu'à l'arrêt de l'abonnement.
        expires_at: end ? end.toISOString() : null,
        ...(metadata.department_code ? { target_departments: [metadata.department_code] } : {}),
      })
      .select("id")
      .single(),
  );

  if (subscriptionId) {
    await must(
      admin.from("banner_subscriptions").insert({
        banner_id: banner.id,
        commerce_id: commerceId,
        stripe_subscription_id: subscriptionId,
      }),
    );
  }
}

async function activateFromSession(session: Stripe.Checkout.Session) {
  // Moyen de paiement différé (SEPA…) : la session est "completed" avant l'encaissement, on attend
  // alors checkout.session.async_payment_succeeded.
  if (session.payment_status === "unpaid") return;

  const metadata = session.metadata ?? {};
  const commerceId = metadata.commerce_id;
  if (!commerceId) return;

  if (metadata.type === "site_pro") {
    await must(admin.from("commerces").update({ site_actif: true }).eq("id", commerceId));
    // Identifiants Stripe : table privée commerce_billing, jamais dans commerces (lecture publique).
    await must(
      admin.from("commerce_billing").upsert({
        commerce_id: commerceId,
        stripe_customer_id: (session.customer as string) ?? null,
        stripe_subscription_id: (session.subscription as string) ?? null,
        updated_at: new Date().toISOString(),
      }),
    );
    // BIENVENUE9 utilisé : noté une fois pour toutes (première date conservée), le code n'est
    // plus accepté ensuite pour ce commerce et le bandeau de l'Espace Pro disparaît. Le 2e mois
    // repasse à 19 € sur le même abonnement : invoice.paid garde le Site Pro actif.
    if (await sessionUsedBienvenue9(stripe, session)) {
      await must(
        admin
          .from("commerce_billing")
          .update({ bienvenue9_used_at: new Date().toISOString() })
          .eq("commerce_id", commerceId)
          .is("bienvenue9_used_at", null),
      );
    }
    return;
  }

  if (metadata.type === "boost") {
    await must(
      admin
        .from("commerces")
        .update({
          boost_actif: true,
          boost_expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        })
        .eq("id", commerceId),
    );
    return;
  }

  if (metadata.type === "banner") {
    await activateBanner(session, metadata);
  }
}

// --- Abonnements Site Pro ---------------------------------------------------------------------

async function commercesOfSubscription(subscriptionId: string) {
  const billing = await must(
    admin
      .from("commerce_billing")
      .select("commerce_id")
      .eq("stripe_subscription_id", subscriptionId),
  );
  return (billing ?? []).map((b) => b.commerce_id as string);
}

async function deactivateSiteSubscription(subscriptionId: string) {
  // Seuls les commerces rattachés à cet abonnement : un Site Pro activé sans Stripe (offert) ou
  // déjà passé sur un nouvel abonnement n'est pas touché.
  const commerceIds = await commercesOfSubscription(subscriptionId);
  if (commerceIds.length === 0) return;
  await must(admin.from("commerces").update({ site_actif: false }).in("id", commerceIds));
  await must(
    admin
      .from("commerce_billing")
      .update({ stripe_subscription_id: null, updated_at: new Date().toISOString() })
      .in("commerce_id", commerceIds),
  );
}

async function reactivateSiteSubscription(subscription: Stripe.Subscription) {
  const commerceIds = await commercesOfSubscription(subscription.id);
  // Repli sur les métadonnées posées à la création (subscription_data.metadata) si la ligne de
  // facturation a été perdue ou effacée, sans écraser un autre abonnement rattaché au commerce.
  const fallbackId =
    subscription.metadata?.type === "site_pro" ? subscription.metadata.commerce_id : undefined;
  if (commerceIds.length === 0 && fallbackId) {
    const billing = await must(
      admin
        .from("commerce_billing")
        .select("stripe_subscription_id")
        .eq("commerce_id", fallbackId)
        .maybeSingle(),
    );
    if (!billing?.stripe_subscription_id) commerceIds.push(fallbackId);
  }
  if (commerceIds.length === 0) return;
  await must(admin.from("commerces").update({ site_actif: true }).in("id", commerceIds));
  await must(
    admin.from("commerce_billing").upsert(
      commerceIds.map((id) => ({
        commerce_id: id,
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        updated_at: new Date().toISOString(),
      })),
    ),
  );
}

// --- Abonnements bannière (Standard 99 €/mois, Sponsor Exclusif 249 €/mois) --------------------

async function bannerOfSubscription(subscriptionId: string) {
  const row = await must(
    admin
      .from("banner_subscriptions")
      .select("banner_id")
      .eq("stripe_subscription_id", subscriptionId)
      .maybeSingle(),
  );
  return (row?.banner_id as string | undefined) ?? null;
}

// Arrêt de l'abonnement : la bannière disparaît et l'emplacement (exclusif compris) redevient
// disponible pour les autres commerçants.
async function endBannerSubscription(subscriptionId: string) {
  const bannerId = await bannerOfSubscription(subscriptionId);
  if (!bannerId) return;
  await must(
    admin
      .from("banners")
      .update({ active: false, expires_at: new Date().toISOString() })
      .eq("id", bannerId),
  );
}

// Abonnement en cours : diffusion sans date de fin ; résiliation programmée en fin de période →
// la bannière reste visible (et l'exclusivité verrouillée) jusqu'à cette date.
async function syncBannerSubscription(subscription: Stripe.Subscription) {
  const bannerId = await bannerOfSubscription(subscription.id);
  if (!bannerId) return; // checkout.session.completed crée la bannière.
  const expiresAt = subscription.cancel_at_period_end
    ? new Date(subscription.current_period_end * 1000).toISOString()
    : null;
  await must(
    admin.from("banners").update({ active: true, expires_at: expiresAt }).eq("id", bannerId),
  );
}

// ------------------------------------------------------------------------------------------------

async function endSubscription(subscriptionId: string) {
  await deactivateSiteSubscription(subscriptionId);
  await endBannerSubscription(subscriptionId);
}

// Remboursement intégral : l'avantage payé est retiré sur-le-champ. Abonnement (Site Pro ou
// bannière) : arrêté immédiatement chez Stripe (plus de prélèvement) et coupé ici -- la perte du
// Site Pro expire aussi ses promos en ligne (trigger expire_promos_on_site_pro_loss). Option
// Vedette : désactivée. Un remboursement partiel (geste commercial) ne coupe rien.
async function handleRefund(charge: Stripe.Charge) {
  if (!charge.refunded) {
    console.warn(`Remboursement partiel ${charge.id} : aucun avantage coupé.`);
    return;
  }

  if (typeof charge.invoice === "string") {
    const invoice = await stripe.invoices.retrieve(charge.invoice);
    if (typeof invoice.subscription !== "string") return;
    const subscription = await stripe.subscriptions.retrieve(invoice.subscription);
    if (!ENDED_STATUSES.has(subscription.status)) {
      await stripe.subscriptions.cancel(subscription.id);
    }
    await endSubscription(subscription.id);
    return;
  }

  if (typeof charge.payment_intent === "string") {
    const sessions = await stripe.checkout.sessions.list({
      payment_intent: charge.payment_intent,
      limit: 1,
    });
    const metadata = sessions.data[0]?.metadata ?? {};
    if (metadata.type === "boost" && metadata.commerce_id) {
      await must(
        admin
          .from("commerces")
          .update({ boost_actif: false, boost_expires_at: new Date().toISOString() })
          .eq("id", metadata.commerce_id),
      );
    }
  }
}

// Les événements peuvent arriver dans le désordre ou en double : on relit l'état courant de
// l'abonnement chez Stripe plutôt que de se fier à la charge utile de l'événement.
async function syncSubscription(subscriptionId: string) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (ENDED_STATUSES.has(subscription.status)) {
    await endSubscription(subscription.id);
    return;
  }
  // "incomplete" : premier paiement en cours, checkout.session.completed s'en charge.
  if (!ACTIVE_STATUSES.has(subscription.status)) return;
  if (subscription.metadata?.type === "banner") {
    await syncBannerSubscription(subscription);
  } else {
    // Résiliation programmée (cancel_at_period_end) : le statut reste "active" jusqu'à
    // l'échéance, le Site Pro aussi ; customer.subscription.deleted le coupe ensuite.
    await reactivateSiteSubscription(subscription);
  }
}

Deno.serve(async (req) => {
  const signature = req.headers.get("stripe-signature");
  const body = await req.text();

  let event: Stripe.Event;
  try {
    if (!signature) throw new Error("Signature manquante.");
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
  } catch (error) {
    console.error("Signature Stripe invalide:", (error as Error).message);
    return new Response(`Webhook signature invalide: ${(error as Error).message}`, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await activateFromSession(event.data.object as Stripe.Checkout.Session);
        break;
      case "customer.subscription.updated":
        await syncSubscription((event.data.object as Stripe.Subscription).id);
        break;
      case "customer.subscription.deleted":
        await endSubscription((event.data.object as Stripe.Subscription).id);
        break;
      case "invoice.paid": {
        // Renouvellement mensuel (ou régularisation d'un impayé) : confirme le service.
        // L'événement arrive dans la version d'API de l'endpoint Stripe (où `subscription` a
        // quitté la facture) : on relit la facture dans la version du SDK ci-dessus.
        const invoice = await stripe.invoices.retrieve((event.data.object as { id: string }).id);
        if (typeof invoice.subscription === "string") await syncSubscription(invoice.subscription);
        break;
      }
      case "charge.refunded": {
        // Même raison : `invoice` n'est plus sur le paiement dans les versions récentes.
        const charge = await stripe.charges.retrieve((event.data.object as { id: string }).id);
        await handleRefund(charge);
        break;
      }
      default:
        break;
    }
  } catch (error) {
    console.error(`Erreur de traitement du webhook Stripe (${event.type}):`, error);
    return new Response("Erreur interne.", { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  });
});
