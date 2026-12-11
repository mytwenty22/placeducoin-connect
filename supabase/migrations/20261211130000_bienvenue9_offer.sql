-- Offre de lancement BIENVENUE9 (Site Pro : 1er mois à 9 € au lieu de 19 €), une seule fois par
-- commerce. Le webhook Stripe note la première utilisation ; create-checkout-session refuse
-- ensuite tout code promo sur le Site Pro de ce commerce, et le bandeau de l'Espace Pro disparaît.
alter table public.commerce_billing add column if not exists bienvenue9_used_at timestamptz;

-- Bandeau BIENVENUE9 de l'Espace Pro : compte autonome (Site Pro non offert), sans abonnement
-- Site Pro actif, n'ayant jamais utilisé le code. commerce_billing reste privée : seul ce
-- booléen est exposé, et uniquement pour le commerce de l'utilisateur connecté.
create or replace function public.mon_offre_bienvenue9()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select auth.uid() is not null
    and not public.has_pro_offert(auth.uid())
    and exists (
      select 1
      from public.commerces c
      left join public.commerce_billing b on b.commerce_id = c.id
      where c.owner_id = auth.uid()
        and not c.site_actif
        and b.bienvenue9_used_at is null
    );
$$;
revoke execute on function public.mon_offre_bienvenue9() from public, anon;
grant execute on function public.mon_offre_bienvenue9() to authenticated;
