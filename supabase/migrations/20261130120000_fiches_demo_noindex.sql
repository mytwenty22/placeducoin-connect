-- Fiches de démonstration (is_demo) : nouvelle règle.
--
-- Avant : is_demo retirait la fiche de la marketplace, de la carte et de la recherche.
-- Désormais : une fiche de démo reste visible partout sur SpotLocal (elle sert aux démonstrations
-- commerciales), mais elle n'est jamais indexée par Google -- balise noindex sur /commerce/$slug
-- et /site/$slug, et exclue de /sitemap.xml (src/lib/seo.ts, src/routes/sitemap[.]xml.ts).
-- Elle reste non revendicable (request_commerce_claim, 20261109120000).

create or replace function public.search_commerces(p_query text, p_limit integer default 100)
returns table (id uuid)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with q as (
    select
      '%' || replace(replace(replace(
        extensions.unaccent(lower(btrim(coalesce(p_query, '')))),
        '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
      length(btrim(coalesce(p_query, ''))) as len
  )
  select c.id
  from public.commerces c, q
  where q.len >= 2
    and extensions.unaccent(lower(c.nom)) ilike q.pattern
  order by c.nom
  limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

revoke all on function public.search_commerces(text, integer) from public;
grant execute on function public.search_commerces(text, integer) to anon, authenticated;

-- Fiches de démonstration commerciale (entreprises fictives).
-- « la Maison M » : adresse web propre, adresse postale complète, présentation finalisée.
update public.commerces
set
  is_demo = true,
  slug = 'la-maison-m',
  adresse = '22 Rue Condillac, 33000 Bordeaux',
  description = $txt$Chez nous, tout commence au lever du jour, bien avant que Bordeaux ne s'éveille. Il y a ce geste précis, répété des milliers de fois, hérité d'un savoir-faire qui se transmet de génération en génération.
La Maison M est née d'une passion simple mais exigeante : celle du travail bien fait et des bons produits. Fondée par notre père en plein centre de Bordeaux, notre boucherie a ouvert ses portes avec une promesse : redonner à la viande ses lettres de noblesse et faire de chaque repas un moment de partage.
Le respect de la terre et de l'animal
Être artisan boucher, c'est d'abord être le trait d'union entre l'éleveur et votre assiette. Nous sélectionnons nos viandes avec rigueur auprès d'éleveurs du Sud-Ouest : bœuf de race limousine maturé dans notre cave, agneau du Sud-Ouest, volailles fermières élevées en plein air. Chaque morceau raconte l'histoire d'un terroir.
L'art de la découpe et du conseil
Pousser la porte de la boutique, c'est entrer dans un lieu de vie et de gourmandise. Derrière le comptoir, notre équipe prépare, ficelle et sublime chaque pièce. Notre plus grande fierté reste le conseil : la cuisson parfaite, l'épice qui fait la différence, la recette qui réchauffe les cœurs.
Aujourd'hui, la Maison M continue d'écrire son histoire grâce à vous. Plus qu'un commerce de quartier, nous sommes les gardiens d'une tradition gourmande et conviviale.
Merci de votre confiance et bon appétit !$txt$
where id = 'aa95dc4e-992d-46c9-8ce8-4963aa46a8ba';

-- « boucherie b » : compte de test, seulement marqué comme démo.
update public.commerces
set is_demo = true
where id = 'cfc20b4b-269b-4d5e-b14f-682f5d4c27c0';
