-- Bannières Standard (99 €/mois) et Sponsor Exclusif (249 €/mois) : abonnements mensuels Stripe
-- sans engagement, au lieu d'un paiement unique par mois calendaire. La bannière d'un abonnement
-- est diffusée dès le paiement, sans date de fin (expires_at null) tant que l'abonnement court ;
-- le webhook Stripe la coupe à l'arrêt de l'abonnement. Le Test (29 € / 7 jours) reste ponctuel.

-- Visible côté Pro pour proposer "Résilier" plutôt que "Annuler" sur une bannière abonnement.
alter table public.banners add column if not exists recurring boolean not null default false;

-- Lien bannière <-> abonnement Stripe : table privée (service_role uniquement), comme
-- commerce_billing -- les identifiants Stripe ne sont jamais exposés dans une table publique.
create table if not exists public.banner_subscriptions (
  banner_id uuid primary key references public.banners (id) on delete cascade,
  commerce_id uuid not null references public.commerces (id) on delete cascade,
  stripe_subscription_id text not null unique,
  created_at timestamptz not null default now()
);
alter table public.banner_subscriptions enable row level security;
revoke all on public.banner_subscriptions from anon, authenticated;

-- Occupation d'un emplacement (département + Haut/Bas de page) sur une fenêtre de diffusion.
-- p_end null = fenêtre ouverte (abonnement). Les réservations du commerce demandeur ne comptent
-- pas : l'exclusivité verrouille l'emplacement pour les *autres* commerçants. Source unique de la
-- règle pour l'Espace Pro (affichage) et les fonctions Stripe (contrôle avant et après paiement).
create or replace function public.banner_slot_usage(
  p_department_code text,
  p_position text,
  p_start timestamptz,
  p_end timestamptz default null,
  p_commerce_id uuid default null
)
returns table (used integer, has_exclusive boolean, max_slots integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(b.id)::integer,
    coalesce(bool_or(b.tier = 'exclusif'), false),
    coalesce(
      (select z.max_active_banners from public.banner_zones z
        where z.department_code = p_department_code limit 1),
      5
    )::integer
  from public.banners b
  join public.villes v on v.slug = b.city_slug
  where v.department_code = p_department_code
    and b.position = p_position
    and b.active
    and (p_end is null or b.starts_at < p_end)
    and (b.expires_at is null or b.expires_at > p_start)
    and (p_commerce_id is null or b.commerce_id is distinct from p_commerce_id);
$$;

grant execute on function public.banner_slot_usage(text, text, timestamptz, timestamptz, uuid)
  to anon, authenticated, service_role;

-- Une bannière abonnement ne peut être coupée que par la résiliation Stripe (fonction
-- cancel-subscription puis webhook) : la désactiver ou la supprimer directement libérerait
-- l'emplacement exclusif alors que l'abonnement continuerait d'être prélevé.
create or replace function public.enforce_banner_owner_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;

  if old.recurring then
    raise exception 'Bannière sur abonnement : utilisez « Résilier l''abonnement » dans l''Espace Pro.'
      using errcode = '42501';
  end if;

  -- Un pro peut seulement annuler sa réservation : aucune autre colonne ne doit bouger, et une
  -- bannière annulée ne peut pas être réactivée (ni sa période prolongée).
  if new.active and not old.active then
    raise exception 'Une bannière annulée ne peut pas être réactivée.' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'active') is distinct from (to_jsonb(old) - 'active') then
    raise exception 'Seule l''annulation d''une bannière est possible depuis l''espace Pro.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop policy if exists "Un pro annule sa propre reservation" on public.banners;
create policy "Un pro annule sa propre reservation"
on public.banners for delete
to authenticated
using (
  not recurring
  and exists (select 1 from public.commerces c where c.id = commerce_id and c.owner_id = auth.uid())
);
