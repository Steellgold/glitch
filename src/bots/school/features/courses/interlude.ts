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

const reactionStyle = (student: NpcDefinition) =>
  student.conduct === "rowdy"
    ? "You make a joke or a cheeky remark (never rude or mean) that makes the class laugh."
    : "You answer kindly and politely, like a good student.";

/** The visitor joins the voice room for its scene (false when it cannot: the scene then stays in text) */
export const joinRoom = (visitorId: string, roomId: string | undefined) =>
  roomId === undefined
    ? Effect.succeed(false)
    : Effect.gen(function* () {
        const children = yield* Children;
        return yield* children
          .request(
            visitorId,
            {
              type: "join",
              channelId: roomId
            },
            ORDER_TIMEOUT_MS
          )
          .pipe(
            Effect.as(true),
            Effect.catch(() => Effect.succeed(false))
          );
      });

/** The visitor leaves the voice room, whatever happened in the scene */
export const leaveRoom = (visitorId: string) =>
  Effect.gen(function* () {
    const children = yield* Children;
    yield* children.request(visitorId, { type: "leave" }, ORDER_TIMEOUT_MS).pipe(Effect.ignore);
  });

/**
 * A staff member comes into the voice room, knocks, speaks to a student who answers, closes the scene out loud and leaves.
 * The closing line is spoken only: the thread has no turn left for it. Returns the number of turns used in the thread,
 * or zero when nobody can play the scene.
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

  // The visitor is in the voice room only for its scene (undefined when it could not join: the scene stays in text):
  const roomId = (yield* joinRoom(visitor.id, input.roomId)) ? input.roomId : undefined;

  // Speak a line in the voice channel and wait for its end (or wait as long as a reader would without voice):
  const speak = (speaker: NpcDefinition, text: string, scopeId: string) =>
    Effect.gen(function* () {
      const clip = roomId === undefined ? undefined : yield* input.tts.render(speaker.voice, text).pipe(Effect.catch(() => Effect.succeed(undefined)));

      if (clip === undefined || roomId === undefined) return yield* Effect.sleep(readingDelayMs(text));

      yield* children.request(
        speaker.id,
        {
          type: "play",
          file: clip.file,
          scopeId
        },
        clip.durationMs + ORDER_TIMEOUT_MS
      );
    });

  // Say a line in the thread and in the voice channel at the same time:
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
      yield* Effect.all(
        [
          say,
          speak(speaker, text, `voice:${String(roomId)}`)
        ],
        {
          concurrency: 2,
          discard: true
        }
      );
      yield* Effect.sleep("2 seconds");
    });

  const scenePlay = Effect.gen(function* () {
    // The visitor knocks, enters and speaks:
    const entrance = yield* ai.generate({
      npcId: visitor.id,
      instructions: `${visitor.persona}\nYou interrupt the class: you knocked and the teacher let you in. Scene: ${scene} You speak directly to the student ${target.displayName}. Write your message: start with "Toc toc !", then one or two sentences in character, without markdown or lists. The teacher is a man: address him as "Monsieur", never "Mademoiselle". ${SPEECH_ONLY}`,
      conversation: "Play your scene in front of the class.",
      maxOutputTokens: 120
    });
    yield* deliver(visitor, entrance.text);

    // The student answers according to its conduct (an answer, not a new question: the scene has to end):
    const reaction = yield* ai.generate({
      npcId: target.id,
      instructions: `${target.persona}\n${reactionStyle(target)} One or two sentences, without markdown or lists. Answer them directly and do not ask them any question. ${SPEECH_ONLY}`,
      conversation: `${visitor.displayName} just said in front of the whole class: "${entrance.text}" Answer them.`,
      maxOutputTokens: 120
    });
    yield* deliver(target, reaction.text);

    // The visitor closes the scene out loud and leaves (nothing is written: the thread keeps its limit):
    if (roomId === undefined) return;

    const closing = yield* ai.generate({
      npcId: visitor.id,
      instructions: `${visitor.persona}\nYou are leaving the class after your visit. React in one short sentence to the student's answer, then say goodbye to the class. ${SPEECH_ONLY}`,
      conversation: `You said: "${entrance.text}" and ${target.displayName} answered: "${reaction.text}"`,
      maxOutputTokens: 80
    });
    yield* speak(visitor, closing.text, `voice-interlude:${roomId}`);
  });

  yield* scenePlay.pipe(Effect.ensuring(leaveRoom(visitor.id)));
  return INTERLUDE_TURNS;
});
