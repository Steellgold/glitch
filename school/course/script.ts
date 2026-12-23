import type { Source } from "#school/course/sources";
import type { NpcDefinition } from "#school/sdk/npc";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { Effect, Schema } from "effect";

/** What the model writes for one course: about five minutes of speech, slides and two student questions */
export const CourseScript = Schema.Struct({
  // False when the sources contradict each other on an important fact: the course is then dropped:
  sourcesAgree: Schema.Boolean,
  intro: Schema.String,
  parts: Schema.Tuple([Schema.String, Schema.String, Schema.String]),
  conclusion: Schema.String,
  homework: Schema.String,
  slides: Schema.Array(Schema.Struct({ title: Schema.String, bullets: Schema.Array(Schema.String), illustration: Schema.optionalKey(Schema.Boolean) })),
  questions: Schema.Tuple([
    Schema.Struct({ studentId: Schema.String, question: Schema.String, teacherAnswer: Schema.String, referenceAnswer: Schema.String }),
    Schema.Struct({ studentId: Schema.String, question: Schema.String, teacherAnswer: Schema.String, referenceAnswer: Schema.String }),
  ]),
});
export type CourseScript = typeof CourseScript.Type;

/** One speech of the course: a message in the thread and, with voice, a clip */
export type Turn = {
  readonly speakerId: string;
  readonly text: string;
  /** Index of the slide posted with this turn, if any */
  readonly slide: number | undefined;
};

const countWords = (text: string) => text.split(/\s+/u).filter((word) => word !== "").length;

/** Words of the teacher's own speech (the spoken part of the course) */
export const spokenWords = (script: CourseScript) => countWords([script.intro, ...script.parts, script.conclusion].join(" "));

/** Number of agent turns in the course: intro, 3 parts, 2 question and answer pairs, conclusion merged into the last part */
export const COURSE_TURNS = 8;

/**
 * Lay the script out as exactly eight turns (so the agent turn limit of ten is never reached):
 * intro, part 1, question 1, answer 1, part 2, question 2, answer 2, part 3 with the conclusion
 */
export const buildTurns = (script: CourseScript, teacherId: string, sourcesText: string): Turn[] => {
  const [first, second] = script.questions;
  const teacherTurns = [
    `${script.intro}\n\n${sourcesText}`,
    script.parts[0],
    first.teacherAnswer,
    script.parts[1],
    second.teacherAnswer,
    `${script.parts[2]}\n\n${script.conclusion}\n\n**Devoir :** ${script.homework}`,
  ];
  // One slide per teacher turn, in order, as many as the script holds:
  const withSlide = (index: number) => (index < script.slides.length ? index : undefined);
  const [intro, part1, answer1, part2, answer2, part3] = teacherTurns.map((text, index) => ({ speakerId: teacherId, text, slide: withSlide(index) }));
  if (intro === undefined || part1 === undefined || answer1 === undefined || part2 === undefined || answer2 === undefined || part3 === undefined) return [];
  return [
    intro,
    part1,
    { speakerId: first.studentId, text: first.question, slide: undefined },
    answer1,
    part2,
    { speakerId: second.studentId, text: second.question, slide: undefined },
    answer2,
    part3,
  ];
};

/** Ask the teacher's model for the course, written only from the given source extracts */
export const writeCourseScript = Effect.fn("writeCourseScript")(function* (input: { teacher: NpcDefinition; topic: string; sources: readonly Source[]; students: readonly NpcDefinition[] }) {
  const ai = yield* SchoolAi;
  const sourcesText = input.sources.map((source, index) => `SOURCE ${String(index + 1)} (${source.title}) :\n${source.text}`).join("\n\n");
  const studentsText = input.students.map((student) => `- ${student.id} : ${student.persona}`).join("\n");
  const instructions = `${input.teacher.persona}

Tu prépares un cours oral d'environ cinq minutes sur « ${input.topic} », en français. Le sujet peut être connu, mais le cours ne doit pas l'être : l'auditoire est curieux et veut apprendre quelque chose de neuf, au niveau d'un cours d'université.
Niveau et angle :
- Ne fais pas un survol de ce que tout le monde sait déjà : saute les définitions de base, qui tiennent en une phrase.
- Choisis dans les sources un angle précis et peu connu (un mécanisme, une controverse, une cause méconnue, un détail qui change la compréhension du sujet) et creuse-le en profondeur.
- Explique le « comment » et le « pourquoi », pas seulement le « quoi » : enchaînement des causes, raisonnement, nuances, limites, débats entre spécialistes quand les sources en parlent.
- Au moins un fait ou une idée surprenante par partie, que l'auditeur peut raconter ensuite.
- Termine par une question ouverte ou une piste pour aller plus loin.
Règles :
- Appuie-toi UNIQUEMENT sur les sources fournies. N'invente aucun fait, aucune date, aucun chiffre qui n'y figure pas.
- Si les sources se contredisent sur un fait important, mets "sourcesAgree" à false.
- Le texte parlé (intro, parts[0..2], conclusion) fait entre 650 et 780 mots au total : accroche, trois parties claires avec un point de contrôle chacune, puis conclusion. Écris pour être dit à voix haute, sans listes ni markdown.
- 4 à 6 slides : titre court et 2 à 4 puces courtes. Les puces peuvent être mises en forme : **gras** pour un terme clé, *italique* pour un mot étranger ou un titre d'œuvre, ==surligné== pour LA chose à retenir, ~~barré~~ pour une idée reçue fausse. Pas d'autre markdown. Mets "illustration": true sur une ou deux slides où la photo de l'article aide à comprendre (au plus deux).
- Deux questions d'interruption pour deux élèves différents, choisis parmi ceux ci-dessous, adaptées à leur personnalité. "question" est dite par l'élève (une ou deux phrases, elle commence par une interpellation comme « Attendez, s'il vous plaît monsieur ! »), "teacherAnswer" est la réponse parlée du professeur (3 à 4 phrases), "referenceAnswer" est la vraie réponse en une phrase, vérifiable dans les sources.
Élèves disponibles :
${studentsText}

Format de la réponse : un seul objet JSON, avec exactement ces clés (« studentId » est l'identifiant exact d'un élève de la liste) :
{
  "sourcesAgree": true,
  "intro": "texte parlé",
  "parts": ["texte parlé partie 1", "texte parlé partie 2", "texte parlé partie 3"],
  "conclusion": "texte parlé",
  "homework": "un devoir court pour la prochaine fois",
  "slides": [{ "title": "titre court", "bullets": ["puce 1", "puce 2"], "illustration": false }],
  "questions": [
    { "studentId": "id", "question": "…", "teacherAnswer": "…", "referenceAnswer": "…" },
    { "studentId": "id d'un autre élève", "question": "…", "teacherAnswer": "…", "referenceAnswer": "…" }
  ]
}`;
  return yield* ai.generateJson({ npcId: input.teacher.id, instructions, conversation: sourcesText, maxOutputTokens: 16000, gatewayOnly: true, schema: CourseScript });
});
