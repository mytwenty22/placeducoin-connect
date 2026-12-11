import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Session } from "@supabase/supabase-js";
import {
  Store,
  Zap,
  CreditCard,
  Check,
  Rocket,
  Trash2,
  Pencil,
  Image as ImageIcon,
  Loader2,
  X,
  CalendarDays,
  Video,
  FlaskConical,
  LogOut,
  Package,
  Upload,
  Download,
  BarChart3,
  CheckCircle2,
  Megaphone,
  Ban,
  Lock,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { EmailPasswordLogin } from "@/components/EmailPasswordLogin";
import { SponsorBanner } from "@/components/SponsorBanner";
import { Bienvenue9Banner } from "@/components/Bienvenue9Banner";
import { OfferCard } from "@/components/OfferCard";
import { ConversionStats } from "@/components/ConversionStats";
import { RoiStats, RoiSummaryCard } from "@/components/RoiStats";
import { CouponPinCard } from "@/components/CouponPinCard";
import { MarketplaceCityCard } from "@/components/MarketplaceCityCard";
import { PosterButton } from "@/components/PosterButton";
import { ProQuickGuide } from "@/components/ProQuickGuide";
import { ShopLocationField } from "@/components/ShopLocationField";
import { LocalityFields } from "@/components/LocalityFields";
import {
  functionErrorMessage,
  resolveLocality,
  validateLocality,
  type LocalityValue,
} from "@/lib/locality";
import { geocodeAddress } from "@/lib/geocode";
import { supabase } from "@/lib/supabase";
import { addNotification } from "@/lib/notifications-store";
import { slugify } from "@/lib/slugify";
import {
  CSV_TEMPLATE,
  CsvImportError,
  decodeCsvBytes,
  MAX_CSV_BYTES,
  parseProductsCsv,
} from "@/lib/csv";
import { CATEGORIES, type CategoryKey, type CommerceListing } from "@/lib/placeducoin-data";
import type { Horaire } from "@/lib/horaires";
import { cleanPrestations, type Prestation } from "@/lib/prestations";
import { Switch } from "@/components/ui/switch";
import { SITE_THEMES, THEME_KEYS, getSiteTheme, type ThemeVisuel } from "@/lib/site-theme";
import { isBoostActive } from "@/lib/boost";
import {
  canCompanyPay,
  hasAssociationIdentifier,
  resolveIdentity,
  VERIFICATION_LABELS,
  type EntityIdentity,
} from "@/lib/entity-id";
import {
  EntityIdentityForm,
  IdentifierFields,
  type IdentifierInput,
} from "@/components/EntityIdentityForm";
import { notifyCommerceUpdated } from "@/hooks/use-commerce-refresh";
import { ProTermsCheckbox } from "@/components/legal/TermsCheckbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PRO_TERMS_VERSION, recordLegalAcceptance } from "@/lib/legal";
import { isPlaceholderPhone, publicPhone } from "@/lib/phone";

type AccountType = "pro" | "association";

const ENTITY_TYPE_BY_ACCOUNT = { pro: "company", association: "association" } as const;

// `?ecran=options` : ouvre l'onglet Visibilité sur l'offre Site Pro 19 €/mois (bouton "Passer au
// Pro" des fiches gratuites).
type ProSearch = { ecran?: "options" };

export const Route = createFileRoute("/pro")({
  validateSearch: (search: Record<string, unknown>): ProSearch =>
    search["ecran"] === "options" ? { ecran: "options" } : {},
  head: () => ({
    meta: [
      { title: "Espace Pro Commerçant — SpotLocal" },
      {
        name: "description",
        content:
          "Gérez votre fiche, publiez une promo flash en 30 secondes et boostez votre visibilité locale.",
      },
      { property: "og:title", content: "Espace Pro Commerçant — SpotLocal" },
      {
        property: "og:description",
        content: "Profil, promos flash et options de visibilité pour les commerçants.",
      },
    ],
  }),
  component: ProSpace,
});

type Profile = { role: "mairie" | "pro" | "association" | "admin" } & EntityIdentity;
type Ville = { id: string; nom: string; slug?: string };
type Commerce = {
  id: string;
  /** Fiche suspendue par un admin : masquée du site public, publication d'offres bloquée. */
  suspended_at?: string | null;
  suspension_reason?: string | null;
  slug: string;
  nom: string;
  trade: string;
  category: CategoryKey;
  ville_id: string;
  quartier_id: string | null;
  adresse: string | null;
  code_postal: string | null;
  latitude: number | null;
  longitude: number | null;
  telephone: string | null;
  photo_url: string | null;
  logo_url: string | null;
  description: string | null;
  horaires: Horaire[];
  prestations: Prestation[];
  prestations_visibles: boolean;
  instagram: string | null;
  galerie_urls: string[];
  video_url: string | null;
  theme_visuel: ThemeVisuel;
  site_actif: boolean;
  boost_actif: boolean;
  boost_expires_at: string | null;
};
type Promo = {
  id: string;
  titre: string;
  kind: "promo" | "arrivage" | "evenement";
  description: string | null;
  photo_url: string | null;
  prix_avant: number | null;
  prix_maintenant: number | null;
  valide_jusqu_a: string;
};
type Produit = {
  id: string;
  nom: string;
  prix: number | null;
  description: string | null;
  photo_url: string | null;
};

function ProSpace() {
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthChecked(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (!authChecked) {
    return (
      <PageShell>
        <p className="text-sm text-muted-foreground">Chargement…</p>
      </PageShell>
    );
  }

  if (!session) {
    return (
      <PageShell>
        <ProAuthGate />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <ProDashboard userId={session.user.id} />
    </PageShell>
  );
}

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <div className="mx-auto max-w-lg px-4 pb-24 pt-6">{children}</div>
    </div>
  );
}

const DEMO_PRO_EMAIL = "preview-test@placeducoin.fr";
const DEMO_PRO_PASSWORD = "TestPro12345!";

function ProAuthGate() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [demoLoading, setDemoLoading] = useState(false);

  return (
    <div className="space-y-3">
      {mode === "login" ? (
        <EmailPasswordLogin
          heading="Connexion Pro"
          icon={<Store className="h-5 w-5 text-navy" />}
          accentClass="focus:border-navy"
          buttonClass="bg-primary text-primary-foreground"
          showForgotPassword
        />
      ) : (
        <ProSignupForm />
      )}
      <button
        type="button"
        onClick={() => setMode((m) => (m === "login" ? "signup" : "login"))}
        className="w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        {mode === "login"
          ? "Pas encore de compte ? Créer un compte Pro"
          : "Déjà un compte ? Se connecter"}
      </button>

      {import.meta.env.DEV ? (
        <button
          type="button"
          disabled={demoLoading}
          onClick={async () => {
            setDemoLoading(true);
            const { error } = await supabase.auth.signInWithPassword({
              email: DEMO_PRO_EMAIL,
              password: DEMO_PRO_PASSWORD,
            });
            setDemoLoading(false);
            if (error) toast.error(error.message);
          }}
          className="mx-auto block w-full rounded-xl border border-dashed border-navy/40 py-2.5 text-xs font-semibold text-navy hover:bg-secondary disabled:opacity-60"
        >
          {demoLoading ? "Connexion…" : "Connexion Demo Pro (dev uniquement)"}
        </button>
      ) : null}
    </div>
  );
}

// Acceptation des CGU/CGV Espace Pro à l'inscription : sans session à ce stade (confirmation par
// e-mail), elle voyage dans les métadonnées d'inscription et le trigger
// on_auth_user_created_legal_acceptance la copie dans le journal legal_acceptances (art. 21 des CGV).
function proTermsAcceptance() {
  return {
    pro_terms_accepted_at: new Date().toISOString(),
    pro_terms_version: PRO_TERMS_VERSION,
  };
}

function ProSignupForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("pro");
  const [identifier, setIdentifier] = useState<IdentifierInput>({ identifier: "", pending: false });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);

  return (
    <form
      className="surface-card mx-auto max-w-sm space-y-4 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!termsAccepted) {
          toast.error("Vous devez accepter les CGU/CGV Espace Pro pour créer votre compte.");
          return;
        }
        const resolved = resolveIdentity(ENTITY_TYPE_BY_ACCOUNT[accountType], identifier, {
          allowPending: true,
        });
        if (!resolved.ok) {
          toast.error(resolved.error);
          return;
        }
        setLoading(true);
        // Type de compte et identifiant voyagent aussi dans les métadonnées du compte : si la
        // confirmation par e-mail est active, il n'y a pas encore de session ici et le profil
        // sera créé à la première connexion (ensureProfileMutation) à partir de ces métadonnées.
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { account_type: accountType, ...resolved.patch, ...proTermsAcceptance() },
          },
        });
        if (error) {
          toast.error(error.message);
          setLoading(false);
          return;
        }
        if (data.session && data.user) {
          const { error: profileError } = await supabase
            .from("profiles")
            .upsert(
              { id: data.user.id, role: accountType, ...resolved.patch },
              { onConflict: "id" },
            );
          if (profileError) toast.error(profileError.message);
        } else {
          toast.success("Compte créé — vérifiez votre boîte mail pour confirmer votre adresse.");
        }
        setLoading(false);
      }}
    >
      <div className="flex items-center gap-2">
        <Store className="h-5 w-5 text-navy" />
        <h1 className="font-display text-lg font-extrabold text-foreground">
          Créer un compte {accountType === "association" ? "Association" : "Pro"}
        </h1>
      </div>

      <div className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Type de compte
        </span>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(
            [
              { key: "pro" as const, label: "Entreprise" },
              { key: "association" as const, label: "Association / Organisme à but non lucratif" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setAccountType(t.key);
                setIdentifier({ identifier: "", pending: false });
              }}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                accountType === t.key
                  ? "border-transparent bg-navy text-primary-foreground"
                  : "border-input bg-card text-foreground hover:bg-secondary"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {accountType === "association"
            ? "Gratuit et illimité : fiche et événements publiés sans frais dès votre N° RNA renseigné. Sponsoring facultatif."
            : "Fiche gratuite. Un N° SIRET valide sera demandé pour les formules payantes (mise en avant, haut de page)."}
        </p>
      </div>

      <IdentifierFields
        entityType={ENTITY_TYPE_BY_ACCOUNT[accountType]}
        value={identifier}
        onChange={setIdentifier}
        allowPending
      />

      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Email
        </span>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm outline-none focus:border-navy"
        />
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Mot de passe
        </span>
        <input
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm outline-none focus:border-navy"
        />
      </label>
      <ProTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />
      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
      >
        {loading ? "Création…" : "Créer le compte"}
      </button>
    </form>
  );
}

type ProScreen = "profil" | "promo" | "catalogue" | "stats" | "options";

function ProDashboard({ userId }: { userId: string }) {
  const { ecran } = Route.useSearch();
  const routeNavigate = Route.useNavigate();
  const [screen, setScreen] = useState<ProScreen>(ecran ?? "profil");
  // Mise en avant de l'offre 19 €/mois, via ?ecran=options ou la pop-up du catalogue. Compteur
  // plutôt que booléen : chaque demande refait défiler jusqu'à l'offre, même onglet déjà ouvert.
  // Le paramètre est retiré de l'URL aussitôt pour qu'un rechargement ne ramène pas sur l'offre.
  const [focusSitePro, setFocusSitePro] = useState(ecran === "options" ? 1 : 0);
  useEffect(() => {
    if (ecran) void routeNavigate({ search: {}, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ["profile", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(
          "role, entity_type, siret, rna, immatriculation_en_cours, verification_status, legal_name",
        )
        .eq("id", userId)
        .maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
  });

  const attemptedProfileCreateRef = useRef(false);
  const ensureProfileMutation = useMutation({
    mutationFn: async () => {
      // Reprend le type de compte et l'identifiant choisis à l'inscription (cas où la
      // confirmation e-mail a empêché de créer le profil à ce moment-là). Une saisie invalide ou
      // absente retombe sur un compte entreprise sans identifiant, comme avant.
      const { data: userData } = await supabase.auth.getUser();
      const meta = (userData.user?.user_metadata ?? {}) as Record<string, unknown>;
      const role: AccountType = meta["account_type"] === "association" ? "association" : "pro";
      const resolved = resolveIdentity(
        ENTITY_TYPE_BY_ACCOUNT[role],
        {
          identifier: String(meta["siret"] ?? meta["rna"] ?? ""),
          pending: meta["immatriculation_en_cours"] === true,
        },
        { allowPending: true },
      );
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: userId, role, ...(resolved.ok ? resolved.patch : {}) }, { onConflict: "id" });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["profile", userId] }),
  });

  useEffect(() => {
    if (
      profileQuery.isSuccess &&
      profileQuery.data === null &&
      !attemptedProfileCreateRef.current
    ) {
      attemptedProfileCreateRef.current = true;
      ensureProfileMutation.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileQuery.isSuccess, profileQuery.data]);

  // Vérification automatique auprès de l'annuaire des entreprises dès qu'un identifiant est
  // "à vérifier" (inscription, saisie dans le profil). Une seule tentative par identifiant et par
  // visite : si l'annuaire est indisponible, le statut reste "à vérifier" et sera retenté plus tard.
  const verifiedIdentifierRef = useRef<string | null>(null);
  const pendingIdentifier =
    profileQuery.data?.verification_status === "a_verifier"
      ? (profileQuery.data.siret ?? profileQuery.data.rna)
      : null;
  useEffect(() => {
    if (!pendingIdentifier || verifiedIdentifierRef.current === pendingIdentifier) return;
    verifiedIdentifierRef.current = pendingIdentifier;
    void supabase.functions.invoke("verify-identity").then(({ data }) => {
      if (data?.status && data.status !== "a_verifier") {
        void queryClient.invalidateQueries({ queryKey: ["profile", userId] });
      }
    });
  }, [pendingIdentifier, queryClient, userId]);

  const commerceQuery = useQuery({
    queryKey: ["commerce", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("commerces")
        .select(
          "id, slug, nom, trade, category, ville_id, quartier_id, adresse, code_postal, latitude, longitude, telephone, photo_url, logo_url, description, horaires, prestations, prestations_visibles, instagram, galerie_urls, video_url, theme_visuel, site_actif, boost_actif, boost_expires_at, suspended_at, suspension_reason",
        )
        .eq("owner_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data as Commerce | null;
    },
    enabled: profileQuery.data?.role === "pro" || profileQuery.data?.role === "association",
  });

  // Site Pro offert à vie, sans Stripe (liste pro_offert_emails, voir
  // 20261029120000_pro_offert_createur.sql) : pas de bouton d'abonnement ni d'annulation.
  const proOffertQuery = useQuery({
    queryKey: ["pro-offert", userId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("mon_pro_offert");
      if (error) throw error;
      return data === true;
    },
  });

  // Offre de lancement BIENVENUE9 : compte autonome sans Site Pro actif, code jamais utilisé
  // (voir 20261211130000_bienvenue9_offer.sql). Revérifié par create-checkout-session.
  const bienvenue9Query = useQuery({
    queryKey: ["offre-bienvenue9", userId, commerceQuery.data?.site_actif],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("mon_offre_bienvenue9");
      if (error) throw error;
      return data === true;
    },
    enabled: !!commerceQuery.data,
  });

  const activateMutation = useMutation({
    mutationFn: async (field: "site_actif" | "boost_actif") => {
      if (!commerceQuery.data) throw new Error("Commerce introuvable.");
      const patch =
        field === "boost_actif"
          ? {
              boost_actif: true,
              boost_expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
            }
          : { site_actif: true };
      const { error } = await supabase
        .from("commerces")
        .update(patch)
        .eq("id", commerceQuery.data.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_result, field) => {
      queryClient.invalidateQueries({ queryKey: ["commerce", userId] });
      toast.success(
        field === "site_actif"
          ? "Mode démo activé — votre site sur-mesure est en ligne"
          : "Mode démo activé — votre offre est mise en avant 24h",
      );
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const cancelMutation = useMutation({
    mutationFn: async (field: "site_actif" | "boost_actif") => {
      if (!commerceQuery.data) throw new Error("Commerce introuvable.");
      if (field === "site_actif") {
        // Passe par la fonction serveur plutôt qu'un simple update : un abonnement réellement
        // payé via Stripe doit aussi être annulé côté Stripe (sinon la facturation continue en
        // arrière-plan). La fonction se rabat sur un simple flag si l'activation était gratuite
        // (mode démo, sans stripe_subscription_id).
        const { error } = await supabase.functions.invoke("cancel-subscription");
        if (error) throw new Error(error.message);
        return;
      }
      const { error } = await supabase
        .from("commerces")
        .update({ boost_actif: false, boost_expires_at: null })
        .eq("id", commerceQuery.data.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_result, field) => {
      queryClient.invalidateQueries({ queryKey: ["commerce", userId] });
      toast.success(
        field === "site_actif" ? "Abonnement Site Pro annulé." : "Option Vedette annulée.",
      );
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const checkoutMutation = useMutation({
    mutationFn: async (request: "site_pro" | "boost" | "bienvenue9") => {
      // "bienvenue9" : Site Pro avec le code BIENVENUE9 pré-appliqué (bandeau d'offre).
      const body =
        request === "bienvenue9" ? { type: "site_pro", promo: "BIENVENUE9" } : { type: request };
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body,
      });
      if (error) throw new Error(await functionErrorMessage(error));
      if (!data?.url) throw new Error("Session de paiement Stripe invalide.");
      window.location.href = data.url;
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (profileQuery.isLoading) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  if (profileQuery.isError) {
    return (
      <p className="text-sm text-foreground">
        Erreur lors du chargement du profil : {(profileQuery.error as Error).message}
      </p>
    );
  }

  if (!profileQuery.data) {
    if (ensureProfileMutation.isError) {
      return (
        <p className="text-sm text-foreground">
          Erreur lors de la création du profil Pro :{" "}
          {(ensureProfileMutation.error as Error).message}
        </p>
      );
    }
    return <p className="text-sm text-muted-foreground">Préparation de votre profil…</p>;
  }

  if (profileQuery.data.role !== "pro" && profileQuery.data.role !== "association") {
    return <p className="text-sm text-foreground">Ce compte n'a pas les droits Pro.</p>;
  }

  const accountType: AccountType = profileQuery.data.role;
  const profile = profileQuery.data;
  const refreshProfile = () => queryClient.invalidateQueries({ queryKey: ["profile", userId] });

  // Associations : l'accès gratuit et illimité (fiche + événements) s'ouvre dès qu'un RNA ou un
  // SIRET est renseigné -- y compris pour les comptes créés avant cette règle.
  if (accountType === "association" && !hasAssociationIdentifier(profile)) {
    return (
      <EntityIdentityForm
        userId={userId}
        entityType="association"
        title="Identifiez votre association"
        description="Renseignez votre N° RNA (ou SIRET) pour débloquer gratuitement votre fiche et la publication illimitée d'événements."
        submitLabel="Débloquer mon accès gratuit"
        onSaved={refreshProfile}
      />
    );
  }

  if (commerceQuery.isLoading) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  if (!commerceQuery.data) {
    return (
      <CreateCommerceForm
        userId={userId}
        accountType={accountType}
        onCreated={() => commerceQuery.refetch()}
      />
    );
  }

  const commerce = commerceQuery.data;
  // Bandeau réservé aux commerçants (pas aux associations) sans Site Pro actif.
  const bienvenue9Eligible =
    accountType !== "association" && !commerce.site_actif && bienvenue9Query.data === true;

  // Fiche gratuite : l'onglet Catalogue ouvre la pop-up de mise à niveau au lieu du module.
  function navigate(next: ProScreen) {
    if (next === "catalogue" && !commerce.site_actif) {
      setUpgradeOpen(true);
      return;
    }
    setScreen(next);
  }

  return (
    <>
      <div className="flex items-center gap-3">
        {commerce.photo_url ? (
          <img
            src={commerce.photo_url}
            alt=""
            className="h-12 w-12 shrink-0 rounded-xl bg-slate-50 object-contain"
          />
        ) : null}
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-extrabold text-foreground">
            {accountType === "association" ? "Espace association" : "Espace commerçant"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{commerce.nom}</p>
        </div>
      </div>

      {commerce.suspended_at ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <p className="font-bold">Fiche suspendue par l'équipe SpotLocal</p>
          <p className="mt-0.5 text-xs">
            Elle n'apparaît plus sur le site et la publication d'offres est désactivée
            {commerce.suspension_reason ? ` (motif : ${commerce.suspension_reason})` : ""}.
            Contactez-nous à bonjour@spotlocal.fr pour la réactiver.
          </p>
        </div>
      ) : null}

      {bienvenue9Eligible && !commerce.suspended_at ? (
        <Bienvenue9Banner
          commerceId={commerce.id}
          pending={checkoutMutation.isPending}
          paymentLocked={!canCompanyPay(profile)}
          onActivate={() => checkoutMutation.mutate("bienvenue9")}
          onCompleteSiret={() => {
            setScreen("options");
            setFocusSitePro((n) => n + 1);
          }}
        />
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <StatusPill
          active={commerce.site_actif}
          label={commerce.site_actif ? "Site actif" : "Formule gratuite"}
        />
        <StatusPill
          active={isBoostActive(commerce)}
          label={isBoostActive(commerce) ? "En Vedette" : "Non sponsorisé"}
          tone="promo"
        />
      </div>

      {commerce.site_actif ? (
        <Link
          to="/site/$slug"
          params={{ slug: commerce.slug }}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-navy hover:underline"
        >
          Voir le site de {commerce.nom}
        </Link>
      ) : null}

      <div className="mt-3">
        <PosterButton commerce={commerce} />
      </div>

      <div className="mt-6">
        <MarketplaceCityCard />
      </div>

      {/* Résumé ROI, sauf sur l'onglet Statistiques qui affiche déjà le détail. */}
      {screen !== "stats" ? (
        <div className="mt-6">
          <RoiSummaryCard commerceId={commerce.id} onOpenDetails={() => setScreen("stats")} />
        </div>
      ) : null}

      <div className="mt-6">
        <ProQuickGuide
          commerce={commerce}
          isAssociation={accountType === "association"}
          onNavigate={navigate}
        />
      </div>

      <div className="mt-6">
        {screen === "profil" ? (
          <ProfileScreen
            commerce={commerce}
            userId={userId}
            accountType={accountType}
            onUpdated={() => queryClient.invalidateQueries({ queryKey: ["commerce", userId] })}
          />
        ) : null}
        {screen === "promo" ? (
          <PromoScreen
            userId={userId}
            commerce={commerce}
            boosted={isBoostActive(commerce)}
            accountType={accountType}
            onUpgrade={() => {
              setScreen("options");
              setFocusSitePro((n) => n + 1);
            }}
          />
        ) : null}
        {screen === "catalogue" && commerce.site_actif ? (
          <CatalogueScreen
            userId={userId}
            commerceId={commerce.id}
            siteActif={commerce.site_actif}
            onUpgrade={() => setUpgradeOpen(true)}
          />
        ) : null}
        {screen === "stats" ? (
          <StatsScreen commerce={commerce} onGoToProfile={() => setScreen("profil")} />
        ) : null}
        {screen === "options" ? (
          <OptionsScreen
            commerce={commerce}
            userId={userId}
            accountType={accountType}
            profile={profile}
            onProfileUpdated={refreshProfile}
            pending={activateMutation.isPending}
            cancelPending={cancelMutation.isPending}
            proOffert={proOffertQuery.data === true}
            checkoutPending={checkoutMutation.isPending}
            onActivateSite={() => activateMutation.mutate("site_actif")}
            onActivateBoost={() => activateMutation.mutate("boost_actif")}
            onCancelSite={() => cancelMutation.mutate("site_actif")}
            onCancelBoost={() => cancelMutation.mutate("boost_actif")}
            onCheckoutSite={() => checkoutMutation.mutate("site_pro")}
            onCheckoutBoost={() => checkoutMutation.mutate("boost")}
            focusSitePro={focusSitePro}
            bienvenue9Eligible={bienvenue9Eligible}
          />
        ) : null}
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {(
            [
              { key: "profil", label: "Mon Profil", icon: Store },
              {
                key: "promo",
                label: accountType === "association" ? "Événement Flash" : "Promo Flash",
                icon: Zap,
              },
              { key: "catalogue", label: "Catalogue", icon: Package },
              { key: "stats", label: "Statistiques", icon: BarChart3 },
              { key: "options", label: "Visibilité", icon: CreditCard },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => navigate(key)}
              className={`flex flex-col items-center gap-1 py-3 text-xs font-semibold transition-colors ${
                screen === key ? "text-navy" : "text-muted-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </div>
      </nav>

      <CatalogueUpgradeDialog
        open={upgradeOpen}
        showBienvenue9={bienvenue9Eligible}
        onOpenChange={setUpgradeOpen}
        onUpgrade={() => {
          setUpgradeOpen(false);
          setScreen("options");
          setFocusSitePro((n) => n + 1);
        }}
      />
    </>
  );
}

// Pop-up affichée quand une fiche gratuite tente d'ouvrir le catalogue ou d'importer un CSV : le
// catalogue est réservé au Site Pro (verrou réel côté base, voir
// 20261028100000_catalogue_site_pro_only.sql).
function CatalogueUpgradeDialog({
  open,
  onOpenChange,
  onUpgrade,
  showBienvenue9,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpgrade: () => void;
  showBienvenue9: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader className="items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary">
            <Lock className="h-6 w-6 text-navy" />
          </span>
          <DialogTitle className="font-display text-xl">Catalogue réservé au Site Pro</DialogTitle>
          <DialogDescription>
            L'import CSV et le catalogue produits complet sont inclus dans l'offre Site sur mesure à
            19 €/mois. Vos produits s'affichent alors automatiquement sur votre vitrine publique.
            {showBienvenue9 ? (
              <span className="mt-2 block font-semibold text-mairie">
                Offre de lancement : 1er mois à 9 € avec le code BIENVENUE9.
              </span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <button
            type="button"
            onClick={onUpgrade}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground"
          >
            <Rocket className="h-4 w-4" /> Passer au Site Pro
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-full rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary"
          >
            Plus tard
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StatusPill({
  active,
  label,
  tone = "mairie",
}: {
  active: boolean;
  label: string;
  tone?: "mairie" | "promo";
}) {
  const on =
    tone === "promo" ? "bg-promo text-promo-foreground" : "bg-mairie text-mairie-foreground";
  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-bold ${active ? on : "bg-secondary text-muted-foreground"}`}
    >
      {label}
    </span>
  );
}

const POSTAL_CODE_REGEX = /^\d{5}$/;

async function insertCommerceWithUniqueSlug(input: {
  owner_id: string;
  ville_id: string;
  nom: string;
  trade: string;
  category: CategoryKey;
  adresse: string;
  code_postal: string;
  quartier_id: string | null;
  telephone: string;
  latitude?: number;
  longitude?: number;
}) {
  const baseSlug = slugify(input.nom) || "commerce";
  for (let attempt = 0; attempt < 6; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
    const { error } = await supabase.from("commerces").insert({ ...input, slug });
    if (!error) return;
    if (error.code !== "23505") throw new Error(error.message);
  }
  throw new Error("Impossible de générer un identifiant unique pour ce commerce.");
}

function CreateCommerceForm({
  userId,
  accountType,
  onCreated,
}: {
  userId: string;
  accountType: AccountType;
  onCreated: () => void;
}) {
  const isAssociation = accountType === "association";
  const [nom, setNom] = useState("");
  const [trade, setTrade] = useState("");
  const [category, setCategory] = useState<CategoryKey>(
    isAssociation ? "locale" : (CATEGORIES[0]?.key ?? "bouche"),
  );
  const [adresse, setAdresse] = useState("");
  const [locality, setLocality] = useState<LocalityValue>({
    codePostal: "",
    insee: "",
    quartierId: null,
    newQuartier: null,
  });
  const [telephone, setTelephone] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const queryClient = useQueryClient();

  return (
    <form
      className="surface-card space-y-4 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!nom.trim()) {
          toast.error("Le nom est requis.");
          return;
        }
        if (!termsAccepted) {
          toast.error("Vous devez accepter les CGU/CGV Espace Pro pour créer votre fiche.");
          return;
        }
        const localityError = validateLocality(locality);
        if (localityError) {
          toast.error(localityError);
          return;
        }
        setPending(true);
        try {
          const { villeId, quartierId } = await resolveLocality(locality);
          void queryClient.invalidateQueries({ queryKey: ["quartiers"] });
          void queryClient.invalidateQueries({ queryKey: ["villes"] });
          void queryClient.invalidateQueries({ queryKey: ["own-commerce-ville"] });
          // Position GPS déduite de l'adresse pour l'activation des promos en caisse ; sans
          // résultat fiable la fiche est créée quand même, le commerçant la renseignera depuis
          // Mon Profil.
          const position = await geocodeAddress(adresse, locality.codePostal);
          await insertCommerceWithUniqueSlug({
            owner_id: userId,
            ville_id: villeId,
            nom,
            trade,
            category: isAssociation ? "locale" : category,
            adresse,
            code_postal: locality.codePostal,
            quartier_id: quartierId,
            telephone,
            ...(position ? { latitude: position.lat, longitude: position.lng } : {}),
          });
          // Preuve de l'acceptation pour cet établissement (best-effort : la fiche est déjà créée).
          await recordLegalAcceptance("cgv-pro", PRO_TERMS_VERSION).catch((termsError: Error) =>
            console.error("Enregistrement de l'acceptation des CGV:", termsError.message),
          );
          onCreated();
        } catch (error) {
          toast.error((error as Error).message);
        } finally {
          setPending(false);
        }
      }}
    >
      <h2 className="font-display text-lg font-extrabold text-foreground">
        {isAssociation ? "Créer ma fiche association" : "Créer ma fiche commerce"}
      </h2>

      <Field
        label={isAssociation ? "Nom de l'association" : "Nom de l'établissement (enseigne)"}
        value={nom}
        onChange={setNom}
        placeholder={isAssociation ? "Association des commerçants" : "Boucherie Lantoine"}
      />

      {isAssociation ? (
        <p className="rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
          Votre fiche apparaît automatiquement dans l'onglet « Vie Locale » de la Marketplace.
        </p>
      ) : (
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Catégorie principale *
          </span>
          <select
            required
            value={category}
            onChange={(e) => setCategory(e.target.value as CategoryKey)}
            className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy"
          >
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted-foreground">
            Détermine dans quel onglet votre fiche apparaît sur la Marketplace.
          </span>
        </label>
      )}

      <Field
        label={isAssociation ? "Activité (optionnel)" : "Métier (optionnel)"}
        value={trade}
        onChange={setTrade}
        placeholder={
          isAssociation
            ? "Ex : Club sportif, Comité des fêtes"
            : "Ex : Boucher, Coiffeur, Ludothèque"
        }
      />

      <Field label="Adresse" value={adresse} onChange={setAdresse} placeholder="12 rue du Marché" />
      <LocalityFields value={locality} onChange={setLocality} adresse={adresse} />
      <Field
        label="Téléphone"
        value={telephone}
        onChange={setTelephone}
        placeholder="04 50 12 34 56"
      />

      <ProTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
      >
        {pending ? "Création…" : "Créer ma fiche"}
      </button>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  textarea,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  textarea?: boolean;
}) {
  const cls =
    "mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy";
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {textarea ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cls}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cls}
        />
      )}
    </label>
  );
}

async function uploadCommerceFile(
  userId: string,
  file: File,
  prefix: string,
  bucket: "commerce-photos" | "commerce-videos" = "commerce-photos",
): Promise<string> {
  const ext = file.name.split(".").pop() ?? "jpg";
  const path = `${userId}/${prefix}-${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: true });
  if (error) throw error;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

const NOM_MAX_LENGTH = 80;

function ProfileScreen({
  commerce,
  userId,
  accountType,
  onUpdated,
}: {
  commerce: Commerce;
  userId: string;
  accountType: AccountType;
  onUpdated: () => void;
}) {
  const isAssociation = accountType === "association";
  const router = useRouter();
  const [nom, setNom] = useState(commerce.nom);
  const [trade, setTrade] = useState(commerce.trade);
  const [category, setCategory] = useState<CategoryKey>(commerce.category);
  const [savingCategory, setSavingCategory] = useState(false);
  const [adresse, setAdresse] = useState(commerce.adresse ?? "");
  const [locality, setLocality] = useState<LocalityValue>({
    codePostal: commerce.code_postal ?? "",
    insee: "",
    quartierId: commerce.quartier_id,
    newQuartier: null,
  });
  const queryClient = useQueryClient();
  // Fiche importée avec le numéro fictif : champ vide pour que le commerçant saisisse le vrai.
  const placeholderPhone = isPlaceholderPhone(commerce.telephone);
  const [telephone, setTelephone] = useState(placeholderPhone ? "" : (commerce.telephone ?? ""));
  const [photoUrl, setPhotoUrl] = useState(commerce.photo_url ?? "");
  const [logoUrl, setLogoUrl] = useState(commerce.logo_url ?? "");
  const [themeVisuel, setThemeVisuel] = useState<ThemeVisuel>(commerce.theme_visuel);
  const [description, setDescription] = useState(commerce.description ?? "");
  const [instagram, setInstagram] = useState(commerce.instagram ?? "");
  const [galerieUrls, setGalerieUrls] = useState<string[]>(commerce.galerie_urls);
  const [galerieUrlInput, setGalerieUrlInput] = useState("");
  const [videoUrl, setVideoUrl] = useState(commerce.video_url ?? "");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGalerie, setUploadingGalerie] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [pending, setPending] = useState(false);
  const [savingNom, setSavingNom] = useState(false);

  async function handleCategoryClick(key: CategoryKey) {
    if (key === category) return;
    const previous = category;
    setCategory(key);
    setSavingCategory(true);
    const { error } = await supabase
      .from("commerces")
      .update({ category: key })
      .eq("id", commerce.id);
    setSavingCategory(false);
    if (error) {
      setCategory(previous);
      toast.error(error.message);
      return;
    }
    toast.success("Catégorie mise à jour");
    onUpdated();
  }

  // La galerie est enregistrée dès chaque ajout ou retrait : une photo téléversée mais restée en
  // attente du bouton « Enregistrer » (en bas du formulaire) n'apparaissait jamais sur la vitrine.
  async function saveGalerie(next: string[]) {
    const { error } = await supabase
      .from("commerces")
      .update({ galerie_urls: next })
      .eq("id", commerce.id);
    if (error) throw new Error(error.message);
    setGalerieUrls(next);
    onUpdated();
  }

  async function addGalerieUrl() {
    const trimmed = galerieUrlInput.trim();
    if (!trimmed) return;
    try {
      await saveGalerie([...galerieUrls, trimmed]);
      setGalerieUrlInput("");
      toast.success("Photo ajoutée à la galerie");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }
  async function removeGalerieUrl(index: number) {
    try {
      await saveGalerie(galerieUrls.filter((_, i) => i !== index));
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  // Croix de la photo, du logo et de la vidéo : retrait enregistré tout de suite, comme dans la
  // galerie, sans passer par « Enregistrer ».
  async function removeMedia(
    column: "photo_url" | "logo_url" | "video_url",
    clear: () => void,
    label: string,
  ) {
    const { error } = await supabase
      .from("commerces")
      .update({ [column]: null })
      .eq("id", commerce.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    clear();
    toast.success(`${label} supprimé(e)`);
    onUpdated();
  }

  async function handleGalerieFilesChange(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setUploadingGalerie(true);
    try {
      const urls = await Promise.all(
        files.map((file) => uploadCommerceFile(userId, file, "galerie")),
      );
      await saveGalerie([...galerieUrls, ...urls]);
      toast.success(`${urls.length} photo(s) ajoutée(s) à la galerie`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingGalerie(false);
    }
  }

  async function handlePhotoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      setPhotoUrl(await uploadCommerceFile(userId, file, "photo"));
      toast.success("Photo téléversée");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleLogoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingLogo(true);
    try {
      setLogoUrl(await uploadCommerceFile(userId, file, "logo"));
      toast.success("Logo téléversé");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleVideoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) {
      toast.error("La vidéo dépasse la limite de 100 Mo.");
      return;
    }
    setUploadingVideo(true);
    try {
      setVideoUrl(await uploadCommerceFile(userId, file, "video", "commerce-videos"));
      toast.success("Vidéo téléversée");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingVideo(false);
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={async () => {
          await supabase.auth.signOut();
          router.navigate({ to: "/" });
        }}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground hover:bg-secondary"
      >
        <LogOut className="h-4 w-4" /> Se déconnecter
      </button>

      {commerce.site_actif ? (
        <Link
          to="/site/$slug"
          params={{ slug: commerce.slug }}
          className="block rounded-xl bg-mairie/10 px-4 py-3 text-sm font-semibold text-mairie hover:underline"
        >
          Votre site sur-mesure « {commerce.nom} » est en ligne
        </Link>
      ) : null}

      {/* Nom affiché (enseigne) : enregistré seul, pour qu'une faute de frappe se corrige sans
          dépendre de l'adresse ou de la commune du formulaire complet. L'adresse /site/<slug>
          ne change pas, les QR codes déjà imprimés restent valables. */}
      <form
        className="surface-card space-y-3 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const next = nom.trim().replace(/\s+/g, " ");
          if (!next) {
            toast.error("Le nom de l'établissement ne peut pas être vide.");
            return;
          }
          setSavingNom(true);
          // .select() : sans ligne renvoyée, la base a refusé la modification sans erreur (RLS),
          // il ne faut pas afficher « mis à jour ».
          const { data: saved, error } = await supabase
            .from("commerces")
            .update({ nom: next })
            .eq("id", commerce.id)
            .select("nom")
            .maybeSingle();
          setSavingNom(false);
          if (error || !saved) {
            toast.error(error?.message ?? "Le nom n'a pas pu être enregistré. Réessayez.");
            return;
          }
          setNom(saved.nom);
          queryClient.setQueryData<Commerce | null>(["commerce", userId], (prev) =>
            prev ? { ...prev, nom: saved.nom } : prev,
          );
          toast.success("Nom de l'établissement mis à jour");
          onUpdated();
          // Pages publiques déjà chargées dans cet onglet (Site Pro, fiche, marketplace) et dans
          // les autres onglets ouverts : rechargées avec le nouveau nom.
          void router.invalidate();
          void queryClient.invalidateQueries();
          notifyCommerceUpdated(commerce.slug);
        }}
      >
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {isAssociation ? "Nom de l'association" : "Nom de l'établissement (enseigne)"}
          </span>
          <input
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            maxLength={NOM_MAX_LENGTH}
            placeholder={isAssociation ? "Association des commerçants" : "Boucherie Lantoine"}
            className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Affiché sur votre fiche, votre Site Pro et la marketplace. L'adresse de votre site ne
          change pas.
        </p>
        <button
          type="submit"
          disabled={savingNom || nom.trim().replace(/\s+/g, " ") === commerce.nom}
          className="w-full rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground hover:bg-navy-soft disabled:opacity-60"
        >
          {savingNom ? "Enregistrement…" : "Enregistrer le nom"}
        </button>
      </form>

      <form
        className="surface-card space-y-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const localityError = validateLocality(locality);
          if (localityError) {
            toast.error(localityError);
            return;
          }
          setPending(true);
          let resolved: { villeId: string; quartierId: string | null };
          try {
            resolved = await resolveLocality(locality);
          } catch (localityFailure) {
            setPending(false);
            toast.error((localityFailure as Error).message);
            return;
          }
          if (locality.newQuartier !== null) {
            setLocality((prev) => ({
              ...prev,
              quartierId: resolved.quartierId,
              newQuartier: null,
            }));
          }
          void queryClient.invalidateQueries({ queryKey: ["quartiers"] });
          void queryClient.invalidateQueries({ queryKey: ["villes"] });
          void queryClient.invalidateQueries({ queryKey: ["own-commerce-ville"] });
          const { error } = await supabase
            .from("commerces")
            .update({
              // Le nom a son propre encadré (en haut de l'écran) : pas réécrit ici.
              trade,
              ville_id: resolved.villeId,
              quartier_id: resolved.quartierId,
              adresse,
              code_postal: locality.codePostal,
              // Laissé vide sur une fiche importée : on garde le numéro fictif (toujours masqué),
              // qui permet de repérer depuis /admin les fiches encore sans vrai numéro.
              telephone: placeholderPhone && !telephone.trim() ? commerce.telephone : telephone,
              photo_url: photoUrl || null,
              logo_url: logoUrl || null,
              description: description || null,
              instagram: instagram || null,
              video_url: videoUrl || null,
              theme_visuel: themeVisuel,
            })
            .eq("id", commerce.id);
          setPending(false);
          if (error) {
            toast.error(error.message);
            return;
          }
          toast.success("Profil mis à jour");
          onUpdated();
        }}
      >
        <h2 className="font-display text-lg font-extrabold text-foreground">Mon profil</h2>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Photo du commerce
          </span>
          {photoUrl ? (
            <div className="relative mt-2">
              <img
                src={photoUrl}
                alt=""
                className="h-32 w-full rounded-xl bg-slate-50 object-contain"
              />
              <button
                type="button"
                aria-label="Supprimer la photo du commerce"
                onClick={() => removeMedia("photo_url", () => setPhotoUrl(""), "Photo")}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <ImageIcon className="h-4 w-4" />
              {uploadingPhoto ? "Envoi…" : "Téléverser"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingPhoto}
                onChange={handlePhotoFileChange}
              />
            </label>
            <span className="text-xs text-muted-foreground">ou</span>
            <input
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="https://…"
              className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
            />
          </div>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Galerie photos
          </span>
          {galerieUrls.length > 0 ? (
            <div className="mt-2 grid grid-cols-3 gap-2">
              {galerieUrls.map((url, i) => (
                <div key={i} className="relative">
                  <img
                    src={url}
                    alt=""
                    className="aspect-square w-full rounded-lg bg-slate-50 object-contain"
                  />
                  <button
                    type="button"
                    aria-label="Retirer cette photo"
                    onClick={() => removeGalerieUrl(i)}
                    className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <ImageIcon className="h-4 w-4" />
              {uploadingGalerie ? "Envoi…" : "Ajouter des photos"}
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={uploadingGalerie}
                onChange={handleGalerieFilesChange}
              />
            </label>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              value={galerieUrlInput}
              onChange={(e) => setGalerieUrlInput(e.target.value)}
              placeholder="ou coller une URL de photo…"
              className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
            />
            <button
              type="button"
              onClick={addGalerieUrl}
              className="shrink-0 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              Ajouter
            </button>
          </div>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Vidéo de présentation
          </span>
          {videoUrl ? (
            <div className="relative mt-2">
              <video src={videoUrl} controls className="w-full rounded-xl" />
              <button
                type="button"
                aria-label="Supprimer la vidéo"
                onClick={() => removeMedia("video_url", () => setVideoUrl(""), "Vidéo")}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <Video className="h-4 w-4" />
              {uploadingVideo ? "Envoi…" : "Téléverser une vidéo"}
              <input
                type="file"
                accept="video/*"
                className="hidden"
                disabled={uploadingVideo}
                onChange={handleVideoFileChange}
              />
            </label>
            <span className="text-xs text-muted-foreground">ou</span>
            <input
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://…"
              className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
            />
          </div>
          <span className="mt-1 block text-xs text-muted-foreground">Taille max. 100 Mo.</span>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Logo
          </span>
          {logoUrl ? (
            <div className="relative mt-2 h-16 w-16">
              <img
                src={logoUrl}
                alt=""
                className="h-16 w-16 rounded-full bg-slate-50 object-contain"
              />
              <button
                type="button"
                aria-label="Supprimer le logo"
                onClick={() => removeMedia("logo_url", () => setLogoUrl(""), "Logo")}
                className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <ImageIcon className="h-4 w-4" />
              {uploadingLogo ? "Envoi…" : "Téléverser"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingLogo}
                onChange={handleLogoFileChange}
              />
            </label>
            <span className="text-xs text-muted-foreground">ou</span>
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://…"
              className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
            />
          </div>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Couleurs de la fiche
          </span>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {THEME_KEYS.map((key) => {
              const t = SITE_THEMES[key];
              const selected = themeVisuel === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setThemeVisuel(key)}
                  className={`overflow-hidden rounded-xl border text-left transition-shadow ${
                    selected ? "border-navy ring-2 ring-navy" : "border-input hover:shadow-card"
                  }`}
                >
                  <span className="block h-10" style={{ backgroundImage: t.band }} />
                  <span className="flex items-center gap-2 bg-card px-3 py-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: t.palette.accent }}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                      {t.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {t.isDark ? "Sombre" : "Clair"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <span className="mt-1 block text-xs text-muted-foreground">
            {commerce.site_actif
              ? "Appliquées à toute votre fiche et à votre Site Pro (fond, blocs, boutons)."
              : "Appliquées à l'en-tête et aux prix de votre fiche. Avec le Site Pro, elles habillent tout votre site."}
          </span>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Aperçu du site
          </span>
          <div className="mt-2 overflow-hidden rounded-xl border border-border">
            <div
              className="px-4 py-6 text-center text-white"
              style={{ backgroundImage: getSiteTheme(themeVisuel).band }}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt=""
                  className="mx-auto h-10 w-10 rounded-full bg-white object-contain"
                />
              ) : (
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-current/10 text-sm font-black">
                  {nom.charAt(0).toUpperCase() || "?"}
                </div>
              )}
              <p className="mt-2 font-display text-sm font-extrabold">{nom || "Nom du commerce"}</p>
              <p className="text-xs opacity-80">{trade || "Métier"}</p>
            </div>
          </div>
        </div>

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Aperçu de la carte Marketplace
          </span>
          <div className="mt-2 max-w-xs pointer-events-none">
            <OfferCard
              commerce={{
                id: commerce.id,
                slug: commerce.slug,
                shop: nom || "Nom du commerce",
                trade: trade || "Métier",
                category,
                city: "",
                distanceKm: 0,
                address: adresse,
                phone: publicPhone(telephone),
                sponsored: isBoostActive(commerce),
                premium: commerce.site_actif,
                ...(photoUrl ? { photoUrl } : {}),
                ...(logoUrl ? { logoUrl } : {}),
                horaires: commerce.horaires,
                themeVisuel,
                ...(description ? { description } : {}),
                promos: [],
              }}
            />
          </div>
          <span className="mt-1 block text-xs text-muted-foreground">
            Rendu exact de votre fiche telle qu'elle apparaîtra sur la Marketplace.
          </span>
        </div>

        {isAssociation ? null : (
          <div className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Catégorie sur le site
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  disabled={savingCategory}
                  onClick={() => handleCategoryClick(c.key)}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60 ${
                    category === c.key
                      ? "border-transparent bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <Field label={isAssociation ? "Activité" : "Métier"} value={trade} onChange={setTrade} />
        <Field
          label="Présentation"
          value={description}
          onChange={setDescription}
          placeholder="Quelques phrases pour présenter votre commerce…"
          textarea
        />
        <Field label="Adresse" value={adresse} onChange={setAdresse} />
        <LocalityFields
          value={locality}
          onChange={setLocality}
          adresse={adresse}
          initialVilleId={commerce.ville_id}
        />
        <ShopLocationField
          commerceId={commerce.id}
          adresse={adresse}
          codePostal={locality.codePostal}
          latitude={commerce.latitude}
          longitude={commerce.longitude}
          onUpdated={onUpdated}
        />
        <div>
          <Field
            label="Téléphone"
            value={telephone}
            onChange={setTelephone}
            placeholder="Ex : 05 56 12 34 56"
          />
          {placeholderPhone && !telephone.trim() ? (
            <p className="mt-1 text-xs font-medium text-amber-700">
              Aucun numéro n'est affiché sur votre fiche : renseignez votre téléphone pour que vos
              clients puissent vous appeler.
            </p>
          ) : null}
        </div>
        <Field
          label="Lien du compte Instagram"
          value={instagram}
          onChange={setInstagram}
          placeholder="@moncommerce ou https://instagram.com/…"
        />

        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground hover:bg-navy-soft disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </form>

      <HorairesTarifsCard commerce={commerce} onUpdated={onUpdated} />
    </div>
  );
}

// Horaires et Tarifs & prestations : ouverts à toutes les formules, gratuite comprise, avec leur
// propre enregistrement pour ne pas dépendre du long formulaire de profil.
function HorairesTarifsCard({
  commerce,
  onUpdated,
}: {
  commerce: Commerce;
  onUpdated: () => void;
}) {
  const [horaires, setHoraires] = useState<Horaire[]>(commerce.horaires);
  const [prestations, setPrestations] = useState<Prestation[]>(commerce.prestations);
  const [prestationsVisibles, setPrestationsVisibles] = useState(commerce.prestations_visibles);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [pending, setPending] = useState(false);

  // Enregistré dès le clic, sans attendre le bouton du formulaire.
  async function toggleVisibility(next: boolean) {
    setPrestationsVisibles(next);
    setSavingVisibility(true);
    const { error } = await supabase
      .from("commerces")
      .update({ prestations_visibles: next })
      .eq("id", commerce.id);
    setSavingVisibility(false);
    if (error) {
      setPrestationsVisibles(!next);
      toast.error(error.message);
      return;
    }
    toast.success(
      next
        ? "Tarifs & prestations affichés sur votre page"
        : "Tarifs & prestations masqués sur votre page",
    );
    onUpdated();
  }

  function updateHoraire(index: number, field: keyof Horaire, value: string) {
    setHoraires((prev) => prev.map((h, i) => (i === index ? { ...h, [field]: value } : h)));
  }
  function updatePrestation(index: number, field: keyof Prestation, value: string) {
    setPrestations((prev) => prev.map((p, i) => (i === index ? { ...p, [field]: value } : p)));
  }

  const inputCls =
    "rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy";

  return (
    <form
      className="surface-card space-y-4 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const cleanHoraires = horaires
          .map((h) => ({ jour: h.jour.trim(), valeur: h.valeur.trim() }))
          .filter((h) => h.jour || h.valeur);
        const cleaned = cleanPrestations(prestations);
        const { error } = await supabase
          .from("commerces")
          .update({ horaires: cleanHoraires, prestations: cleaned })
          .eq("id", commerce.id);
        setPending(false);
        if (error) {
          toast.error(error.message);
          return;
        }
        setHoraires(cleanHoraires);
        setPrestations(cleaned);
        toast.success("Horaires et tarifs enregistrés");
        onUpdated();
      }}
    >
      <h2 className="font-display text-lg font-extrabold text-foreground">Horaires & tarifs</h2>

      <div className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Horaires d'ouverture
        </span>
        <div className="mt-2 space-y-2">
          {horaires.map((h, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={h.jour}
                onChange={(e) => updateHoraire(i, "jour", e.target.value)}
                placeholder="Lun – Ven"
                className={`w-28 shrink-0 ${inputCls}`}
              />
              <input
                value={h.valeur}
                onChange={(e) => updateHoraire(i, "valeur", e.target.value)}
                placeholder="9h – 19h"
                className={`min-w-0 flex-1 ${inputCls}`}
              />
              <button
                type="button"
                aria-label="Retirer cet horaire"
                onClick={() => setHoraires((prev) => prev.filter((_, j) => j !== i))}
                className="shrink-0 text-muted-foreground hover:text-promo"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setHoraires((prev) => [...prev, { jour: "", valeur: "" }])}
            className="text-xs font-semibold text-navy hover:underline"
          >
            + Ajouter un horaire
          </button>
        </div>
      </div>

      <div className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Tarifs & prestations
        </span>
        <div className="mt-2 flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Afficher sur ma page publique</p>
            <p className="text-xs text-muted-foreground">
              {prestationsVisibles
                ? "La section est visible sur votre fiche et votre Site Pro."
                : "Section masquée (par exemple si votre catalogue suffit). Vos prestations restent enregistrées."}
            </p>
          </div>
          <Switch
            checked={prestationsVisibles}
            disabled={savingVisibility}
            onCheckedChange={(checked) => void toggleVisibility(checked)}
            aria-label="Afficher les tarifs et prestations sur ma page publique"
            className="mt-0.5"
          />
        </div>
        <div className={`mt-2 space-y-2 ${prestationsVisibles ? "" : "opacity-60"}`}>
          {prestations.map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={p.nom}
                onChange={(e) => updatePrestation(i, "nom", e.target.value)}
                placeholder="Coupe homme"
                className={`min-w-0 flex-1 ${inputCls}`}
              />
              <input
                value={p.prix}
                onChange={(e) => updatePrestation(i, "prix", e.target.value)}
                placeholder="25 €"
                className={`w-28 shrink-0 ${inputCls}`}
              />
              <button
                type="button"
                aria-label="Retirer cette prestation"
                onClick={() => setPrestations((prev) => prev.filter((_, j) => j !== i))}
                className="shrink-0 text-muted-foreground hover:text-promo"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setPrestations((prev) => [...prev, { nom: "", prix: "" }])}
            className="text-xs font-semibold text-navy hover:underline"
          >
            + Ajouter une prestation
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground hover:bg-navy-soft disabled:opacity-60"
      >
        {pending ? "Enregistrement…" : "Enregistrer les horaires et tarifs"}
      </button>
    </form>
  );
}

const DURATIONS = ["2", "4", "8", "24", "48"];
const MAX_ACTIVE_PROMOS = 3;

function PromoScreen({
  userId,
  commerce,
  boosted,
  accountType,
  onUpgrade,
}: {
  userId: string;
  commerce: Commerce;
  boosted: boolean;
  accountType: AccountType;
  /** Ouvre l'offre Site Pro (onglet Visibilité). */
  onUpgrade: () => void;
}) {
  const commerceId = commerce.id;
  const isAssociation = accountType === "association";
  // Promos et arrivages : réservés au Site Pro actif (verrou réel côté base, voir
  // 20261211160000_promos_site_pro_only.sql). Les événements restent gratuits.
  const promosLocked = !isAssociation && !commerce.site_actif;
  const queryClient = useQueryClient();
  const [titre, setTitre] = useState("");
  const [kind, setKind] = useState<"promo" | "arrivage" | "evenement">(
    isAssociation || promosLocked ? "evenement" : "promo",
  );
  const [description, setDescription] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [prixAvant, setPrixAvant] = useState("");
  const [prixMaintenant, setPrixMaintenant] = useState("");
  const [duration, setDuration] = useState("4");
  const [eventDateTime, setEventDateTime] = useState("");
  const isEvent = kind === "evenement";

  async function handlePhotoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      setPhotoUrl(await uploadCommerceFile(userId, file, "promo"));
      toast.success("Photo téléversée");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  const promosQuery = useQuery({
    queryKey: ["promos", commerceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("promos")
        .select(
          "id, titre, kind, description, photo_url, prix_avant, prix_maintenant, valide_jusqu_a",
        )
        .eq("commerce_id", commerceId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Promo[];
    },
  });

  const activePromoCount = (promosQuery.data ?? []).filter(
    (p) => p.kind !== "evenement" && new Date(p.valide_jusqu_a).getTime() > Date.now(),
  ).length;
  const limitReached = !isEvent && !promosLocked && activePromoCount >= MAX_ACTIVE_PROMOS;
  const kindLocked = !isEvent && promosLocked;

  // Code PIN de validation en caisse : un seul code par commerce (valable pour toutes ses offres),
  // le même que celui de l'onglet Stats. Prérempli avec le code actuel, enregistré à la
  // publication s'il a été modifié.
  const pinQuery = useQuery({
    queryKey: ["commerce-pin", commerceId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_commerce_pin", {
        p_commerce_id: commerceId,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
  });
  const [pinDraft, setPinDraft] = useState<string | null>(null);
  const pinValue = pinDraft ?? pinQuery.data ?? "";
  const pinChanged = pinQuery.data !== undefined && pinValue !== pinQuery.data;

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (isEvent && !eventDateTime) {
        throw new Error("Date et heure requises pour un événement.");
      }
      if (kindLocked) {
        throw new Error("Les promos et arrivages sont réservés au Site Pro (19 €/mois).");
      }
      if (!isEvent && pinChanged) {
        if (!/^\d{4}$/.test(pinValue)) {
          throw new Error("Le code PIN de validation doit comporter exactement 4 chiffres.");
        }
        const { error: pinError } = await supabase.rpc("set_commerce_pin", {
          p_commerce_id: commerceId,
          p_pin: pinValue,
        });
        if (pinError) throw new Error("Impossible d'enregistrer le code PIN. Réessayez.");
        setPinDraft(null);
        await queryClient.invalidateQueries({ queryKey: ["commerce-pin", commerceId] });
      }
      if (!isEvent) {
        const { count, error: countError } = await supabase
          .from("promos")
          .select("id", { count: "exact", head: true })
          .eq("commerce_id", commerceId)
          .in("kind", ["promo", "arrivage"])
          .gt("valide_jusqu_a", new Date().toISOString());
        if (countError) throw new Error(countError.message);
        if ((count ?? 0) >= MAX_ACTIVE_PROMOS) {
          throw new Error(
            `Limite de ${MAX_ACTIVE_PROMOS} promotions actives atteinte. Supprimez-en une pour en publier une nouvelle.`,
          );
        }
      }
      const valide_jusqu_a = isEvent
        ? new Date(eventDateTime).toISOString()
        : new Date(Date.now() + Number(duration) * 3600 * 1000).toISOString();
      const { error } = await supabase.from("promos").insert({
        commerce_id: commerceId,
        titre,
        kind,
        description: isEvent ? description || null : null,
        photo_url: photoUrl || null,
        prix_avant: !isEvent && prixAvant ? Number(prixAvant) : null,
        prix_maintenant: !isEvent && prixMaintenant ? Number(prixMaintenant) : null,
        valide_jusqu_a,
      });
      if (error) throw new Error(error.message);
      // Les alertes e-mail/notifications sont envoyées côté serveur par un trigger Postgres
      // (promo_alert_trigger), pas depuis le client -- voir supabase/functions/send-promo-alerts.
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promos", commerceId] });
      toast.success(
        isEvent ? "Événement publié" : `Promo publiée — visible ${duration}h sur la marketplace`,
      );
      setTitre("");
      setDescription("");
      setPhotoUrl("");
      setPrixAvant("");
      setPrixMaintenant("");
      setEventDateTime("");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("promos").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["promos", commerceId] }),
    onError: (error: Error) => toast.error(error.message),
  });

  // Photo d'une publication existante (oubli ou erreur après publication) : changée ou retirée
  // depuis « Mes publications », sans republier l'offre.
  const [photoEditingId, setPhotoEditingId] = useState<string | null>(null);
  const promoPhotoMutation = useMutation({
    mutationFn: async ({ id, url }: { id: string; url: string | null }) => {
      const { data, error } = await supabase
        .from("promos")
        .update({ photo_url: url })
        .eq("id", id)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("La photo n'a pas pu être modifiée. Réessayez.");
    },
    onSuccess: (_data, { url }) => {
      queryClient.invalidateQueries({ queryKey: ["promos", commerceId] });
      notifyCommerceUpdated(commerce.slug);
      toast.success(url ? "Photo mise à jour" : "Photo retirée");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  async function handleExistingPhotoChange(id: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoEditingId(id);
    let url: string;
    try {
      url = await uploadCommerceFile(userId, file, "promo");
    } catch (error) {
      toast.error((error as Error).message);
      setPhotoEditingId(null);
      return;
    }
    // Erreur d'enregistrement : déjà signalée par onError.
    await promoPhotoMutation.mutateAsync({ id, url }).catch(() => undefined);
    setPhotoEditingId(null);
  }

  const expireMutation = useMutation({
    mutationFn: async (id: string) => {
      const pastDate = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { error } = await supabase
        .from("promos")
        .update({ valide_jusqu_a: pastDate })
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promos", commerceId] });
      toast.success("Expiration simulée — cette offre a disparu de la Marketplace.");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const validateCouponMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("commerce_stats_events").insert({
        commerce_id: commerceId,
        event_type: "coupon_validated",
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => toast.success("Coupon marqué comme validé — comptabilisé dans Statistiques."),
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <form
        className="surface-card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!titre.trim()) return;
          publishMutation.mutate();
        }}
      >
        <h2 className="font-display text-lg font-extrabold text-foreground">
          {isAssociation ? "Publier un événement" : "Publier une offre ou un événement"}
        </h2>
        {isAssociation ? null : promosLocked ? (
          <div className="rounded-xl border border-mairie/30 bg-mairie/5 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0 text-mairie" />
              Promos et arrivages : réservés au Site Pro (19 €/mois)
            </p>
            <p className="mt-1 text-muted-foreground">
              Jusqu'à {MAX_ACTIVE_PROMOS} offres simultanées avec le Site Pro. Vos événements
              restent gratuits et illimités.
            </p>
            <button
              type="button"
              onClick={onUpgrade}
              className="mt-2 font-bold text-mairie hover:underline"
            >
              Découvrir le Site Pro
            </button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {activePromoCount}/{MAX_ACTIVE_PROMOS} promotions actives
          </p>
        )}

        {limitReached ? (
          <p className="rounded-xl bg-promo/10 p-3 text-xs font-semibold text-promo">
            Limite de {MAX_ACTIVE_PROMOS} promotions actives atteinte. Supprimez-en une ci-dessous
            pour en publier une nouvelle.
          </p>
        ) : null}

        {isAssociation ? null : (
          <div className="flex flex-wrap gap-2">
            {(["promo", "arrivage", "evenement"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  kind === k
                    ? "border-transparent bg-navy text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary"
                }`}
              >
                {k !== "evenement" && promosLocked ? (
                  <Lock className="mr-1 inline h-3 w-3 align-[-1px]" />
                ) : null}
                {k === "promo" ? "Promo" : k === "arrivage" ? "Arrivage" : "Événement"}
              </button>
            ))}
          </div>
        )}

        <Field
          label={isEvent ? "Titre de l'événement" : "Votre offre"}
          value={titre}
          onChange={setTitre}
          placeholder={
            isEvent ? "Ex : Soirée jeux de société" : "Ex : Côte de bœuf maturée, arrivage du jour"
          }
          textarea
        />

        {isEvent ? (
          <>
            <Field
              label="Description"
              value={description}
              onChange={setDescription}
              placeholder="Détails pratiques pour vos clients…"
              textarea
            />
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Date et heure
              </span>
              <input
                type="datetime-local"
                value={eventDateTime}
                onChange={(e) => setEventDateTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy"
              />
            </label>
          </>
        ) : null}

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {isEvent ? "Photo de l'événement" : "Photo de l'offre"}
          </span>
          {photoUrl ? (
            <div className="relative mt-2">
              <img
                src={photoUrl}
                alt=""
                className="h-32 w-full rounded-xl bg-slate-50 object-contain"
              />
              {/* Offre pas encore publiée : il suffit de vider le champ. */}
              <button
                type="button"
                aria-label="Retirer la photo"
                onClick={() => setPhotoUrl("")}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <ImageIcon className="h-4 w-4" />
              {uploadingPhoto ? "Envoi…" : "Téléverser"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingPhoto}
                onChange={handlePhotoFileChange}
              />
            </label>
            <span className="text-xs text-muted-foreground">ou</span>
            <input
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="https://…"
              className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
            />
          </div>
        </div>

        {!isEvent ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Field
                label="Prix avant (€)"
                value={prixAvant}
                onChange={setPrixAvant}
                placeholder="32"
              />
              <Field
                label="Prix réduit (€)"
                value={prixMaintenant}
                onChange={setPrixMaintenant}
                placeholder="24"
              />
              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Expire dans
                </span>
                <select
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy"
                >
                  {DURATIONS.map((h) => (
                    <option key={h} value={h}>
                      {h} heures
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Code PIN de validation en caisse
              </span>
              <input
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={pinValue}
                onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder={pinQuery.isLoading ? "…" : "1234"}
                disabled={pinQuery.isLoading || pinQuery.isError}
                className="mt-1 w-32 rounded-xl border border-input bg-card px-3 py-2.5 text-center font-mono text-base tracking-[0.4em] text-foreground outline-none focus:border-navy disabled:opacity-60"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                Ce code permettra de valider le coupon en caisse si la géolocalisation du client
                échoue.
                {pinQuery.data === "1234" && !pinChanged
                  ? " Vous utilisez le code par défaut (1234) : choisissez-en un personnel."
                  : ""}
                {pinChanged ? " Le nouveau code sera enregistré à la publication." : ""}
              </span>
              {pinQuery.isError ? (
                <span className="mt-1 block text-xs text-red-600">
                  Impossible de charger le code PIN.
                </span>
              ) : null}
            </label>
            <p className="rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
              {boosted
                ? "Votre fiche est en Vedette : mise en avant sur la marketplace avec son badge pendant 24h."
                : "Astuce : passez par l'onglet Visibilité pour mettre votre fiche en avant sur la marketplace pendant 24h."}
            </p>
          </>
        ) : null}

        <div className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Aperçu de la carte Marketplace
          </span>
          <div className="mt-2 max-w-xs pointer-events-none">
            <OfferCard
              commerce={{
                id: commerce.id,
                slug: commerce.slug,
                shop: commerce.nom,
                trade: commerce.trade,
                category: commerce.category,
                city: "",
                distanceKm: 0,
                address: commerce.adresse ?? "",
                phone: publicPhone(commerce.telephone),
                sponsored: isBoostActive(commerce),
                premium: commerce.site_actif,
                ...(commerce.photo_url ? { photoUrl: commerce.photo_url } : {}),
                ...(commerce.logo_url ? { logoUrl: commerce.logo_url } : {}),
                horaires: commerce.horaires,
                themeVisuel: commerce.theme_visuel,
                ...(commerce.description ? { description: commerce.description } : {}),
                promos: [
                  {
                    id: "preview",
                    title:
                      titre.trim() || (isEvent ? "Titre de l'événement" : "Titre de votre offre"),
                    kind,
                    ...(!isEvent && prixAvant ? { priceBefore: Number(prixAvant) } : {}),
                    ...(!isEvent && prixMaintenant ? { priceNow: Number(prixMaintenant) } : {}),
                    endsInHours: isEvent ? 0 : Number(duration),
                    ...(isEvent && eventDateTime
                      ? { eventDate: new Date(eventDateTime).toISOString() }
                      : {}),
                    ...(photoUrl ? { photoUrl } : {}),
                  },
                ],
              }}
            />
          </div>
          <span className="mt-1 block text-xs text-muted-foreground">
            Rendu exact tel qu'il apparaîtra sur la Marketplace.
          </span>
        </div>

        <button
          type="submit"
          disabled={publishMutation.isPending || limitReached || kindLocked}
          className="w-full rounded-xl bg-gradient-promo py-3 text-sm font-bold text-promo-foreground disabled:opacity-60"
        >
          {publishMutation.isPending
            ? "Publication…"
            : kindLocked
              ? "Réservé au Site Pro"
              : limitReached
                ? "Limite atteinte"
                : isEvent
                  ? "Publier l'événement"
                  : "Publier maintenant"}
        </button>
      </form>

      <section>
        <h2 className="font-display text-lg font-extrabold text-foreground">Mes publications</h2>
        <div className="mt-3 space-y-2">
          {promosQuery.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune publication pour le moment.</p>
          ) : null}
          {promosQuery.data?.map((p) => {
            const expired = new Date(p.valide_jusqu_a).getTime() < Date.now();
            const subtitle =
              p.kind === "evenement"
                ? `${expired ? "Passé" : "À venir"} · ${new Date(p.valide_jusqu_a).toLocaleString("fr-FR")}`
                : `${p.prix_maintenant !== null ? `${p.prix_maintenant} € · ` : ""}${
                    expired
                      ? "Expirée"
                      : `Jusqu'au ${new Date(p.valide_jusqu_a).toLocaleString("fr-FR")}`
                  }`;
            return (
              <article key={p.id} className="surface-card flex items-start gap-3 p-3">
                {p.photo_url ? (
                  <div className="relative shrink-0">
                    <img
                      src={p.photo_url}
                      alt=""
                      className="h-10 w-10 rounded-lg bg-slate-50 object-contain"
                    />
                    <button
                      type="button"
                      aria-label={`Retirer la photo de ${p.titre}`}
                      onClick={() => promoPhotoMutation.mutate({ id: p.id, url: null })}
                      disabled={promoPhotoMutation.isPending || photoEditingId !== null}
                      className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white disabled:opacity-60"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : p.kind === "evenement" ? (
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-navy" />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{p.titre}</p>
                  <p className="text-xs text-muted-foreground">{subtitle}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <label
                    title={p.photo_url ? "Changer la photo" : "Ajouter une photo"}
                    className={`rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-navy ${
                      photoEditingId !== null ? "pointer-events-none opacity-60" : "cursor-pointer"
                    }`}
                  >
                    {photoEditingId === p.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImageIcon className="h-4 w-4" />
                    )}
                    <span className="sr-only">
                      {p.photo_url
                        ? `Changer la photo de ${p.titre}`
                        : `Ajouter une photo à ${p.titre}`}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={photoEditingId !== null}
                      onChange={(e) => void handleExistingPhotoChange(p.id, e)}
                    />
                  </label>
                  {!expired && p.kind !== "evenement" ? (
                    <button
                      type="button"
                      title="Valider un coupon utilisé en caisse"
                      aria-label={`Valider un coupon pour ${p.titre}`}
                      onClick={() => validateCouponMutation.mutate()}
                      disabled={validateCouponMutation.isPending}
                      className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-emerald-600 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                  ) : null}
                  {import.meta.env.DEV && !expired && p.kind !== "evenement" ? (
                    <button
                      type="button"
                      title="Simuler expiration 24h (dev uniquement)"
                      aria-label={`Simuler l'expiration de ${p.titre}`}
                      onClick={() => expireMutation.mutate(p.id)}
                      disabled={expireMutation.isPending}
                      className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-navy disabled:opacity-60"
                    >
                      <FlaskConical className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Retirer ${p.titre}`}
                    onClick={() => deleteMutation.mutate(p.id)}
                    className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-promo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function StatsScreen({
  commerce,
  onGoToProfile,
}: {
  commerce: Commerce;
  onGoToProfile: () => void;
}) {
  const commerceId = commerce.id;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-extrabold text-foreground">Statistiques</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Suivi en direct de la visibilité et des coupons de votre fiche.
        </p>
      </div>

      <RoiStats commerceId={commerceId} />

      <ConversionStats
        commerceId={commerceId}
        hasLocation={commerce.latitude !== null && commerce.longitude !== null}
        onGoToProfile={onGoToProfile}
      />

      <CouponPinCard commerceId={commerceId} />
    </div>
  );
}

type BannerTierKey = "test" | "standard" | "exclusif";

type BannerReservation = {
  id: string;
  position: "top" | "bottom";
  active: boolean;
  city_slug: string;
  tier: BannerTierKey;
  starts_at: string;
  expires_at: string | null;
  recurring: boolean;
};

type BannerZone = { department_code: string; max_active_banners: number };

// Grille tarifaire unique, identique en Haut et en Bas de page, en miroir des tarifs Stripe de
// supabase/functions/_shared/stripe-prices.ts. Standard et Sponsor Exclusif sont des abonnements
// mensuels sans engagement ; le Test est un paiement unique de 7 jours.
const BANNER_TIERS: {
  key: BannerTierKey;
  label: string;
  price: number;
  priceLabel: string;
  recurring: boolean;
}[] = [
  { key: "test", label: "Test 7 jours", price: 29, priceLabel: "29 €", recurring: false },
  { key: "standard", label: "Standard", price: 99, priceLabel: "99 € / mois", recurring: true },
  {
    key: "exclusif",
    label: "Sponsor Exclusif",
    price: 249,
    priceLabel: "249 € / mois",
    recurring: true,
  },
];

function BannerReservationCard({
  commerce,
  userId,
  paymentLocked,
}: {
  commerce: Commerce;
  userId: string;
  paymentLocked: boolean;
}) {
  const queryClient = useQueryClient();
  const [position, setPosition] = useState<"top" | "bottom">("top");
  const [tier, setTier] = useState<BannerTierKey>("test");
  const [bannerImageUrl, setBannerImageUrl] = useState("");
  const [uploadingBannerImage, setUploadingBannerImage] = useState(false);

  async function handleBannerImageFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingBannerImage(true);
    try {
      setBannerImageUrl(await uploadCommerceFile(userId, file, "banner"));
      toast.success("Image téléversée");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingBannerImage(false);
    }
  }

  const villeQuery = useQuery({
    queryKey: ["ville", commerce.ville_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("villes")
        .select("id, nom, slug, department_code")
        .eq("id", commerce.ville_id)
        .maybeSingle();
      if (error) throw error;
      return data as (Ville & { department_code: string | null }) | null;
    },
  });

  const zonesQuery = useQuery({
    queryKey: ["banner-zones"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("banner_zones")
        .select("department_code, max_active_banners");
      if (error) throw error;
      return data as BannerZone[];
    },
  });

  const reservationsQuery = useQuery({
    queryKey: ["banner-reservations", commerce.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("banners")
        .select("id, position, active, city_slug, tier, starts_at, expires_at, recurring")
        .eq("commerce_id", commerce.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as BannerReservation[];
    },
  });

  const departmentCode = villeQuery.data?.department_code ?? null;

  // Quota strictement séparé Haut/Bas. Un Sponsor Exclusif actif (abonnement en cours) d'un autre
  // commerçant verrouille tout l'emplacement ; sinon chaque bannière active compte pour une place
  // parmi max_active_banners. Même règle que le serveur (banner_slot_usage), qui la revérifie
  // avant et après paiement.
  const capacityQuery = useQuery({
    queryKey: ["banner-active-count", departmentCode, position, tier === "test"],
    queryFn: async () => {
      const start = new Date();
      const end = tier === "test" ? new Date(start.getTime() + 7 * 24 * 3600 * 1000) : null;
      const { data, error } = await supabase
        .rpc("banner_slot_usage", {
          p_department_code: departmentCode as string,
          p_position: position,
          p_start: start.toISOString(),
          p_end: end ? end.toISOString() : null,
          p_commerce_id: commerce.id,
        })
        .single();
      if (error) throw error;
      const usage = data as { used: number; has_exclusive: boolean; max_slots: number };
      return { used: usage.used, hasExclusive: usage.has_exclusive };
    },
    enabled: !!departmentCode,
  });

  const cancelMutation = useMutation({
    mutationFn: async (reservation: BannerReservation) => {
      if (reservation.recurring) {
        // Abonnement : résiliation côté Stripe en fin de période payée (sinon le prélèvement
        // continuerait) ; l'emplacement se libère à l'arrêt effectif de l'abonnement.
        const { data, error } = await supabase.functions.invoke("cancel-subscription", {
          body: { bannerId: reservation.id },
        });
        if (error) throw new Error(await functionErrorMessage(error));
        return (data?.expires_at as string | null) ?? null;
      }
      const { error } = await supabase
        .from("banners")
        .update({ active: false })
        .eq("id", reservation.id);
      if (error) throw new Error(error.message);
      return null;
    },
    onSuccess: (expiresAt) => {
      // Invalide au sens large (préfixe de clé) pour que la place se libère immédiatement dans
      // toutes les combinaisons position/formule déjà chargées, sans rafraîchissement manuel.
      queryClient.invalidateQueries({ queryKey: ["banner-reservations", commerce.id] });
      queryClient.invalidateQueries({ queryKey: ["banner-active-count", departmentCode] });
      toast.success(
        expiresAt
          ? `Abonnement résilié — bannière visible jusqu'au ${new Date(expiresAt).toLocaleDateString("fr-FR")}, sans nouveau prélèvement.`
          : "Réservation annulée — la place est immédiatement libérée.",
      );
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const imageUrl = bannerImageUrl.trim() || commerce.logo_url || commerce.photo_url;
      if (!imageUrl) {
        throw new Error(
          "Ajoutez une image pour la bannière, ou une photo/logo à votre fiche (onglet Mon Profil), avant de payer.",
        );
      }
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body: { type: "banner", position, tier, imageUrl },
      });
      if (error) throw new Error(await functionErrorMessage(error));
      if (!data?.url) throw new Error("Session de paiement Stripe invalide.");
      window.location.href = data.url;
    },
    onError: (error: Error) => toast.error(error.message),
  });

  // Le quota est partagé entre tous les commerces d'une même ville/mois : quand n'importe qui
  // (y compris un autre commerçant, dans un autre onglet) annule une bannière, la place doit se
  // libérer ici aussi sans rafraîchissement manuel -- l'invalidation dans onSuccess ne couvre que
  // l'onglet qui a cliqué "Annuler".
  useEffect(() => {
    const channel = supabase
      .channel(`banner-capacity-${commerce.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "banners" }, () => {
        queryClient.invalidateQueries({ queryKey: ["banner-reservations", commerce.id] });
        queryClient.invalidateQueries({ queryKey: ["banner-active-count", departmentCode] });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [commerce.id, departmentCode, queryClient]);

  const loading = villeQuery.isLoading || zonesQuery.isLoading || reservationsQuery.isLoading;
  const zone = (zonesQuery.data ?? []).find((z) => z.department_code === departmentCode) ?? null;
  const inZone = !!departmentCode && !!zone;
  const reservations = reservationsQuery.data ?? [];
  const maxSlots = zone?.max_active_banners ?? 5;
  const used = capacityQuery.data?.used ?? 0;
  const hasExclusive = capacityQuery.data?.hasExclusive ?? false;
  const availableSlots = hasExclusive ? 0 : Math.max(0, maxSlots - used);
  // Le Sponsor Exclusif exige l'emplacement totalement libre (100% visibilité) ; les autres
  // formules exigent une place libre et aucun Sponsor Exclusif d'un autre commerçant.
  const capacityReached = tier === "exclusif" ? used > 0 : availableSlots <= 0;
  const tierInfo = BANNER_TIERS.find((t) => t.key === tier);

  return (
    <article className="surface-card p-5">
      <div className="flex items-center gap-2">
        <Megaphone className="h-5 w-5 shrink-0 text-navy" />
        <h2 className="font-display text-lg font-extrabold text-foreground">
          Bannière publicitaire
        </h2>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Affichez votre pub tout en haut ou tout en bas de la Marketplace de votre ville.
      </p>

      {loading ? (
        <p className="mt-4 text-xs text-muted-foreground">Chargement…</p>
      ) : !inZone ? (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
          <Ban className="mt-0.5 h-4 w-4 shrink-0 text-promo" />
          Bannières indisponibles dans votre département
          {departmentCode ? ` (${departmentCode})` : ""}. Zone couverte actuellement :{" "}
          {(zonesQuery.data ?? []).map((z) => z.department_code).join(", ") || "aucune"}.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {reservations.map((r) => {
            const starts = new Date(r.starts_at);
            const expires = r.expires_at ? new Date(r.expires_at) : null;
            const now = Date.now();
            const fmt = (d: Date) =>
              d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
            const tierLabel = BANNER_TIERS.find((t) => t.key === r.tier)?.label ?? r.tier;
            const ended = !r.active || (expires !== null && expires.getTime() < now);
            // Abonnement résilié en fin de période : encore visible jusqu'à expires_at.
            const cancelScheduled = r.recurring && !ended && expires !== null;
            let status: string;
            if (!r.active) status = r.recurring ? "Abonnement terminé" : "Annulée";
            else if (expires && expires.getTime() < now) status = "Expirée";
            else if (cancelScheduled) status = `Résiliée — visible jusqu'au ${fmt(expires)}`;
            else if (r.recurring) status = "Abonnement actif — renouvelé chaque mois";
            else if (starts.getTime() > now) status = `Programmée dès le ${fmt(starts)}`;
            else status = expires ? `Active jusqu'au ${fmt(expires)}` : "Active";
            const canCancel = r.active && !ended && !cancelScheduled;
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5"
              >
                <span className="text-xs font-semibold text-foreground">
                  {r.position === "top" ? "Haut de page" : "Bas de page"} · {tierLabel} — {status}
                </span>
                {canCancel ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        r.recurring &&
                        !window.confirm(
                          "Résilier cet abonnement ? La bannière reste visible jusqu'à la fin du mois déjà payé, sans nouveau prélèvement.",
                        )
                      ) {
                        return;
                      }
                      cancelMutation.mutate(r);
                    }}
                    disabled={cancelMutation.isPending}
                    className="shrink-0 text-xs font-semibold text-promo hover:underline disabled:opacity-60"
                  >
                    {r.recurring ? "Résilier" : "Annuler"}
                  </button>
                ) : null}
              </div>
            );
          })}

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Emplacement
            </span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {(["top", "bottom"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPosition(p)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    position === p
                      ? "border-transparent bg-navy text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary"
                  }`}
                >
                  {p === "top" ? "Haut de page" : "Bas de page"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Image de la bannière (facultatif)
            </span>
            {bannerImageUrl ? (
              <img
                src={bannerImageUrl}
                alt=""
                className="mt-2 h-20 w-full rounded-xl bg-slate-50 object-contain"
              />
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
                <ImageIcon className="h-4 w-4" />
                {uploadingBannerImage ? "Envoi…" : "Téléverser"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingBannerImage}
                  onChange={handleBannerImageFileChange}
                />
              </label>
              <span className="text-xs text-muted-foreground">ou</span>
              <input
                value={bannerImageUrl}
                onChange={(e) => setBannerImageUrl(e.target.value)}
                placeholder="https://…"
                className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-navy"
              />
            </div>
            <span className="mt-1 block text-xs text-muted-foreground">
              Laissez vide pour reprendre le logo/photo de votre fiche. Utile pour avoir un visuel
              différent en Haut et en Bas de page plutôt que la même image aux deux emplacements.
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Vos visuels sont automatiquement adaptés au format de la bannière. Pour un rendu
              parfait, privilégiez une image au format paysage (horizontal).
            </span>
          </div>

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Aperçu {position === "top" ? "— Haut de page" : "— Bas de page"}
            </span>
            <div className="mt-1.5">
              {(() => {
                const previewImage =
                  bannerImageUrl.trim() || commerce.logo_url || commerce.photo_url;
                return (
                  <SponsorBanner
                    banner={previewImage ? { image_url: previewImage, target_url: null } : null}
                    className=""
                    placeholderTitle="Ajoutez une image ci-dessus pour voir l'aperçu"
                    placeholderSubtitle="Rendu exact tel qu'il apparaîtra sur la Marketplace"
                  />
                );
              })()}
            </div>
          </div>

          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Formule
            </span>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Test puis Standard
                </p>
                <p className="mt-1 font-display text-base font-extrabold text-foreground">
                  29 € les 7 jours de test
                </p>
                <p className="text-sm font-semibold text-foreground">puis 99 € / mois</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Testez une semaine, puis passez au Standard : abonnement mensuel sans engagement,
                  jusqu'à {maxSlots} annonceurs par emplacement.
                </p>
              </div>
              <div className="rounded-xl border border-promo/40 bg-promo/5 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-promo">
                  Sponsor Exclusif
                </p>
                <p className="mt-1 font-display text-base font-extrabold text-foreground">
                  249 € / mois
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Abonnement mensuel récurrent, sans engagement annuel ni trimestriel : vous restez
                  le seul sponsor visible sur cet emplacement ({position === "top" ? "Haut" : "Bas"}{" "}
                  de page, département {departmentCode}) tant que votre abonnement est actif.
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {BANNER_TIERS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTier(t.key)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    tier === t.key
                      ? "border-transparent bg-promo text-promo-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary"
                  }`}
                >
                  {t.label} · {t.priceLabel}
                </button>
              ))}
            </div>
            <span className="mt-1 block text-xs text-muted-foreground">
              {tier === "standard"
                ? `Standard : 99 € / mois, renouvelé chaque mois, résiliable à tout moment (effet en fin de mois payé). Jusqu'à ${maxSlots} annonceurs par emplacement.`
                : tier === "exclusif"
                  ? "Sponsor Exclusif : 249 € / mois, renouvelé chaque mois, résiliable à tout moment (effet en fin de mois payé). Aucune autre bannière ne peut être réservée sur cet emplacement tant que l'abonnement est actif."
                  : "Test : 29 € pour 7 jours, paiement unique sans renouvellement."}{" "}
              Même tarif que vous soyez abonné Site Pro ou en formule gratuite.
            </span>
          </div>

          <p className="text-xs font-semibold text-foreground">
            {tier === "exclusif"
              ? used > 0
                ? "Emplacement déjà occupé — indisponible en Sponsor Exclusif."
                : `Emplacement entièrement libre (${maxSlots}/${maxSlots} places) : Sponsor Exclusif disponible.`
              : hasExclusive
                ? `${position === "top" ? "Haut" : "Bas"} de page verrouillé par un Sponsor Exclusif.`
                : `${availableSlots}/${maxSlots} places disponibles pour ${position === "top" ? "le Haut de page" : "le Bas de page"}.`}
          </p>

          {capacityReached ? (
            <p className="flex items-start gap-2 rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
              <Ban className="mt-0.5 h-4 w-4 shrink-0 text-promo" />
              {tier === "exclusif"
                ? "Le Sponsor Exclusif exige que l'emplacement soit entièrement libre. Choisissez l'autre emplacement ou une autre formule."
                : hasExclusive
                  ? "Un Sponsor Exclusif occupe cet emplacement : il redeviendra disponible à l'arrêt de son abonnement. Essayez l'autre emplacement."
                  : "Capacité atteinte pour cet emplacement. Attendez qu'une place se libère, choisissez l'autre emplacement ou contactez-nous."}
            </p>
          ) : (
            <button
              type="button"
              disabled={checkoutMutation.isPending || paymentLocked}
              onClick={() => checkoutMutation.mutate()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-promo py-3 text-sm font-bold text-promo-foreground disabled:opacity-60"
            >
              {checkoutMutation.isPending
                ? "Redirection…"
                : paymentLocked
                  ? "SIRET requis pour payer"
                  : tierInfo?.recurring
                    ? `S'abonner — ${tierInfo.priceLabel} via Stripe`
                    : `Payer ${tierInfo?.priceLabel ?? ""} via Stripe`}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function OptionsScreen({
  commerce,
  userId,
  accountType,
  profile,
  onProfileUpdated,
  pending,
  cancelPending,
  proOffert,
  checkoutPending,
  onActivateSite,
  onActivateBoost,
  onCancelSite,
  onCancelBoost,
  onCheckoutSite,
  onCheckoutBoost,
  focusSitePro = 0,
  bienvenue9Eligible,
}: {
  commerce: Commerce;
  userId: string;
  accountType: AccountType;
  profile: Profile;
  /** Arrivée depuis "Passer au Pro" (/pro?ecran=options) : on amène l'offre 19 €/mois à l'écran. */
  focusSitePro?: number;
  /** Offre BIENVENUE9 encore disponible : affichée et code promo accepté au paiement. */
  bienvenue9Eligible: boolean;
  onProfileUpdated: () => void;
  pending: boolean;
  cancelPending: boolean;
  proOffert: boolean;
  checkoutPending: boolean;
  onActivateSite: () => void;
  onActivateBoost: () => void;
  onCancelSite: () => void;
  onCancelBoost: () => void;
  onCheckoutSite: () => void;
  onCheckoutBoost: () => void;
}) {
  const boostExpiresAt = commerce.boost_expires_at ? new Date(commerce.boost_expires_at) : null;
  const boostActive = isBoostActive(commerce);
  // La section VIP "À la Une" n'accepte que les abonnés Site Pro qui cumulent le boost -- un
  // commerce gratuit ne peut jamais y prétendre, quel que soit son statut Vedette.
  const vipEligible = commerce.site_actif;
  const isAssociation = accountType === "association";
  // Entreprises : création de fiche gratuite, mais toute formule payante exige un SIRET valide
  // (revérifié côté serveur dans create-checkout-session). Les associations paient librement.
  const paymentLocked = !isAssociation && !canCompanyPay(profile);
  const identifierLabel = profile.siret
    ? `SIRET ${profile.siret}`
    : profile.rna
      ? `RNA ${profile.rna}`
      : null;
  const siteProRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focusSitePro > 0)
      siteProRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusSitePro]);

  return (
    <div className="space-y-4">
      {paymentLocked ? (
        <EntityIdentityForm
          userId={userId}
          entityType="company"
          title="SIRET requis pour les formules payantes"
          description={
            profile.verification_status === "refuse"
              ? "Votre SIRET a été refusé. Renseignez un N° SIRET valide ou contactez-nous."
              : "Votre fiche reste gratuite. Pour souscrire la mise en avant ou le haut de page, renseignez le N° SIRET de votre entreprise."
          }
          submitLabel="Enregistrer mon SIRET"
          onSaved={onProfileUpdated}
        />
      ) : identifierLabel ? (
        <p className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2.5 text-xs text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-navy" />
          {identifierLabel} — {VERIFICATION_LABELS[profile.verification_status]}
          {profile.verification_status === "verifie" && profile.legal_name
            ? ` (${profile.legal_name})`
            : ""}
        </p>
      ) : null}

      <article
        ref={siteProRef}
        className={`surface-card scroll-mt-4 p-5 ${focusSitePro > 0 ? "ring-2 ring-mairie" : ""}`}
      >
        <div className="flex items-center gap-2">
          <Rocket className="h-5 w-5 shrink-0 text-navy" />
          <h2 className="font-display text-lg font-extrabold text-foreground">
            Option A · 19 €/mois
          </h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Débloquez votre site web sur-mesure et jusqu'à 3 offres simultanées incluses.
        </p>
        {!bienvenue9Eligible ? null : (
          <p className="mt-3 rounded-xl bg-mairie/10 px-3 py-2.5 text-sm font-semibold text-mairie">
            Offre de lancement : 1er mois à 9 € avec le code{" "}
            <span className="rounded bg-card px-1.5 py-0.5 font-mono font-bold">BIENVENUE9</span>
            <span className="block text-xs font-normal text-muted-foreground">
              Puis 19 €/mois, sans engagement.
            </span>
          </p>
        )}
        {commerce.site_actif ? (
          <div className="mt-4 space-y-2">
            <Link
              to="/site/$slug"
              params={{ slug: commerce.slug }}
              className="flex items-center justify-center gap-2 rounded-xl bg-mairie py-3 text-sm font-bold text-mairie-foreground"
            >
              <Check className="h-4 w-4" /> Voir mon site
            </Link>
            {proOffert ? (
              <p className="rounded-xl bg-mairie/10 px-3 py-2.5 text-center text-sm font-semibold text-mairie">
                Site Pro offert à vie : aucun abonnement ni prélèvement.
              </p>
            ) : (
              <button
                type="button"
                disabled={cancelPending}
                onClick={onCancelSite}
                className="w-full rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary disabled:opacity-60"
              >
                {cancelPending ? "Annulation…" : "Annuler l'abonnement"}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <button
              type="button"
              disabled={checkoutPending || paymentLocked}
              onClick={onCheckoutSite}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              {checkoutPending
                ? "Redirection…"
                : paymentLocked
                  ? "SIRET requis pour s'abonner"
                  : "S'abonner via Stripe"}
            </button>
            {paymentLocked || !bienvenue9Eligible ? null : (
              <p className="text-center text-xs text-muted-foreground">
                Saisissez BIENVENUE9 (ou votre code promo) sur la page de paiement Stripe, dans «
                Ajouter un code promotionnel ».
              </p>
            )}
            {import.meta.env.DEV ? (
              <button
                type="button"
                disabled={pending}
                onClick={onActivateSite}
                className="w-full rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary disabled:opacity-60"
              >
                {pending ? "Activation…" : "Activer gratuitement (mode démo)"}
              </button>
            ) : null}
          </div>
        )}
      </article>

      <article className="surface-card border-promo/30 p-5">
        <div className="flex items-center gap-2">
          <Zap className="h-5 w-5 shrink-0 text-promo" />
          <h2 className="font-display text-lg font-extrabold text-foreground">
            {isAssociation
              ? "Sponsoriser ma fiche / mon événement · 9 € / 24h"
              : vipEligible
                ? "Booster à la Une · 9 € / 24h"
                : "Option Vedette · 9 € / 24h"}
          </h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {isAssociation ? (
            <>
              Facultatif : votre fiche et vos événements restent gratuits et illimités. Le
              sponsoring les place au-dessus des fiches gratuites, parmi les Site Pro, pendant 24h.
            </>
          ) : vipEligible ? (
            <>
              En plus de votre visibilité prioritaire dans le fil général, l'Option À la Une (9 €)
              place votre fiche pendant 24h dans le carrousel VIP situé entre la bannière du haut et
              le fil.
            </>
          ) : (
            <>
              Sans abonnement Site Pro, l'Option Vedette (9 €) place votre fiche parmi les Site Pro,
              au-dessus des fiches gratuites, pendant 24h. L'accès au carrousel VIP « À la Une »
              nécessite l'abonnement Site Pro.
            </>
          )}
        </p>
        {boostActive ? (
          <div className="mt-4 space-y-2">
            <p className="flex items-center justify-center gap-2 rounded-xl bg-mairie py-3 text-sm font-bold text-mairie-foreground">
              <Check className="h-4 w-4" />
              {vipEligible ? "En Vedette + À la Une" : "En Vedette"}
              {boostExpiresAt
                ? ` — jusqu'au ${boostExpiresAt.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                : ""}
            </p>
            <button
              type="button"
              disabled={cancelPending}
              onClick={onCancelBoost}
              className="w-full rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary disabled:opacity-60"
            >
              {cancelPending
                ? "Annulation…"
                : vipEligible
                  ? "Annuler le Boost À la Une"
                  : "Annuler l'option Vedette"}
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <button
              type="button"
              disabled={checkoutPending || paymentLocked}
              onClick={onCheckoutBoost}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-promo py-3 text-sm font-bold text-promo-foreground disabled:opacity-60"
            >
              {checkoutPending
                ? "Redirection…"
                : paymentLocked
                  ? "SIRET requis pour payer"
                  : isAssociation
                    ? "Sponsoriser — 9 € via Stripe"
                    : vipEligible
                      ? "Booster à la Une — 9 € via Stripe"
                      : "Payer 9 € via Stripe"}
            </button>
            {import.meta.env.DEV ? (
              <button
                type="button"
                disabled={pending}
                onClick={onActivateBoost}
                className="w-full rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary disabled:opacity-60"
              >
                {pending
                  ? "Activation…"
                  : vipEligible
                    ? "Booster à la Une (mode démo)"
                    : "Activer gratuitement (mode démo) — 24h"}
              </button>
            ) : null}
          </div>
        )}
      </article>

      {accountType === "pro" ? (
        <BannerReservationCard commerce={commerce} userId={userId} paymentLocked={paymentLocked} />
      ) : null}

      {import.meta.env.DEV ? (
        <article className="surface-card p-5">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 shrink-0 text-navy" />
            <h2 className="font-display text-lg font-extrabold text-foreground">
              Simuler une alerte Vedette (dev uniquement)
            </h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Envoie une notification de test, comme si votre commerce venait d'être détecté En
            Vedette près d'un client. Ouvrez la marketplace dans un autre onglet pour voir la cloche
            se mettre à jour en direct.
          </p>
          <button
            type="button"
            onClick={() => {
              addNotification({
                title: `Offre en vedette près de vous : ${commerce.nom}`,
                body: `${commerce.trade} — nouvelle offre sponsorisée (test)`,
                category: commerce.category,
                shop: commerce.nom,
                slug: commerce.slug,
                distanceKm: Math.round((0.3 + Math.random() * 1.7) * 10) / 10,
              });
              toast.success("Alerte de test envoyée au centre de notifications.");
            }}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-input bg-card py-3 text-sm font-bold text-foreground hover:bg-secondary"
          >
            <FlaskConical className="h-4 w-4" /> Simuler l'envoi d'une alerte Vedette
          </button>
        </article>
      ) : null}

      {import.meta.env.DEV ? (
        <p className="text-center text-xs text-muted-foreground">
          Mode démo — aucun paiement réel n'est effectué. L'activation gratuite, elle, est bien
          enregistrée sur votre fiche.
        </p>
      ) : null}
    </div>
  );
}

function downloadCsvTemplate() {
  const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "modele-catalogue-spotlocal.csv";
  link.click();
  // Libéré après coup : Safari annule le téléchargement si l'URL disparaît trop tôt.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CatalogueScreen({
  userId,
  commerceId,
  siteActif,
  onUpgrade,
}: {
  userId: string;
  commerceId: string;
  siteActif: boolean;
  onUpgrade: () => void;
}) {
  const queryClient = useQueryClient();
  const [nom, setNom] = useState("");
  const [prix, setPrix] = useState("");
  const [description, setDescription] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<{ message: string; details: string[] } | null>(
    null,
  );

  const produitsQuery = useQuery({
    queryKey: ["produits", commerceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("produits")
        .select("id, nom, prix, description, photo_url")
        .eq("commerce_id", commerceId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Produit[];
    },
  });

  async function handlePhotoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      setPhotoUrl(await uploadCommerceFile(userId, file, "produit"));
      toast.success("Photo téléversée");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setNom("");
    setPrix("");
    setDescription("");
    setPhotoUrl("");
  }

  // Le crayon d'un produit charge ses valeurs dans le formulaire, qui passe en mode modification.
  function startEditing(p: Produit) {
    if (!siteActif) {
      onUpgrade();
      return;
    }
    setEditingId(p.id);
    setNom(p.nom);
    setPrix(p.prix != null ? String(p.prix) : "");
    setDescription(p.description ?? "");
    setPhotoUrl(p.photo_url ?? "");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const fields = {
        nom,
        prix: prix ? Number(prix) : null,
        description: description || null,
        photo_url: photoUrl || null,
      };
      if (editingId) {
        const { data, error } = await supabase
          .from("produits")
          .update({ ...fields, updated_at: new Date().toISOString() })
          .eq("id", editingId)
          .select("id");
        if (error) throw new Error(error.message);
        // RLS : sans Site Pro actif, la mise à jour ne touche aucune ligne, sans erreur.
        if (!data?.length) {
          throw new Error(
            "Modification refusée : le catalogue est réservé à l'offre Site Pro (19 €/mois).",
          );
        }
        return "updated" as const;
      }
      const { error } = await supabase
        .from("produits")
        .insert({ ...fields, commerce_id: commerceId });
      if (error) throw new Error(error.message);
      return "added" as const;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["produits", commerceId] });
      toast.success(result === "updated" ? "Produit modifié" : "Produit ajouté au catalogue");
      resetForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("produits").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_, id) => {
      if (id === editingId) resetForm();
      queryClient.invalidateQueries({ queryKey: ["produits", commerceId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  async function handleCsvFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!siteActif) {
      onUpgrade();
      return;
    }
    setImportError(null);
    if (file.size > MAX_CSV_BYTES) {
      setImportError({ message: "Fichier trop lourd (2 Mo maximum).", details: [] });
      return;
    }
    setImporting(true);
    try {
      const text = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
      const products = parseProductsCsv(text).map((p) => ({ ...p, commerce_id: commerceId }));
      const { error } = await supabase.from("produits").insert(products);
      if (error) {
        // RLS : l'abonnement a pris fin entre l'ouverture de l'écran et l'import.
        throw new CsvImportError(
          error.code === "42501"
            ? "Import refusé : le catalogue est réservé à l'offre Site Pro (19 €/mois)."
            : `L'enregistrement a échoué, aucun produit importé (${error.message}).`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["produits", commerceId] });
      toast.success(
        `${products.length} produit${products.length > 1 ? "s" : ""} importé${products.length > 1 ? "s" : ""}`,
      );
    } catch (error) {
      const message =
        error instanceof CsvImportError
          ? error.message
          : "Le fichier n'a pas pu être lu. Vérifiez qu'il s'agit bien d'un fichier CSV.";
      setImportError({
        message,
        details: error instanceof CsvImportError ? error.details : [],
      });
      toast.error(message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        ref={formRef}
        className={`surface-card scroll-mt-4 space-y-4 p-5 ${editingId ? "ring-2 ring-navy" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (!siteActif) {
            onUpgrade();
            return;
          }
          if (!nom.trim()) return;
          saveMutation.mutate();
        }}
      >
        <h2 className="font-display text-lg font-extrabold text-foreground">
          {editingId ? "Modifier le produit" : "Mon Catalogue de Produits"}
        </h2>

        {editingId ? null : (
          <>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-navy/40 py-3 text-sm font-semibold text-navy hover:bg-secondary">
              <Upload className="h-4 w-4" />
              {importing ? "Import en cours…" : "Importer un fichier CSV"}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                disabled={importing}
                onChange={handleCsvFileChange}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Colonnes attendues : <code>nom</code>, <code>prix</code>, <code>description</code> et,
              en option, <code>photo</code> (adresse web de l'image). Première ligne = en-têtes.
              Séparateur virgule ou point-virgule, export Excel accepté.
            </p>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy hover:underline"
            >
              <Download className="h-3.5 w-3.5" /> Télécharger un modèle CSV
            </button>
            {importError ? (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <p className="font-semibold">{importError.message}</p>
                {importError.details.length > 0 ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
                    {importError.details.slice(0, 10).map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                    {importError.details.length > 10 ? (
                      <li>… et {importError.details.length - 10} autre(s) ligne(s).</li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <span className="h-px flex-1 bg-border" /> ou ajouter manuellement{" "}
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <Field label="Nom du produit" value={nom} onChange={setNom} placeholder="Côte de bœuf" />
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Prix (€)
          </span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={prix}
            onChange={(e) => setPrix(e.target.value)}
            placeholder="24.00"
            className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-navy"
          />
        </label>
        <Field
          label="Description"
          value={description}
          onChange={setDescription}
          placeholder="Maturée 30 jours, origine locale…"
          textarea
        />

        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Photo
          </span>
          {photoUrl ? (
            <div className="relative mt-2 h-24 w-24">
              <img
                src={photoUrl}
                alt=""
                className="h-24 w-24 rounded-xl bg-slate-50 object-contain"
              />
              {/* Vide le champ ; pris en compte à l'ajout ou à l'enregistrement de la modification. */}
              <button
                type="button"
                aria-label="Retirer la photo"
                onClick={() => setPhotoUrl("")}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary">
              <ImageIcon className="h-4 w-4" />
              {uploadingPhoto ? "Envoi…" : "Téléverser"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingPhoto}
                onChange={handlePhotoFileChange}
              />
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {saveMutation.isPending
            ? "Enregistrement…"
            : editingId
              ? "Enregistrer les modifications"
              : "Ajouter au catalogue"}
        </button>
        {editingId ? (
          <button
            type="button"
            onClick={resetForm}
            disabled={saveMutation.isPending}
            className="w-full rounded-xl border border-input bg-card py-3 text-sm font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
          >
            Annuler
          </button>
        ) : null}
      </form>

      <section>
        <h2 className="font-display text-lg font-extrabold text-foreground">
          Produits du catalogue
        </h2>
        <div className="mt-3 space-y-2">
          {produitsQuery.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun produit pour le moment.</p>
          ) : null}
          {produitsQuery.data?.map((p) => (
            <article
              key={p.id}
              className={`surface-card flex items-start gap-3 p-3 ${
                p.id === editingId ? "ring-2 ring-navy" : ""
              }`}
            >
              {p.photo_url ? (
                <img
                  src={p.photo_url}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-lg bg-slate-50 object-contain"
                />
              ) : (
                <Package className="mt-0.5 h-4 w-4 shrink-0 text-navy" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{p.nom}</p>
                <p className="text-xs text-muted-foreground">
                  {p.prix != null ? `${p.prix.toFixed(2)} €` : "Prix non renseigné"}
                </p>
              </div>
              <button
                type="button"
                aria-label={`Modifier ${p.nom}`}
                onClick={() => startEditing(p)}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-navy"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label={`Retirer ${p.nom}`}
                onClick={() => deleteMutation.mutate(p.id)}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-secondary hover:text-promo"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
