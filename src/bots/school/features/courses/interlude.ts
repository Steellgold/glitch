import type { VoiceTts } from "#school/features/voice/voice-tts";
import type { NpcDefinition } from "#school/npcs/definition";
import { SchoolAi } from "#school/integrations/ai";
import { Children } from "#school/supervisor/children";
import { Effect, Random } from "effect";

/** Turns an interlude uses in the thread: the staff member's entrance and one student's reaction */
export const INTERLUDE_TURNS = 2;

const ORDER_TIMEOUT_MS = 30_000;

const readingDelayMs = (text: string) => Math.min(20_000, Math.max(3_000, text.split(/\s+/u).length * 350));

/** Models love to narrate a scene: forbid it, the thread must read like a chat */
const SPEECH_ONLY =
  "Write only the words you say out loud, in the first person, in one single short paragraph. Never narrate actions, never describe other people, never write stage directions, never speak for anyone else.";

/** What the voice reads: no stage directions between asterisks, no markdown */
const spoken = (text: string) =>
  text
    .replace(/\*[^*]*\*/gu, " ")
    .replace(/[*_`#>]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

const reactionStyle = (student: NpcDefinition) =>
  student.conduct === "rowdy"
    ? "You make a joke or a cheeky remark (never rude or mean) that makes the class laugh."
    : "You answer kindly and politely, like a good student.";

/**
 * A staff member knocks, comes into the class and speaks to a student, who answers in character.
 * Returns the number of turns used, or zero when nobody can play the scene.
 */
export const playInterlude = Effect.fn("playInterlude")(function* (input: {
  threadId: string;
  roomId: string | undefined;
  tts: VoiceTts["Service"];
  staff: readonly NpcDefinition[];
  students: readonly NpcDefinition[];
}) {
  const children = yield* Children;
  const ai = yield* SchoolAi;
  const actors = input.staff.filter((member) => (member.interludes ?? []).length > 0);

  if (actors.length === 0 || input.students.length === 0) return 0;

  // Draw the visitor, its scene and the student it speaks to:
  const visitor = (yield* Random.shuffle(actors))[0];
  const target = (yield* Random.shuffle(input.students))[0];
  const scene = visitor === undefined ? undefined : (yield* Random.shuffle(visitor.interludes ?? []))[0];

  if (visitor === undefined || target === undefined || scene === undefined) return 0;

  // Say a line in the thread and, with a voice room, in the voice channel (or wait as long as a reader would):
  const deliver = (speaker: NpcDefinition, text: string) =>
    Effect.gen(function* () {
      const say = children.request(
        speaker.id,
        {
          type: "say",
          channelId: input.threadId,
          text,
          files: [],
          scopeIds: [`thread:${input.threadId}`]
        },
        ORDER_TIMEOUT_MS
      );
      const clip =
        input.roomId === undefined ? undefined : yield* input.tts.render(speaker.voice, spoken(text)).pipe(Effect.catch(() => Effect.succeed(undefined)));
      const speak =
        clip === undefined || input.roomId === undefined
          ? Effect.sleep(readingDelayMs(text))
          : children.request(
              speaker.id,
              {
                type: "play",
                file: clip.file,
                scopeId: `voice:${input.roomId}`
              },
              clip.durationMs + ORDER_TIMEOUT_MS
            );
      yield* Effect.all([say, speak], {
        concurrency: 2,
        discard: true
      });
      yield* Effect.sleep("2 seconds");
    });

  // The visitor knocks, enters and speaks (the teacher's next turn takes the class back):
  const entrance = yield* ai.generate({
    npcId: visitor.id,
    instructions: `${visitor.persona}\nYou interrupt the class: you knocked and the teacher let you in. Scene: ${scene} You speak directly to the student ${target.displayName}. Write your message: start with "Toc toc !", then one or two sentences in character, without markdown or lists. The teacher is a man: address him as "Monsieur", never "Mademoiselle". ${SPEECH_ONLY}`,
    conversation: "Play your scene in front of the class.",
    maxOutputTokens: 120
  });
  yield* deliver(visitor, entrance.text);

  // The student answers according to its conduct:
  const reaction = yield* ai.generate({
    npcId: target.id,
    instructions: `${target.persona}\n${reactionStyle(target)} One or two sentences, without markdown or lists. ${SPEECH_ONLY}`,
    conversation: `${visitor.displayName} just said in front of the whole class: "${entrance.text}" Answer them.`,
    maxOutputTokens: 120
  });
  yield* deliver(target, reaction.text);
  return INTERLUDE_TURNS;
});
