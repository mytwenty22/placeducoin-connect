import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgeCheck, LayoutDashboard } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  categorieOf,
  countByCategorie,
  countInscrits,
  type Suivi,
  type SuiviCommerce,
} from "@/lib/admin-suivi";
import { publicPhone } from "@/lib/phone";
import { supabase } from "@/lib/supabase";

const SUIVI_KEY = ["admin-suivi"];
const ROWS_STEP = 50;

async function fetchSuivi(): Promise<Suivi> {
  const { data, error } = await supabase.rpc("admin_suivi_inscriptions");
  if (error) throw new Error(error.message);
  return data as Suivi;
}

/** Tableau de bord « Suivi & Inscriptions » : compteurs, puis commerçants du plus récent au plus ancien. */
export function AdminSuivi() {
  const queryClient = useQueryClient();
  const [pendingOnly, setPendingOnly] = useState(false);
  const [categorie, setCategorie] = useState("");
  const [limit, setLimit] = useState(ROWS_STEP);

  const suiviQuery = useQuery({ queryKey: SUIVI_KEY, queryFn: fetchSuivi });

  const validateMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("admin_set_fiche_status", {
        p_commerce_id: id,
        p_action: "validate",
        p_reason: null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Commerce validé");
      void queryClient.invalidateQueries({ queryKey: SUIVI_KEY });
      void queryClient.invalidateQueries({ queryKey: ["admin-fiches"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const commerces = useMemo(() => suiviQuery.data?.commerces ?? [], [suiviQuery.data]);
  const inscrits = useMemo(() => countInscrits(commerces), [commerces]);
  const categories = useMemo(() => countByCategorie(commerces), [commerces]);
  const inCategorie = useMemo(
    () => (categorie ? commerces.filter((c) => categorieOf(c) === categorie) : commerces),
    [commerces, categorie],
  );
  const pending = useMemo(() => inCategorie.filter((c) => !c.valide), [inCategorie]);
  const visible = pendingOnly ? pending : inCategorie;

  const selectCategorie = (value: string) => {
    setCategorie(value);
    setLimit(ROWS_STEP);
  };
  const selectPending = (value: boolean) => {
    setPendingOnly(value);
    setLimit(ROWS_STEP);
  };

  return (
    <section>
      <div className="flex items-center gap-2">
        <LayoutDashboard className="h-5 w-5 text-navy" />
        <h2 className="font-display text-lg font-extrabold text-foreground">
          Suivi & Inscriptions
        </h2>
      </div>

      {suiviQuery.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">Chargement…</p>
      ) : null}
      {suiviQuery.isError ? (
        <p className="mt-4 text-sm text-destructive">{(suiviQuery.error as Error).message}</p>
      ) : null}

      {suiviQuery.data ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <StatCard
              label="Commerçants inscrits"
              value={inscrits.total}
              hint={`+ ${inscrits.sansGerant.toLocaleString("fr-FR")} fiches sans gérant`}
            />
            <StatCard label="Nouveaux inscrits" value={inscrits.nouveaux} hint="7 derniers jours" />
            <StatCard
              label="Utilisateurs"
              value={suiviQuery.data.utilisateurs}
              hint="Tous comptes confondus"
            />
            <StatCard
              label="Promos publiées"
              value={suiviQuery.data.promos}
              hint="En cours et expirées"
            />
          </div>

          <div className="surface-card mt-2 p-4">
            <p className="text-xs font-semibold text-muted-foreground">
              Commerces par catégorie (fiches sans gérant comprises)
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {categories.map(([label, count]) => (
                <Chip
                  key={label}
                  active={categorie === label}
                  onClick={() => selectCategorie(categorie === label ? "" : label)}
                >
                  {label} · {count}
                </Chip>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip active={!pendingOnly} onClick={() => selectPending(false)}>
              Tous · {inCategorie.length}
            </Chip>
            <Chip active={pendingOnly} onClick={() => selectPending(true)}>
              En attente · {pending.length}
            </Chip>
            <select
              value={categorie}
              onChange={(e) => selectCategorie(e.target.value)}
              aria-label="Filtrer par catégorie"
              className="rounded-xl border border-input bg-card px-3 py-2 text-sm outline-none focus:border-navy sm:ml-auto"
            >
              <option value="">Toutes les catégories</option>
              {categories.map(([label]) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {visible.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Aucun commerce ne correspond à ces filtres.
            </p>
          ) : (
            <div className="surface-card mt-3 overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Commerce</TableHead>
                    <TableHead>Catégorie</TableHead>
                    <TableHead>Email / Téléphone</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead>
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.slice(0, limit).map((c) => (
                    <CommerceRow
                      key={c.id}
                      commerce={c}
                      busy={validateMutation.isPending}
                      onValidate={() => validateMutation.mutate(c.id)}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {visible.length > limit ? (
            <button
              type="button"
              onClick={() => setLimit(limit + ROWS_STEP)}
              className="mt-3 w-full rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground hover:bg-secondary/70"
            >
              Afficher plus ({visible.length - limit} restants)
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function CommerceRow({
  commerce: c,
  busy,
  onValidate,
}: {
  commerce: SuiviCommerce;
  busy: boolean;
  onValidate: () => void;
}) {
  const phone = publicPhone(c.telephone);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap tabular-nums">
        {new Date(c.inscrit_le).toLocaleDateString("fr-FR")}
      </TableCell>
      <TableCell className="min-w-36 font-semibold text-foreground">{c.nom}</TableCell>
      <TableCell>{categorieOf(c)}</TableCell>
      <TableCell>
        {c.email ? <p>{c.email}</p> : null}
        {phone ? <p className="whitespace-nowrap text-muted-foreground">{phone}</p> : null}
        {!c.email && !phone ? "—" : null}
      </TableCell>
      <TableCell>{c.source === "admin" ? "Admin" : "Inscription directe"}</TableCell>
      <TableCell>
        <span
          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
            c.valide ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
          }`}
        >
          {c.valide ? "Validé" : "En attente"}
        </span>
        {c.suspendu ? <p className="mt-1 text-[11px] text-red-700">Fiche suspendue</p> : null}
      </TableCell>
      <TableCell>
        {/* Valider lèverait aussi la suspension : pour une fiche suspendue, passer par la liste des fiches. */}
        {!c.valide && !c.suspendu ? (
          <button
            type="button"
            disabled={busy}
            onClick={onValidate}
            aria-label={`Valider ${c.nom}`}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <BadgeCheck className="h-3.5 w-3.5" /> Valider
          </button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

function StatCard({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="surface-card p-4">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold text-foreground">
        {value.toLocaleString("fr-FR")}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
        active
          ? "border-transparent bg-navy text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary"
      }`}
    >
      {children}
    </button>
  );
}
