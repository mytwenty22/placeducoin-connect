import { describe, expect, it } from "vitest";
import {
  categorieOf,
  countByCategorie,
  countInscrits,
  filterByCarte,
  type SuiviCommerce,
} from "../src/lib/admin-suivi";

const commerce = (patch: Partial<SuiviCommerce>): SuiviCommerce => ({
  id: "1",
  nom: "Test",
  trade: null,
  category: "bouche",
  telephone: null,
  email: null,
  a_un_gerant: true,
  inscrit_le: "2026-12-28T10:00:00Z",
  source: "direct",
  valide: false,
  suspendu: false,
  ...patch,
});

describe("categorieOf", () => {
  it("regroupe les variantes d'un même métier", () => {
    const cases: [string, string][] = [
      ["Boucher", "Boucherie"],
      ["boucherie artisanale", "Boucherie"],
      ["Boucherie - Charcuterie", "Boucherie"],
      ["Charcutier / Boucher", "Charcuterie"],
      ["Poissonnier", "Poissonnerie"],
      ["Épicier / Fromager", "Épicerie fine"],
      ["Pâtissier", "Pâtisserie"],
      ["Prêt-à-porter", "Prêt-à-porter"],
      ["Libraire", "Librairie"],
    ];
    for (const [trade, label] of cases) expect(categorieOf(commerce({ trade }))).toBe(label);
  });

  it("garde un métier inconnu tel quel et retombe sur le rayon sans métier", () => {
    expect(categorieOf(commerce({ trade: " cordonnier " }))).toBe("Cordonnier");
    expect(categorieOf(commerce({ trade: "" }))).toBe("Alimentation & Bouche");
  });
});

describe("compteurs", () => {
  it("trie les catégories par nombre de commerces", () => {
    expect(
      countByCategorie([
        commerce({ trade: "Poissonnier" }),
        commerce({ trade: "Boucher" }),
        commerce({ trade: "Boucherie" }),
      ]),
    ).toEqual([
      ["Boucherie", 2],
      ["Poissonnerie", 1],
    ]);
  });

  it("filtre le tableau comme les cartes : gérant obligatoire, puis 7 derniers jours", () => {
    const now = Date.parse("2026-12-29T10:00:00Z");
    const rows = [
      commerce({ id: "recent" }),
      commerce({ id: "ancien", inscrit_le: "2026-12-01T10:00:00Z" }),
      commerce({ id: "importe", a_un_gerant: false, source: "admin" }),
      commerce({ id: "revendique", source: "admin" }),
    ];
    const ids = (carte: Parameters<typeof filterByCarte>[1]) =>
      filterByCarte(rows, carte, now).map((c) => c.id);
    expect(ids(null)).toHaveLength(4);
    expect(ids("inscrits")).toEqual(["recent", "ancien", "revendique"]);
    expect(ids("nouveaux")).toEqual(["recent", "revendique"]);
  });

  it("ne compte pas les fiches sans gérant parmi les inscrits", () => {
    const now = Date.parse("2026-12-29T10:00:00Z");
    expect(
      countInscrits(
        [
          commerce({}),
          commerce({ inscrit_le: "2026-12-01T10:00:00Z" }),
          commerce({ a_un_gerant: false, source: "admin" }),
        ],
        now,
      ),
    ).toEqual({ total: 2, nouveaux: 1, sansGerant: 1 });
  });
});
