import type { NpcDefinition } from "#school/sdk/npc";
import type { VoiceTts } from "#school/voice/voice-tts";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { Children } from "#school/supervisor/children";
import { Effect, Random } from "effect";

/** Chance that a course has arrivals at all (most courses start with everybody on time) */
const ARRIVALS_CHANCE = 0.6;
const MAX_EARLY = 2;
const MAX_LATE = 2;
const ORDER_TIMEOUT_MS = 30_000;

/** Chance for a student to come early or late, by conduct: good students come early, rowdy ones come late */
const chancesOf = (student: NpcDefinition) => student.conduct === "model" ? { early: 0.5, late: 0.03 } : student.conduct === "rowdy" ? { early: 0.05, late: 0.5 } : { early: 0.2, late: 0.2 };

/** Decide who comes early and who comes late for this course (nobody most of the time) */
export const planArrivals = Effect.fn("planArrivals")(function* (students: readonly NpcDefinition[]) {
  const early: NpcDefinition[] = [];
  const late: NpcDefinition[] = [];
  if ((yield* Random.next) >= ARRIVALS_CHANCE) return { early, late };
  for (const student of yield* Random.shuffle(students)) {
    const roll = yield* Random.next;
    const chances = chancesOf(student);
    if (roll < chances.early && early.length < MAX_EARLY) early.push(student);
    else if (roll >= 1 - chances.late && late.length < MAX_LATE) late.push(student);
  }
  return { early, late };
});

type Room = { roomId: string; tts: VoiceTts["Service"]; teacher: NpcDefinition };

/** Say a line out loud in the voice channel, under its own turn counter (nothing is written in the thread, so its limit stays untouched) */
const speakInRoom = (room: Room, scopeId: string, speaker: NpcDefinition, text: string) => Effect.gen(function* () {
  const children = yield* Children;
  const clip = yield* room.tts.render(speaker.voice, text).pipe(Effect.catch(() => Effect.succeed(undefined)));
  if (clip === undefined) return;
  yield* children.request(speaker.id, { type: "play", file: clip.file, scopeId }, clip.durationMs + ORDER_TIMEOUT_MS).pipe(
    Effect.catch((error) => Effect.logWarning(`Arrival line not spoken: ${error.message}`)),
  );
  yield* Effect.sleep("1 second");
}).pipe(Effect.catch((error) => Effect.logWarning(`Arrival line skipped: ${String(error)}`)));

/** A good student comes in early, alone with the teacher, and they make small talk (two lines, spoken) */
export const playEarlyArrival = Effect.fn("playEarlyArrival")(function* (room: Room, student: NpcDefinition) {
  const children = yield* Children;
  const ai = yield* SchoolAi;
  const joined = yield* children.request(student.id, { type: "join", channelId: room.roomId }, ORDER_TIMEOUT_MS).pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)));
  if (!joined) return false;
  const scopeId = `voice-early:${room.roomId}`;
  const greeting = yield* ai.generate({
    npcId: student.id,
    instructions: `${student.persona}\nTu arrives en avance dans la salle de cours, seul avec le professeur. Salue-le et fais la conversation : demande-lui comment il va, ou pose-lui une petite question de curiosité. Une ou deux phrases, en français, sans markdown ni liste.`,
    conversation: "Dis ta phrase au professeur.",
  });
  yield* speakInRoom(room, scopeId, student, greeting.text);
  const answer = yield* ai.generate({
    npcId: room.teacher.id,
    instructions: `${room.teacher.persona}\nUn élève, ${student.displayName}, arrive en avance en salle. Réponds-lui chaleureusement et brièvement, une ou deux phrases, en français, sans markdown ni liste.`,
    conversation: `${student.displayName} te dit : « ${greeting.text} »`,
  });
  yield* speakInRoom(room, scopeId, room.teacher, answer.text);
  return true;
});

/** A student comes in after the course began: the teacher reacts to the lateness and the student answers (two lines, spoken) */
export const playLateArrival = Effect.fn("playLateArrival")(function* (room: Room, student: NpcDefinition) {
  const children = yield* Children;
  const ai = yield* SchoolAi;
  const joined = yield* children.request(student.id, { type: "join", channelId: room.roomId }, ORDER_TIMEOUT_MS).pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)));
  if (!joined) return false;
  const scopeId = `voice-late:${room.roomId}`;
  const remark = yield* ai.generate({
    npcId: room.teacher.id,
    instructions: `${room.teacher.persona}\nLe cours a commencé et ${student.displayName} entre en retard. Fais-lui une remarque sur son retard (agacé mais jamais méchant, ou amusé selon ton caractère), puis invite-le à s'asseoir. Une ou deux phrases, en français, sans markdown ni liste.`,
    conversation: "Réagis à l'élève qui arrive.",
  });
  yield* speakInRoom(room, scopeId, room.teacher, remark.text);
  const excuse = yield* ai.generate({
    npcId: student.id,
    instructions: `${student.persona}\n${student.conduct === "rowdy" ? "Tu t'excuses avec une excuse bancale ou une vanne (jamais grossière ni méchante)." : "Tu t'excuses poliment, un peu gêné."} Une phrase, en français, sans markdown ni liste.`,
    conversation: `Le professeur te dit : « ${remark.text} »`,
  });
  yield* speakInRoom(room, scopeId, student, excuse.text);
  return true;
});
