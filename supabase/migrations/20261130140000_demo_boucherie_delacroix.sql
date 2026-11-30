-- Fiche de démonstration « boucherie b » (is_demo, 20261130120000) : nom et adresse crédibles.
-- Le nom reprend la famille Delacroix déjà racontée dans sa présentation. Adresse web propre :
-- /commerce/boucherie-delacroix (l'ancienne /commerce/boucherie-b ne répond plus).
update public.commerces
set
  nom = 'Boucherie Delacroix',
  slug = 'boucherie-delacroix',
  trade = 'Boucher',
  adresse = '26 Avenue Charles de Gaulle, 33200 Bordeaux',
  code_postal = '33200',
  -- Base Adresse Nationale (api-adresse.data.gouv.fr), au numéro.
  latitude = 44.848741,
  longitude = -0.59902
where id = 'cfc20b4b-269b-4d5e-b14f-682f5d4c27c0'
  and is_demo;
