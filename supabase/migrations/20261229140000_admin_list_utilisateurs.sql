-- Liste des comptes, ouverte depuis la carte « Utilisateurs » de « Suivi & Inscriptions » (/admin).
-- Un seul objet jsonb, comme admin_suivi_inscriptions : l'API plafonne une réponse à 1000 lignes.
--   type  rôle du profil ; à défaut le type choisi à l'inscription Pro (profil créé à la première
--         connexion seulement), sinon client. Valeur d'affichage : ne donne aucun droit.
--   nom   nom du compte s'il est connu, sinon celui du commerce géré ou de la commune (mairie).

create or replace function public.admin_list_utilisateurs()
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

  return (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.inscrit_le desc, t.id), '[]'::jsonb)
    from (
      select
        u.id,
        u.created_at as inscrit_le,
        u.email::text as email,
        coalesce(
          nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
          (select c.nom from public.commerces c where c.owner_id = u.id
            order by c.created_at, c.id limit 1),
          case when p.role::text = 'mairie' then v.nom end
        ) as nom,
        coalesce(
          p.role::text,
          case when u.raw_user_meta_data ->> 'account_type' in ('pro', 'association')
            then u.raw_user_meta_data ->> 'account_type' end,
          'client'
        ) as type
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.villes v on v.id = p.ville_id
    ) t
  );
end;
$$;

revoke all on function public.admin_list_utilisateurs() from public, anon;
grant execute on function public.admin_list_utilisateurs() to authenticated;
