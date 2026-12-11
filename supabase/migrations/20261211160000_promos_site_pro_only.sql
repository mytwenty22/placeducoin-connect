-- Promos et arrivages : avantage exclusif du Site Pro (19 €/mois), jusqu'à 3 actifs à la fois.
-- Sans Site Pro actif (jamais abonné, abonnement terminé, annulé ou remboursé), aucune promo :
-- la publication est refusée par la base et les promos en ligne sont coupées immédiatement à la
-- perte du Site Pro. Les événements restent gratuits et illimités (associations comprises).
-- Le Site Pro offert (pro_offert_emails) garde site_actif = true : il n'est pas concerné.

-- Droits de l'appelant (pas security definer) : current_user doit rester le rôle du client.
create or replace function public.enforce_promos_site_pro()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_site_actif boolean;
  v_actives integer;
begin
  -- Rôles serveur (webhook, coupure automatique ci-dessous) et admins : pas de contrôle.
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;
  -- Un événement, ou une promo qui n'est pas (ou plus) en ligne, n'occupe aucune place.
  if new.kind = 'evenement' or new.valide_jusqu_a <= now() then
    return new;
  end if;
  -- Mise à jour sans changement de type ni de durée (ex. photo) : rien à revérifier.
  if tg_op = 'UPDATE'
    and new.kind is not distinct from old.kind
    and new.valide_jusqu_a is not distinct from old.valide_jusqu_a then
    return new;
  end if;

  -- Verrou par fiche jusqu'à la fin de la transaction : deux publications simultanées ne
  -- peuvent pas dépasser la limite.
  perform pg_advisory_xact_lock(hashtext('promos:' || new.commerce_id::text));

  select c.site_actif into v_site_actif
  from public.commerces c
  where c.id = new.commerce_id;

  if not coalesce(v_site_actif, false) then
    raise exception 'Les promos et arrivages sont réservés au Site Pro (19 €/mois). Activez-le depuis l''onglet Visibilité.'
      using errcode = '42501';
  end if;

  select count(*) into v_actives
  from public.promos p
  where p.commerce_id = new.commerce_id
    and p.kind <> 'evenement'
    and p.valide_jusqu_a > now()
    and p.id is distinct from new.id;
  if v_actives >= 3 then
    raise exception 'Limite de 3 promotions actives atteinte. Supprimez-en une pour en publier une nouvelle.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Nom choisi pour passer après trg_enforce_association_promo_kind (ordre alphabétique), qui force
-- d'abord les publications d'association en événement.
drop trigger if exists trg_promos_site_pro_required on public.promos;
create trigger trg_promos_site_pro_required
before insert or update on public.promos
for each row execute function public.enforce_promos_site_pro();

-- Perte du Site Pro (annulation, fin de période, impayé, remboursement) : les promos et arrivages
-- en ligne sont expirés sur-le-champ, ils disparaissent de la marketplace. L'historique reste.
create or replace function public.expire_promos_on_site_pro_loss()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.promos
  set valide_jusqu_a = now()
  where commerce_id = new.id
    and kind <> 'evenement'
    and valide_jusqu_a > now();
  return null;
end;
$$;

drop trigger if exists trg_expire_promos_on_site_pro_loss on public.commerces;
create trigger trg_expire_promos_on_site_pro_loss
after update of site_actif on public.commerces
for each row
when (old.site_actif and not new.site_actif)
execute function public.expire_promos_on_site_pro_loss();

-- Mise en conformité : promos encore en ligne sur des fiches sans Site Pro.
update public.promos p
set valide_jusqu_a = now()
from public.commerces c
where c.id = p.commerce_id
  and not c.site_actif
  and p.kind <> 'evenement'
  and p.valide_jusqu_a > now();
