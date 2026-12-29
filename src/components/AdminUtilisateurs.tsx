import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Utilisateur } from "@/lib/admin-suivi";
import { supabase } from "@/lib/supabase";

const ROWS_STEP = 50;

const TYPE_LABELS: Record<string, string> = {
  client: "Client",
  pro: "Commerçant",
  association: "Association",
  mairie: "Mairie",
  admin: "Admin",
};

async function fetchUtilisateurs(): Promise<Utilisateur[]> {
  const { data, error } = await supabase.rpc("admin_list_utilisateurs");
  if (error) throw new Error(error.message);
  return data as Utilisateur[];
}

/** Panneau ouvert par la carte « Utilisateurs » : tous les comptes, du plus récent au plus ancien. */
export function AdminUtilisateurs({ onClose }: { onClose: () => void }) {
  const [limit, setLimit] = useState(ROWS_STEP);
  const query = useQuery({ queryKey: ["admin-utilisateurs"], queryFn: fetchUtilisateurs });
  const users = query.data ?? [];

  return (
    <section aria-label="Utilisateurs inscrits" className="surface-card mt-2 overflow-hidden">
      <div className="flex items-center justify-between gap-2 p-4">
        <h3 className="font-display text-base font-extrabold text-foreground">
          Utilisateurs inscrits
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary/70"
        >
          <X className="h-3.5 w-3.5" /> Fermer
        </button>
      </div>

      {query.isLoading ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">Chargement…</p>
      ) : null}
      {query.isError ? (
        <p className="px-4 pb-4 text-sm text-destructive">{(query.error as Error).message}</p>
      ) : null}

      {query.data ? (
        <div className="max-h-[28rem] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date d'inscription</TableHead>
                <TableHead>Email / Nom</TableHead>
                <TableHead>Type de compte</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.slice(0, limit).map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {new Date(u.inscrit_le).toLocaleDateString("fr-FR")}
                  </TableCell>
                  <TableCell>
                    <p className="font-semibold text-foreground">{u.email ?? u.nom ?? "—"}</p>
                    {u.email && u.nom ? <p className="text-muted-foreground">{u.nom}</p> : null}
                  </TableCell>
                  <TableCell>{TYPE_LABELS[u.type] ?? u.type}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {users.length > limit ? (
            <button
              type="button"
              onClick={() => setLimit(limit + ROWS_STEP)}
              className="w-full bg-secondary py-2.5 text-sm font-semibold text-foreground hover:bg-secondary/70"
            >
              Afficher plus ({users.length - limit} restants)
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
