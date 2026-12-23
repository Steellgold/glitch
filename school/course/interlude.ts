import type { NpcDefinition } from "#school/sdk/npc";
import type { VoiceTts } from "#school/voice/voice-tts";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { Children } from "#school/supervisor/children";
import { Effect, Random } from "effect";

/** Turns an interlude uses in the thread: the staff member's entrance and one student's reaction */
export const INTERLUDE_TURNS = 2;

const ORDER_TIMEOUT_MS = 30_000;
const readingDelayMs = (text: string) => Math.min(20_000, Math.max(3_000, text.split(/\s+/u).length * 350));

const reactionStyle = (student: NpcDefinition) => student.conduct === "rowdy" ? "Tu fais une vanne ou une réplique impertinente (jamais grossière ni méchante) qui fait rire la classe." : "Tu réponds gentiment et poliment, comme un bon élève.";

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
  const deliver = (speaker: NpcDefinition, text: string) => Effect.gen(function* () {
    const say = children.request(speaker.id, { type: "say", channelId: input.threadId, text, files: [], scopeIds: [`thread:${input.threadId}`] }, ORDER_TIMEOUT_MS);
    const clip = input.roomId === undefined ? undefined : yield* input.tts.render(speaker.voice, text).pipe(Effect.catch(() => Effect.succeed(undefined)));
    const speak = clip === undefined || input.roomId === undefined ? Effect.sleep(readingDelayMs(text)) : children.request(speaker.id, { type: "play", file: clip.file, scopeId: `voice:${input.roomId}` }, clip.durationMs + ORDER_TIMEOUT_MS);
    yield* Effect.all([say, speak], { concurrency: 2, discard: true });
    yield* Effect.sleep("2 seconds");
  });

  // The visitor knocks, enters and speaks (the teacher's next turn takes the class back):
  const entrance = yield* ai.generate({
    npcId: visitor.id,
    instructions: `${visitor.persona}\nTu interromps le cours en classe : tu as frappé, le professeur t'a fait entrer. Scène : ${scene} Tu t'adresses directement à l'élève ${target.displayName}. Écris ton message : commence par « *toc toc* » puis une à deux phrases en français, dans ton caractère, sans markdown ni liste.`,
    conversation: "Joue ta scène devant la classe.",
  });
  yield* deliver(visitor, entrance.text);

  // The student answers according to its conduct:
  const reaction = yield* ai.generate({
    npcId: target.id,
    instructions: `${target.persona}\n${reactionStyle(target)} Une ou deux phrases, en français, sans markdown ni liste.`,
    conversation: `${visitor.displayName} vient de dire devant toute la classe : « ${entrance.text} » Réponds-lui.`,
  });
  yield* deliver(target, reaction.text);
  return INTERLUDE_TURNS;
});
