-- Vérifications de comportement après rejeu des migrations. Chaque bloc écrit un résultat dans
-- check_results ; les erreurs attendues sont rattrapées.
create table public.check_results (name text, ok boolean, detail text);
grant all on public.check_results to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'attaquant@test'),
  ('00000000-0000-0000-0000-00000000000b', 'pro@test'),
  ('00000000-0000-0000-0000-00000000000c', 'autre@test');
insert into public.villes (id, nom, slug) values ('00000000-0000-0000-0000-0000000000f1', 'Testville', 'testville');

-- 1. Un utilisateur ne peut pas se créer un profil admin.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin');
  insert into public.check_results values ('profil admin refusé', false, 'insertion acceptée');
exception when others then
  insert into public.check_results values ('profil admin refusé', true, sqlerrm);
end $$;

-- 2. Un utilisateur peut toujours créer et modifier son profil pro (upsert de l'inscription).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000b', 'pro')
    on conflict (id) do update set role = excluded.role;
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000b', 'pro')
    on conflict (id) do update set siret = '73282932000074';
  insert into public.check_results values ('profil pro créé puis modifié', true,
    (select siret from public.profiles where id = '00000000-0000-0000-0000-00000000000b'));
exception when others then
  insert into public.check_results values ('profil pro créé puis modifié', false, sqlerrm);
end $$;
reset role;

-- Fixtures : un commerce et une bannière du pro b.
insert into public.commerces (id, owner_id, ville_id, slug, nom, trade, category, site_actif)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000b',
        '00000000-0000-0000-0000-0000000000f1', 'test-shop', 'Test Shop', 'Boulangerie', 'bouche', true);
insert into public.banners (id, city_slug, image_url, commerce_id, position, tier, active)
values ('00000000-0000-0000-0000-0000000000b1', 'testville', 'https://x/img.png',
        '00000000-0000-0000-0000-0000000000c1', 'top', 'standard', true);

-- 3. Le pro annule sa bannière ; un autre compte ne peut pas.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
update public.banners set active = false where id = '00000000-0000-0000-0000-0000000000b1';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into public.check_results values ('bannière intacte après tentative d''un tiers', true, null);
reset role;
update public.check_results set ok = (select active from public.banners where id = '00000000-0000-0000-0000-0000000000b1')
  where name = 'bannière intacte après tentative d''un tiers';
set role authenticated;
update public.banners set active = false where id = '00000000-0000-0000-0000-0000000000b1';
reset role;
insert into public.check_results values ('bannière annulée par son pro',
  (select not active from public.banners where id = '00000000-0000-0000-0000-0000000000b1'), null);

-- 4. Le pro (Site Pro) ajoute un produit sans prix.
set role authenticated;
do $$ begin
  insert into public.produits (commerce_id, nom, prix) values ('00000000-0000-0000-0000-0000000000c1', 'Sans prix', null);
  insert into public.check_results values ('produit sans prix accepté', true, null);
exception when others then
  insert into public.check_results values ('produit sans prix accepté', false, sqlerrm);
end $$;
reset role;

-- 5. Catégorie invalide refusée.
do $$ begin
  update public.commerces set category = 'nimporte' where id = '00000000-0000-0000-0000-0000000000c1';
  insert into public.check_results values ('catégorie invalide refusée', false, 'acceptée');
exception when check_violation then
  insert into public.check_results values ('catégorie invalide refusée', true, sqlerrm);
end $$;

-- 6. Supprimer la fiche supprime ses bannières et ses produits.
delete from public.commerces where id = '00000000-0000-0000-0000-0000000000c1';
insert into public.check_results values ('suppression en cascade',
  not exists (select 1 from public.banners where id = '00000000-0000-0000-0000-0000000000b1')
  and not exists (select 1 from public.produits where nom = 'Sans prix'), null);

-- 7. Site Pro offert (pro_offert_emails) : forcé pour le compte confirmé de la liste, jamais pour
--    les autres ; la liste reste illisible côté client.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000000d', 'Createur@Test', now()),
  ('00000000-0000-0000-0000-00000000000e', 'nonconfirme@test', null);
insert into public.pro_offert_emails (email) values ('createur@test'), ('nonconfirme@test');
insert into public.commerces (id, owner_id, ville_id, slug, nom, trade, category, site_actif) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-00000000000d',
   '00000000-0000-0000-0000-0000000000f1', 'createur-shop', 'Créateur', 'Boutique', 'boutiques', false),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000e',
   '00000000-0000-0000-0000-0000000000f1', 'nonconfirme-shop', 'Non confirmé', 'Boutique', 'boutiques', false),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-00000000000b',
   '00000000-0000-0000-0000-0000000000f1', 'pro-shop', 'Pro', 'Boutique', 'boutiques', false);
insert into public.check_results values ('Site Pro offert actif à la création',
  (select site_actif from public.commerces where id = '00000000-0000-0000-0000-0000000000c2'), null);
insert into public.check_results values ('Site Pro non offert sans e-mail confirmé',
  (select not site_actif from public.commerces where id = '00000000-0000-0000-0000-0000000000c3'), null);
-- Annulation côté serveur (cancel-subscription, webhook Stripe) : reste actif.
update public.commerces set site_actif = false where id = '00000000-0000-0000-0000-0000000000c2';
insert into public.check_results values ('Site Pro offert maintenu après annulation',
  (select site_actif from public.commerces where id = '00000000-0000-0000-0000-0000000000c2'), null);
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
insert into public.check_results values ('mon_pro_offert vrai pour le créateur', public.mon_pro_offert(), null);
do $$ begin
  perform 1 from public.pro_offert_emails;
  insert into public.check_results values ('liste pro_offert_emails illisible', false, 'lecture acceptée');
exception when others then
  insert into public.check_results values ('liste pro_offert_emails illisible', true, sqlerrm);
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into public.check_results values ('mon_pro_offert faux pour un autre pro', not public.mon_pro_offert(), null);
insert into public.check_results values ('has_pro_offert d''un tiers non divulgué',
  not public.has_pro_offert('00000000-0000-0000-0000-00000000000d'), null);
do $$ begin
  update public.commerces set site_actif = true where id = '00000000-0000-0000-0000-0000000000c4';
  insert into public.check_results values ('Site Pro toujours refusé sans Stripe', false, 'activation acceptée');
exception when others then
  insert into public.check_results values ('Site Pro toujours refusé sans Stripe', true, sqlerrm);
end $$;
select set_config('request.jwt.claim.role', '', false);
reset role;

-- 8. Suivi & Inscriptions : réservé aux admins ; « Valider » marche avec et sans gérant.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000ad', 'admin@test');
insert into public.profiles (id, role) values ('00000000-0000-0000-0000-0000000000ad', 'admin');
insert into public.commerces (id, owner_id, ville_id, slug, nom, trade, category, claimed, is_demo) values
  ('00000000-0000-0000-0000-0000000000c5', null, '00000000-0000-0000-0000-0000000000f1',
   'sans-gerant', 'Sans gérant', 'Boucher', 'bouche', false, false),
  ('00000000-0000-0000-0000-0000000000c6', null, '00000000-0000-0000-0000-0000000000f1',
   'demo', 'Démo', 'Boucher', 'bouche', false, true),
  ('00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-00000000000c',
   '00000000-0000-0000-0000-0000000000f1', 'revendiquee', 'Revendiquée', 'Boucher', 'bouche', true, false);
insert into public.claim_requests (commerce_id, user_id, contact_name, phone, siret, status, reviewed_at)
values ('00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-00000000000c',
        'Autre', '0556000001', '73282932000074', 'approved', now() + interval '1 day');
create table public.suivi_avant (id uuid, source text, valide boolean, n bigint);
create table public.suivi_apres (id uuid, valide boolean);
grant all on public.suivi_avant, public.suivi_apres to authenticated;
set role authenticated;
do $$ begin
  perform public.admin_suivi_inscriptions();
  insert into public.check_results values ('suivi refusé à un pro', false, 'lecture acceptée');
exception when insufficient_privilege then
  insert into public.check_results values ('suivi refusé à un pro', true, sqlerrm);
end $$;
do $$ begin
  perform public.admin_list_utilisateurs();
  insert into public.check_results values ('utilisateurs refusés à un pro', false, 'lecture acceptée');
exception when insufficient_privilege then
  insert into public.check_results values ('utilisateurs refusés à un pro', true, sqlerrm);
end $$;
do $$ begin
  insert into public.commerce_validations (commerce_id) values ('00000000-0000-0000-0000-0000000000c4');
  insert into public.check_results values ('auto-validation refusée', false, 'écriture acceptée');
exception when insufficient_privilege then
  insert into public.check_results values ('auto-validation refusée', true, sqlerrm);
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ad', false);
insert into suivi_avant
  select (e->>'id')::uuid, e->>'source', (e->>'valide')::boolean, n
  from jsonb_array_elements(public.admin_suivi_inscriptions()->'commerces') with ordinality as t(e, n);
select public.admin_set_fiche_status('00000000-0000-0000-0000-0000000000c5', 'validate');
select public.admin_set_fiche_status('00000000-0000-0000-0000-0000000000c4', 'validate');
insert into suivi_apres
  select (e->>'id')::uuid, (e->>'valide')::boolean
  from jsonb_array_elements(public.admin_suivi_inscriptions()->'commerces') as t(e);
insert into public.check_results values
  ('suivi : démo exclue', not exists (select 1 from suivi_avant where id::text like '%c6'), null),
  ('suivi : inscription la plus récente en premier',
    (select id::text like '%c7' from suivi_avant where n = 1), null),
  ('suivi : sources', (select string_agg(source, ',' order by id) from suivi_avant
    where right(id::text, 2) in ('c4', 'c5', 'c7')) = 'direct,admin,admin', null),
  ('suivi : en attente avant validation', (select bool_and(not valide) from suivi_avant), null),
  ('validation manuelle avec et sans gérant',
    (select bool_and(valide) from suivi_apres where right(id::text, 2) in ('c4', 'c5')), null),
  ('statut identique dans la liste des fiches',
    (select verification_status = 'verifie' from public.admin_list_fiches()
      where commerce_id = '00000000-0000-0000-0000-0000000000c5'), null);
insert into public.check_results
  select 'utilisateurs : types et noms',
    jsonb_path_exists(l, '$[*] ? (@.email == "admin@test" && @.type == "admin")')
    and jsonb_path_exists(l, '$[*] ? (@.email == "pro@test" && @.type == "pro" && @.nom == "Pro")')
    and jsonb_path_exists(l, '$[*] ? (@.email == "attaquant@test" && @.type == "client")')
    and jsonb_array_length(l) = (public.admin_suivi_inscriptions()->>'utilisateurs')::int, null
  from (select public.admin_list_utilisateurs() as l) t;
reset role;

select * from public.check_results;
