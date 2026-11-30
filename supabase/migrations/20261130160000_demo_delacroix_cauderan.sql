-- Fiche de démonstration Boucherie Delacroix (20261130140000) : la présentation situait la
-- boutique « en centre-ville » alors qu'elle est à Caudéran, quartier résidentiel de Bordeaux.
update public.commerces
set description = replace(
  description,
  'C’est à ce moment-là que la boutique s’installe en centre-ville, devenant un lieu de rencontre incontournable pour les amateurs de belle viande.',
  'C’est à ce moment-là que la boutique s’installe à Caudéran, avenue Charles de Gaulle, et devient le rendez-vous des familles du quartier et des amateurs de belle viande.'
)
where id = 'cfc20b4b-269b-4d5e-b14f-682f5d4c27c0'
  and is_demo;
