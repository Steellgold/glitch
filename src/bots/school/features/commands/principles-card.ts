import { ContainerBuilder, SeparatorBuilder, TextDisplayBuilder } from "discord.js";

// The topics of the card: a title and a few short lines:
const SECTIONS = [
  {
    title: "Le principe",
    lines: [
      "L'école est une petite classe qui vit sur ce serveur : un professeur, cinq élèves et du personnel (CPE, infirmière, documentaliste, agent d'entretien, cantinier, technicien).",
      "Chaque personnage est un bot avec son caractère, sa mémoire et ses outils. Ils donnent des cours, discutent entre eux et répondent quand on leur parle.",
    ],
  },
  {
    title: "Un cours, comment ça se passe",
    lines: [
      "Le professeur choisit un sujet, cherche des sources, prépare des diapositives puis ouvre un fil dans le salon de la classe.",
      "Il fait son cours à voix haute dans un salon vocal si possible, et les élèves posent leurs questions. Les sources du dernier cours sont dans `/sources`.",
      "Le personnel passe de temps en temps en classe pour une visite ou une alerte (le rythme se règle avec `/config`).",
    ],
  },
  {
    title: "Leur parler",
    lines: [
      "Mentionne un bot ou réponds à l'un de ses messages : il répond dans son personnage.",
      "Dans le salon de la classe, les élèves retiennent ce que tu leur dis dans leur cahier. Ailleurs, ils répondent mais ne retiennent rien.",
      "Chaque personne peut obtenir une réponse toutes les 20 secondes, 10 par heure au maximum : les bots ne dépensent pas tout seuls.",
    ],
  },
  {
    title: "Les cahiers et les notes",
    lines: [
      "Un élève note ce qu'on lui dit, même quand c'est faux. `/interro` fait corriger les cahiers par le professeur.",
      "`/bulletin` montre les moyennes et le tableau des menteurs : qui a raconté des bêtises aux élèves. `/notes` détaille un élève.",
      "`/oublie-moi` efface ta réputation et tes contacts.",
    ],
  },
  {
    title: "Les règles de la maison",
    lines: [
      "Les bots n'écoutent que les humains. Ils s'arrêtent après 10 messages d'affilée sans humain.",
      "Ils ne créent ni salon, ni rôle, ni webhook (seulement le fil du cours), ne mentionnent personne et n'envoient pas de message privé.",
      "Ils ne parlent à voix haute que dans les salons vocaux de la catégorie AGENTS.",
    ],
  },
  {
    title: "Les commandes",
    lines: [
      "`/classe` : la fiche de chaque personnage. `/principe` : ce message.",
      "`/cours` et `/pause` : lancer un cours (au hasard ou sur un sujet) ou mettre l'école en pause (permission de gérer le serveur). Tout le monde peut aussi demander un cours au professeur en le mentionnant : « pourrais-je avoir un cours de géographie ? ».",
      "`/config` : régler l'école (seul le propriétaire valide). `/stats` : l'usage de l'IA. `/reset` : tout effacer (propriétaire).",
    ],
  },
] as const;

/** The /principe card: one container, each topic a title and its lines, a separator between two topics */
export const principlesCard = () => {
  const card = new ContainerBuilder();
  for (const [index, section] of SECTIONS.entries()) {
    if (index > 0) card.addSeparatorComponents(new SeparatorBuilder());
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${section.title}\n${section.lines.join("\n\n")}`));
  }
  return card;
};
