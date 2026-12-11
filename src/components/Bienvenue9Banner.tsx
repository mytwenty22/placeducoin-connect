import { useState } from "react";
import { Rocket, X } from "lucide-react";

// Masqué par le commerçant : réaffiché au bout de 7 jours, tant que l'offre reste valable.
const HIDE_DURATION_MS = 7 * 24 * 3600 * 1000;

function hiddenKey(commerceId: string) {
  return `spotlocal:bienvenue9-masque:${commerceId}`;
}

function isHidden(commerceId: string) {
  try {
    const hiddenAt = Number(localStorage.getItem(hiddenKey(commerceId)));
    return Number.isFinite(hiddenAt) && Date.now() - hiddenAt < HIDE_DURATION_MS;
  } catch {
    return false;
  }
}

/**
 * Bandeau d'offre de lancement en haut de l'Espace Pro : Site Pro (19 €/mois) à 9 € le premier
 * mois avec BIENVENUE9. L'éligibilité (compte autonome, sans Site Pro actif, code jamais utilisé)
 * est décidée par l'appelant via mon_offre_bienvenue9() ; le serveur la revérifie au paiement.
 */
export function Bienvenue9Banner({
  commerceId,
  pending,
  paymentLocked,
  onActivate,
  onCompleteSiret,
}: {
  commerceId: string;
  pending: boolean;
  /** SIRET manquant : le paiement est bloqué, on renvoie vers le formulaire SIRET. */
  paymentLocked: boolean;
  onActivate: () => void;
  onCompleteSiret: () => void;
}) {
  const [hidden, setHidden] = useState(() => isHidden(commerceId));
  if (hidden) return null;

  function hide() {
    try {
      localStorage.setItem(hiddenKey(commerceId), String(Date.now()));
    } catch {
      // Stockage indisponible (navigation privée) : masqué pour cette visite seulement.
    }
    setHidden(true);
  }

  return (
    <aside
      aria-label="Offre de lancement Site Pro"
      className="relative mt-3 rounded-xl border border-mairie/30 bg-mairie/5 p-3 pr-9 sm:flex sm:items-center sm:gap-3"
    >
      <Rocket className="hidden h-5 w-5 shrink-0 text-mairie sm:block" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-foreground">
          Site web sur mesure + jusqu'à 3 offres simultanées :{" "}
          <span className="text-mairie">9 € le 1er mois</span>{" "}
          <span className="text-muted-foreground line-through">19 €</span> avec le code{" "}
          <span className="rounded bg-card px-1.5 py-0.5 font-mono text-xs font-bold">
            BIENVENUE9
          </span>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Puis 19 €/mois automatiquement, sans engagement : votre site et vos offres sont conservés.
        </p>
      </div>
      <button
        type="button"
        disabled={pending}
        onClick={paymentLocked ? onCompleteSiret : onActivate}
        className="mt-2 w-full shrink-0 rounded-lg bg-mairie px-3 py-2 text-xs font-bold text-mairie-foreground disabled:opacity-60 sm:mt-0 sm:w-auto"
      >
        {pending ? "Redirection…" : paymentLocked ? "Renseigner mon SIRET" : "Essayer pour 9 €"}
      </button>
      <button
        type="button"
        onClick={hide}
        aria-label="Masquer l'offre"
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-secondary"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </aside>
  );
}
