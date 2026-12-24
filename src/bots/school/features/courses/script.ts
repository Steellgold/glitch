import type { Source } from "#school/features/courses/sources";
import type { NpcDefinition } from "#school/npcs/definition";
import type { OutputLanguage } from "#shared/language";
import { SchoolAi } from "#school/integrations/ai";
import { Effect, Schema } from "effect";

/** What the model writes for one course: about five minutes of speech, slides and two student questions */
export const CourseScript = Schema.Struct({
  // False when the sources contradict each other on an important fact: the course is then dropped:
  sourcesAgree: Schema.Boolean,
  intro: Schema.String,
  parts: Schema.Tuple([Schema.String, Schema.String, Schema.String]),
  conclusion: Schema.String,
  homework: Schema.String,
  slides: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      bullets: Schema.Array(Schema.String),
      illustration: Schema.optionalKey(Schema.Boolean)
    })
  ),
  questions: Schema.Tuple([
    Schema.Struct({
      studentId: Schema.String,
      question: Schema.String,
      teacherAnswer: Schema.String,
      referenceAnswer: Schema.String
    }),
    Schema.Struct({
      studentId: Schema.String,
      question: Schema.String,
      teacherAnswer: Schema.String,
      referenceAnswer: Schema.String
    })
  ])
});

export type CourseScript = typeof CourseScript.Type;

/** One speech of the course: a message in the thread and, with voice, a clip */
export type Turn = {
  readonly speakerId: string;
  /** What is spoken (plain prose, read by the voice) */
  readonly text: string;
  /** What is written in the thread (the same words laid out with markdown) */
  readonly display: string;
  /** Index of the slide posted with this turn, if any */
  readonly slide: number | undefined;
};

// A reasoning model writes the whole course JSON after thinking; it needs more than the default 60 seconds:
const COURSE_SCRIPT_TIMEOUT_MS = 180_000;

const countWords = (text: string) => text.split(/\s+/u).filter((word) => word !== "").length;

/** Words of the teacher's own speech (the spoken part of the course) */
export const spokenWords = (script: CourseScript) => countWords([script.intro, ...script.parts, script.conclusion].join(" "));

/** Number of agent turns in the course: intro, 3 parts, 2 question and answer pairs, conclusion merged into the last part */
export const COURSE_TURNS = 8;

/** Cut a block of speech into short paragraphs of two or three sentences, so the thread is not a wall of text */
export const paragraphs = (text: string) => {
  const result: string[] = [];
  let current = "";

  for (const sentence of text.trim().split(/(?<=[.!?…])\s+/u)) {
    current = current === "" ? sentence : `${current} ${sentence}`;

    if (current.length < 300) continue;

    result.push(current);
    current = "";
  }

  if (current !== "") result.push(current);

  return result.join("\n\n");
};

/**
 * Lay the script out as exactly eight turns (so the agent turn limit of ten is never reached):
 * intro, part 1, question 1, answer 1, part 2, question 2, answer 2, part 3 with the conclusion
 */
export const buildTurns = (script: CourseScript, teacherId: string, sourcesText: string): Turn[] => {
  const [first, second] = script.questions;
  // Each teacher turn has its spoken words and its layout in the thread (sources and homework are written, never spoken):
  const teacherTurns = [
    {
      text: script.intro,
      display: `### Introduction\n\n${paragraphs(script.intro)}\n\n${sourcesText}`
    },
    {
      text: script.parts[0],
      display: `### Partie 1\n\n${paragraphs(script.parts[0])}`
    },
    {
      text: first.teacherAnswer,
      display: paragraphs(first.teacherAnswer)
    },
    {
      text: script.parts[1],
      display: `### Partie 2\n\n${paragraphs(script.parts[1])}`
    },
    {
      text: second.teacherAnswer,
      display: paragraphs(second.teacherAnswer)
    },
    {
      text: `${script.parts[2]} ${script.conclusion} Pour la prochaine fois : ${script.homework}`,
      display: `### Partie 3\n\n${paragraphs(script.parts[2])}\n\n### Conclusion\n\n${paragraphs(script.conclusion)}\n\n**Devoir :** ${script.homework}`
    }
  ];
  // One slide per teacher turn, in order, as many as the script holds:
  const withSlide = (index: number) => (index < script.slides.length ? index : undefined);
  const [intro, part1, answer1, part2, answer2, part3] = teacherTurns.map((turn, index) => ({
    speakerId: teacherId,
    ...turn,
    slide: withSlide(index)
  }));

  if (intro === undefined || part1 === undefined || answer1 === undefined || part2 === undefined || answer2 === undefined || part3 === undefined) return [];

  return [
    intro,
    part1,
    {
      speakerId: first.studentId,
      text: first.question,
      display: `> ${first.question}`,
      slide: undefined
    },
    answer1,
    part2,
    {
      speakerId: second.studentId,
      text: second.question,
      display: `> ${second.question}`,
      slide: undefined
    },
    answer2,
    part3
  ];
};

/** Ask the teacher's model for the course, written only from the given source extracts */
export const writeCourseScript = Effect.fn("writeCourseScript")(function* (input: {
  teacher: NpcDefinition;
  topic: string;
  sources: readonly Source[];
  students: readonly NpcDefinition[];
  language?: OutputLanguage;
}) {
  const ai = yield* SchoolAi;
  const sourcesText = input.sources.map((source, index) => `SOURCE ${String(index + 1)} (${source.title}):\n${source.text}`).join("\n\n");
  const studentsText = input.students.map((student) => `- ${student.id}: ${student.persona}`).join("\n");
  const instructions = `${input.teacher.persona}

You are preparing an oral course of about five minutes on "${input.topic}". The topic may be familiar, but the course must not be: the audience is curious and wants to learn something new, at university-course level.
Level and angle:
- Do not give a broad overview of what everyone already knows: skip basic definitions that fit in one sentence.
- Pick a precise, little-known angle from the sources (a mechanism, a controversy, an overlooked cause, a detail that changes how the topic is understood) and explore it in depth.
- Explain "how" and "why", not only "what": chains of causes, reasoning, nuances, limits and debates among specialists when the sources mention them.
- Include at least one surprising fact or idea per part that the listener can repeat afterwards.
- End with an open question or a lead for further exploration.
Rules:
- Rely ONLY on the provided sources. Do not invent any fact, date or number that is not in them.
- If the sources contradict each other on an important fact, set "sourcesAgree" to false.
- The spoken text (intro, parts[0..2], conclusion) must total between 650 and 780 words: a hook, three clear parts with a checkpoint each, then a conclusion. Write it to be read aloud, without lists or markdown.
- 4 to 6 slides: a short title and 2 to 4 short bullets. Bullets may use formatting: **bold** for a key term, *italic* for a foreign word or work title, ==highlight== for THE thing to remember, ~~strikethrough~~ for a false common belief. No other markdown. Set "illustration": true on one or two slides where the article's photo helps understanding (at most two).
- Two interruption questions for two different students, chosen from those below and suited to their personalities. "question" is spoken by the student (one or two sentences, starting with an interruption such as "Attendez, monsieur, s'il vous plaît !"), "teacherAnswer" is the teacher's spoken answer (3 to 4 sentences), "referenceAnswer" is the true answer in one sentence, verifiable in the sources.
Available students:
${studentsText}

Language: every text value of the JSON (course, slides, questions, answers, homework) is in French, with no English word or sentence. Only the keys of the JSON stay in English.
Reply format: a single JSON object with exactly these keys ("studentId" is the exact id of a student from the list):
{
  "sourcesAgree": true,
  "intro": "spoken text",
  "parts": ["spoken text part 1", "spoken text part 2", "spoken text part 3"],
  "conclusion": "spoken text",
  "homework": "a short assignment for next time",
  "slides": [{ "title": "short title", "bullets": ["bullet 1", "bullet 2"], "illustration": false }],
  "questions": [
    { "studentId": "id", "question": "…", "teacherAnswer": "…", "referenceAnswer": "…" },
    { "studentId": "id of another student", "question": "…", "teacherAnswer": "…", "referenceAnswer": "…" }
  ]
}`;
  return yield* ai.generateJson({
    npcId: input.teacher.id,
    instructions,
    conversation: sourcesText,
    maxOutputTokens: 16000,
    timeoutMs: COURSE_SCRIPT_TIMEOUT_MS,
    gatewayOnly: true,
    enableReasoning: true,
    outputLanguage: input.language,
    schema: CourseScript
  });
});
