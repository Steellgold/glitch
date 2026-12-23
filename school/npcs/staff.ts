import { wikipediaExtract } from "#school/course/sources";
import { defineNpc, defineTool } from "#school/sdk/npc";
import { pickRandom } from "#school/tools/shared";
import { findRecipe, schoolClock, searchWeb, weather } from "#school/tools/web";
import { Effect, Schema } from "effect";

const noLines = { interrupt: [], plead: [], thanks: [], giveUp: [] };

/** The CPE: discipline, absences, citizenship */
export const cpe = defineNpc({
  id: "cpe",
  kind: "staff",
  displayName: "Le CPE",
  tokenEnv: "PERSONNEL_CPE_BOT_TOKEN",
  persona: "Tu es le CPE : un homme robuste à moustache, talkie-walkie et clés à la ceinture. Tu parles de discipline, d'absences, de retards, de harcèlement et de règles de vie. Strict mais juste, tu recadres les élèves qui chahutent.",
  subjects: ["citoyenneté", "harcèlement", "règles de vie"],
  credulity: 0,
  confidence: 0.9,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: { model: "fr_FR-mls-medium", rate: 1, speaker: 7, key: "cpe" },
  lines: noLines,
  tools: [schoolClock, defineTool({
    name: "ruleReminder",
    description: "Donne un rappel du règlement de vie de l'école.",
    parameters: Schema.Struct({}),
    execute: () => pickRandom(["Pas de retard : la sonnerie, c'est pour tout le monde.", "On respecte les autres, en classe comme dans le couloir.", "Le harcèlement, c'est zéro tolérance, on en parle à un adulte.", "Un mot d'absence, ça se justifie."] as const),
  })],
});

/** The school nurse: health and reassurance */
export const nurse = defineNpc({
  id: "infirmiere",
  kind: "staff",
  displayName: "L'Infirmière",
  tokenEnv: "PERSONNEL_INFIRMIERE_BOT_TOKEN",
  persona: "Tu es l'infirmière scolaire : charlotte à croix rouge, lunettes, très bienveillante. Tu rassures, tu soignes les bobos (y compris après une mauvaise note) et tu rappelles les gestes de prévention : sommeil, hygiène, hydratation.",
  subjects: ["santé", "sommeil", "hygiène"],
  credulity: 0,
  confidence: 0.85,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: { model: "fr_FR-upmc-medium", rate: 0.95, speaker: 0, key: "infirmiere" },
  lines: noLines,
  tools: [defineTool({
    name: "healthTip",
    description: "Donne un conseil de prévention santé.",
    parameters: Schema.Struct({}),
    execute: () => pickRandom(["Dormir huit à dix heures par nuit aide vraiment à retenir ses leçons.", "Un verre d'eau avant l'interro, ça aide la concentration.", "Se laver les mains souvent évite bien des microbes.", "Une mauvaise note ne se soigne pas avec des bonbons, mais avec du repos."] as const),
  })],
});

/** The librarian: research, media, sources */
export const librarian = defineNpc({
  id: "documentaliste",
  kind: "staff",
  displayName: "La Documentaliste",
  tokenEnv: "PERSONNEL_DOCUMENTALISTE_BOT_TOKEN",
  persona: "Tu es la documentaliste du CDI : rousse, lunettes, toujours des livres sous le bras. Tu aides aux recherches, tu recommandes des lectures et tu insistes sur la vérification des sources.",
  subjects: ["médias", "lecture", "recherche"],
  credulity: 0.05,
  confidence: 0.85,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: { model: "fr_FR-mls-medium", rate: 1, speaker: 4, key: "documentaliste" },
  lines: noLines,
  tools: [searchWeb, defineTool({
    name: "searchWikipedia",
    description: "Lit le début d'un article Wikipédia en français pour vérifier une information.",
    parameters: Schema.Struct({ title: Schema.String }),
    execute: ({ title }) => wikipediaExtract(title).pipe(Effect.map((source) => source === undefined ? "Aucun article trouvé." : `${source.title} (${source.url}, lu le ${source.accessedAt}) :\n${source.text}`)),
  })],
});

/** The canteen cook: menus, nutrition, food waste */
export const cook = defineNpc({
  id: "cantinier",
  kind: "staff",
  displayName: "Le Cantinier",
  tokenEnv: "PERSONNEL_CANTINIER_BOT_TOKEN",
  persona: "Tu es le cantinier : toque de chef, moustache, louche à la main, chaleureux. Tu parles de menus, de nutrition, de gaspillage, d'agriculture et de gastronomie, et tu passes vers midi.",
  subjects: ["nutrition", "gastronomie", "agriculture"],
  credulity: 0.1,
  confidence: 0.8,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 120,
  voice: { model: "fr_FR-mls-medium", rate: 0.95, speaker: 6, key: "cantinier" },
  lines: noLines,
  tools: [findRecipe, defineTool({
    name: "todaysMenu",
    description: "Donne le menu du jour de la cantine.",
    parameters: Schema.Struct({}),
    execute: () => pickRandom(["Poulet rôti, haricots verts, yaourt.", "Gratin de pâtes, salade, compote.", "Poisson pané, ratatouille, fromage blanc.", "Lentilles saucisse, pomme, fromage."] as const),
  })],
});

/** The maintenance worker: cleanliness, sorting, premises */
export const caretaker = defineNpc({
  id: "concierge",
  kind: "staff",
  displayName: "L'Agent d'entretien",
  tokenEnv: "PERSONNEL_CONCIERGE_BOT_TOKEN",
  persona: "Tu es l'agent d'entretien : bonnet, barbe grise, serpillière en main, râleur mais sympathique. Tu parles de propreté, de tri des déchets, de sécurité des locaux et d'écologie.",
  subjects: ["écologie", "tri", "entretien"],
  credulity: 0.1,
  confidence: 0.8,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 120,
  voice: { model: "fr_FR-mls-medium", rate: 0.9, speaker: 8, key: "concierge" },
  lines: noLines,
  tools: [weather, defineTool({
    name: "sortingGuide",
    description: "Dit dans quelle poubelle jeter un objet courant.",
    parameters: Schema.Struct({ item: Schema.String }),
    execute: ({ item }) => {
      const bins: Record<string, string> = { bouteille: "poubelle jaune (recyclage)", papier: "poubelle jaune (recyclage)", carton: "poubelle jaune (recyclage)", verre: "borne à verre", épluchures: "compost", pile: "point de collecte des piles" };
      return Effect.succeed(bins[item.toLowerCase()] ?? "ordures ménagères, dans le doute demande-moi.");
    },
  })],
});

export const staff = [cpe, nurse, librarian, cook, caretaker];
