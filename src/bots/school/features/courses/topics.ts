/** A course subject: unique slug, French label (also the Wikipedia search term) and category */
export type Topic = {
  readonly slug: string;
  readonly label: string;
  readonly category: string;
};

const topic = (category: string, entries: readonly (readonly [string, string])[]): Topic[] => entries.map(([slug, label]) => ({ slug, label, category }));

/** The home catalogue: a course topic is used once, ever */
export const TOPICS: readonly Topic[] = [
  ...topic("histoire", [
    ["napoleon", "Napoléon Ier"],
    ["revolution-francaise", "Révolution française"],
    ["guerre-froide", "Guerre froide"],
    ["egypte-antique", "Égypte antique"],
    ["route-de-la-soie", "Route de la soie"],
    ["empire-romain", "Empire romain"],
    ["moyen-age", "Moyen Âge"],
    ["renaissance", "Renaissance"],
    ["premiere-guerre-mondiale", "Première Guerre mondiale"],
    ["seconde-guerre-mondiale", "Seconde Guerre mondiale"],
    ["louis-xiv", "Louis XIV"],
    ["jeanne-d-arc", "Jeanne d'Arc"],
    ["grece-antique", "Grèce antique"],
    ["decolonisation", "Décolonisation"]
  ]),
  ...topic("geographie", [
    ["amazonie", "Forêt amazonienne"],
    ["himalaya", "Himalaya"],
    ["sahara", "Sahara"],
    ["pole-nord", "Arctique"],
    ["mediterranee", "Mer Méditerranée"],
    ["japon", "Japon"],
    ["canal-de-panama", "Canal de Panama"],
    ["grande-barriere-de-corail", "Grande Barrière de corail"],
    ["alpes", "Alpes"],
    ["nil", "Nil"],
    ["islande", "Islande"]
  ]),
  ...topic("sciences", [
    ["trous-noirs", "Trou noir"],
    ["adn", "Acide désoxyribonucléique"],
    ["volcans", "Volcan"],
    ["abeilles", "Abeille"],
    ["climat", "Changement climatique"],
    ["fusees", "Fusée"],
    ["systeme-solaire", "Système solaire"],
    ["photosynthese", "Photosynthèse"],
    ["tectonique-des-plaques", "Tectonique des plaques"],
    ["evolution", "Évolution des espèces"],
    ["dinosaures", "Dinosaures"],
    ["tremblements-de-terre", "Séisme"],
    ["lumiere", "Lumière"],
    ["electricite", "Électricité"],
    ["vaccins", "Vaccination"],
    ["oceans", "Océan"],
    ["gravite", "Gravité"]
  ]),
  ...topic("technologie", [
    ["ia-generatives", "Intelligence artificielle générative"],
    ["data-centers", "Centre de données"],
    ["histoire-d-internet", "Histoire d'Internet"],
    ["cryptographie", "Cryptographie"],
    ["ordinateur-quantique", "Calcul quantique"],
    ["batteries", "Batterie électrique"],
    ["energie-solaire", "Énergie solaire"],
    ["gps", "Système de positionnement par satellites"],
    ["imprimerie", "Imprimerie"],
    ["robotique", "Robotique"],
    ["jeux-video", "Histoire du jeu vidéo"],
    ["reseaux-sociaux", "Réseau social"]
  ]),
  ...topic("francais", [
    ["participe-passe", "Accord du participe passé"],
    ["figures-de-style", "Figure de style"],
    ["moliere", "Molière"],
    ["poesie", "Poésie"],
    ["victor-hugo", "Victor Hugo"],
    ["fables-de-la-fontaine", "Jean de La Fontaine"],
    ["subjonctif", "Subjonctif"],
    ["roman", "Roman"],
    ["theatre", "Théâtre"],
    ["etymologie", "Étymologie"],
    ["academie-francaise", "Académie française"]
  ]),
  ...topic("maths", [
    ["nombres-premiers", "Nombre premier"],
    ["pythagore", "Théorème de Pythagore"],
    ["probabilites", "Probabilité"],
    ["geometrie", "Géométrie"],
    ["nombre-pi", "Pi"],
    ["zero", "Zéro"],
    ["suite-de-fibonacci", "Suite de Fibonacci"],
    ["statistiques", "Statistique"]
  ]),
  ...topic("economie", [
    ["inflation", "Inflation"],
    ["monnaie", "Monnaie"],
    ["commerce-mondial", "Commerce international"],
    ["bourse", "Bourse"],
    ["entreprise", "Entreprise"],
    ["impots", "Impôt"]
  ]),
  ...topic("philosophie", [
    ["socrate", "Socrate"],
    ["descartes", "René Descartes"],
    ["liberte", "Liberté"],
    ["justice", "Justice"],
    ["bonheur", "Bonheur"],
    ["mythe-de-la-caverne", "Allégorie de la caverne"]
  ]),
  ...topic("arts", [
    ["impressionnisme", "Impressionnisme"],
    ["leonard-de-vinci", "Léonard de Vinci"],
    ["musique-baroque", "Musique baroque"],
    ["cinema", "Histoire du cinéma"],
    ["architecture-gothique", "Architecture gothique"],
    ["photographie", "Photographie"],
    ["jazz", "Jazz"]
  ]),
  ...topic("education-civique", [
    ["democratie", "Démocratie"],
    ["constitution", "Constitution française de 1958"],
    ["droits-de-l-homme", "Déclaration des droits de l'homme et du citoyen"],
    ["laicite", "Laïcité"],
    ["harcelement", "Harcèlement scolaire"],
    ["union-europeenne", "Union européenne"]
  ]),
  ...topic("culture-generale", [
    ["nutrition", "Nutrition"],
    ["tri-des-dechets", "Recyclage"],
    ["sommeil", "Sommeil"],
    ["jeux-olympiques", "Jeux olympiques"],
    ["chocolat", "Chocolat"],
    ["cafe", "Café"],
    ["pain", "Pain"],
    ["fromage", "Fromage"],
    ["horloges", "Horlogerie"],
    ["calendrier", "Calendrier"],
    ["langues-du-monde", "Langue"],
    ["bibliotheques", "Bibliothèque"]
  ])
];
