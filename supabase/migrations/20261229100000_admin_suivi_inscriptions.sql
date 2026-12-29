-- Tableau de bord « Suivi & Inscriptions » de /admin.
--
-- Statut de validation d'un commerce :
--   avec gérant   identifiant du titulaire vérifié (profiles.verification_status = 'verifie') ;
--   sans gérant   validation manuelle par un admin, enregistrée dans commerce_validations.
-- Jusqu'ici « Valider » n'avait aucun effet sur une fiche sans gérant (pas de profil à mettre à
-- jour). Une fois la fiche revendiquée, c'est l'identifiant du nouveau gérant qui fait foi.
--
-- Table séparée plutôt qu'une colonne de commerces : un pro peut modifier sa propre fiche, et les
-- fiches sont lisibles par tous.

create table if not exists public.commerce_validations (
  commerce_id uuid primary key references public.commerces (id) on delete cascade,
  validated_at timestamptz not null default now(),
  validated_by uuid references auth.users (id) on delete set null
);
alter table public.commerce_validations enable row level security;
revoke all on public.commerce_validations from anon, authenticated;

-- Reprend 20261017150000_admin_fiches.sql : seule l'action 'validate' change.
create or replace function public.admin_set_fiche_status(
  p_commerce_id uuid,
  p_action text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if not public.is_admin() then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;

  select owner_id into v_owner from public.commerces where id = p_commerce_id;
  if not found then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  if p_action = 'validate' then
    -- Validation manuelle (identifiant du titulaire contrôlé à la main, ou fiche sans gérant), et
    -- levée d'une éventuelle suspension.
    if v_owner is null then
      insert into public.commerce_validations (commerce_id, validated_by)
      values (p_commerce_id, auth.uid())
      on conflict (commerce_id) do nothing;
    else
      update public.profiles
      set verification_status = 'verifie', verified_at = now()
      where id = v_owner;
    end if;
    update public.commerces set suspended_at = null, suspension_reason = null
    where id = p_commerce_id;
  elsif p_action = 'suspend' then
    update public.commerces
    set suspended_at = now(), suspension_reason = nullif(btrim(coalesce(p_reason, '')), '')
    where id = p_commerce_id;
  elsif p_action = 'reactivate' then
    update public.commerces set suspended_at = null, suspension_reason = null
    where id = p_commerce_id;
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end if;
end;
$$;

-- Reprend 20261017150000_admin_fiches.sql : verification_status tient compte des fiches sans gérant
-- validées, pour que la liste des fiches et le tableau de bord affichent le même statut.
create or replace function public.admin_list_fiches()
returns table (
  commerce_id uuid,
  nom text,
  slug text,
  trade text,
  category text,
  ville_id uuid,
  ville_nom text,
  adresse text,
  telephone text,
  description text,
  site_actif boolean,
  boost_actif boolean,
  boost_expires_at timestamptz,
  suspended_at timestamptz,
  suspension_reason text,
  created_at timestamptz,
  owner_id uuid,
  email text,
  role text,
  verification_status text,
  siret text,
  rna text,
  legal_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;

  return query
  select
    c.id, c.nom, c.slug, c.trade, c.category::text, c.ville_id, v.nom, c.adresse, c.telephone,
    c.description, c.site_actif, c.boost_actif, c.boost_expires_at, c.suspended_at,
    c.suspension_reason, c.created_at, c.owner_id, u.email::text, p.role::text,
    case
      when c.owner_id is null and cv.commerce_id is not null then 'verifie'
      else p.verification_status
    end,
    p.siret, p.rna, p.legal_name
  from public.commerces c
  left join public.villes v on v.id = c.ville_id
  left join public.profiles p on p.id = c.owner_id
  left join auth.users u on u.id = c.owner_id
  left join public.commerce_validations cv on cv.commerce_id = c.id
  order by c.created_at desc;
end;
$$;

-- Données du tableau de bord, en un seul objet jsonb : l'API plafonne une réponse à 1000 lignes.
-- Hors périmètre : associations, fiches de démonstration, fiches sans gérant masquées du site.
--   inscrit_le   date de rattachement au gérant pour une fiche revendiquée, sinon de création ;
--   source       'admin' si la fiche a été ajoutée par l'équipe (sans gérant, ou revendiquée
--                depuis), 'direct' si le commerçant l'a créée depuis l'Espace Pro.
create or replace function public.admin_suivi_inscriptions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'utilisateurs', (select count(*) from auth.users),
    'promos', (
      select count(*)
      from public.promos pr
      join public.commerces c on c.id = pr.commerce_id
      where pr.kind in ('promo', 'arrivage') and not c.is_demo
    ),
    'commerces', (
      select coalesce(jsonb_agg(to_jsonb(f) order by f.inscrit_le desc, f.id), '[]'::jsonb)
      from (
        select
          c.id, c.nom, c.trade, c.category::text as category, c.telephone,
          u.email::text as email,
          c.owner_id is not null as a_un_gerant,
          coalesce(r.approved_at, c.created_at) as inscrit_le,
          case when c.owner_id is null or r.approved_at is not null then 'admin' else 'direct' end
            as source,
          case
            when c.owner_id is null then cv.commerce_id is not null
            else coalesce(p.verification_status = 'verifie', false)
          end as valide,
          c.suspended_at is not null as suspendu
        from public.commerces c
        left join public.profiles p on p.id = c.owner_id
        left join auth.users u on u.id = c.owner_id
        left join public.commerce_validations cv on cv.commerce_id = c.id
        left join lateral (
          select max(cr.reviewed_at) as approved_at
          from public.claim_requests cr
          where cr.commerce_id = c.id and cr.user_id = c.owner_id and cr.status = 'approved'
        ) r on true
        where not c.is_demo
          and (c.masquee_at is null or c.owner_id is not null)
          and p.role::text is distinct from 'association'
      ) f
    )
  );
end;
$$;

revoke all on function public.admin_suivi_inscriptions() from public, anon;
grant execute on function public.admin_suivi_inscriptions() to authenticated;
