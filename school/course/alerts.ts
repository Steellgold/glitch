import type { NpcDefinition } from "#school/sdk/npc";
import type { VoiceTts } from "#school/voice/voice-tts";
import { schoolEnv } from "#school/env";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { Children } from "#school/supervisor/children";
import { Effect, Random } from "effect";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Turns an alert uses in the thread: the announcement and one student's reaction (same as an interlude) */
export const ALERT_TURNS = 2;

/** One kind of alert: its title, who announces it first, the sound files to play and what the announcement says */
export type Alert = {
  readonly id: string;
  readonly title: string;
  /** Staff ids that announce it, by order of preference */
  readonly announcers: readonly string[];
  /** Sound files looked up in SCHOOL_SOUNDS_DIR (the real school bell first, then the siren): a missing file is skipped */
  readonly sounds: readonly string[];
  readonly instructions: string;
};

export const ALERTS: readonly Alert[] = [
  {
    id: "incendie",
    title: "ALERTE INCENDIE",
    announcers: ["cpe", "proviseur", "surveillant", "concierge"],
    sounds: ["bell.mp3", "fire-alarm.mp3"],
    instructions: "L'alarme incendie retentit. Donne les consignes : on arrête tout, on laisse les sacs, on sort en rang par l'escalier, on se rassemble dans la cour. Reste calme et ferme.",
  },
  {
    id: "intrusion",
    title: "ALERTE INTRUSION",
    announcers: ["proviseur", "cpe", "surveillant"],
    sounds: ["intrusion-alert.mp3"],
    instructions: "Un exercice de confinement est déclenché. Donne les consignes : on s'enferme, on éteint les lumières, on s'éloigne des fenêtres, on ne répond à personne, silence total. Dis que c'est un exercice, mais parle avec le plus grand sérieux.",
  },
  {
    id: "tsunami",
    title: "ALERTE TSUNAMI",
    announcers: ["proviseur", "cpe", "concierge"],
    sounds: ["siren.mp3"],
    instructions: "Une alerte tsunami (exercice) est lancée. Donne les consignes : on monte à l'étage le plus haut, on ne reste pas au rez-de-chaussée, on ne prend pas l'ascenseur. Le ton est grave, avec un soupçon d'incrédulité vu qu'on est loin de la mer.",
  },
  {
    id: "seisme",
    title: "ALERTE SEISME",
    announcers: ["cpe", "proviseur", "infirmiere"],
    sounds: ["bell.mp3", "earthquake.mp3"],
    instructions: "Une secousse vient de faire trembler l'école. Donne les consignes : on se met sous les tables, on se protège la tête, on ne bouge pas jusqu'à la fin des secousses, puis on évacue calmement.",
  },
];

/** The sound files of an alert that exist in the sounds folder */
export const availableSounds = (alert: Alert, soundsDir: string) => alert.sounds.map((name) => join(soundsDir, name)).filter((file) => existsSync(file));

/** Who announces an alert: the first preferred staff member that is online, else any staff member online */
export const pickAnnouncer = (alert: Alert, staff: readonly NpcDefinition[]) => alert.announcers.map((id) => staff.find((member) => member.id === id)).find((member) => member !== undefined) ?? staff[0];

const ORDER_TIMEOUT_MS = 30_000;
const SOUND_TIMEOUT_MS = 90_000;
const readingDelayMs = (text: string) => Math.min(20_000, Math.max(3_000, text.split(/\s+/u).length * 350));

/**
 * An alert interrupts the course: sounds (bell, then siren) in the voice channel, then the announcement of a staff
 * member in the thread and the reaction of a student. Returns the number of turns used (zero when nobody can announce it).
 */
export const playAlert = Effect.fn("playAlert")(function* (input: {
  threadId: string;
  roomId: string | undefined;
  tts: VoiceTts["Service"];
  staff: readonly NpcDefinition[];
  students: readonly NpcDefinition[];
}) {
  const children = yield* Children;
  const ai = yield* SchoolAi;
  const soundsDir = yield* schoolEnv.SCHOOL_SOUNDS_DIR;
  const alert = (yield* Random.shuffle(ALERTS))[0];
  const student = (yield* Random.shuffle(input.students))[0];
  const announcer = alert === undefined ? undefined : pickAnnouncer(alert, input.staff);
  if (alert === undefined || student === undefined || announcer === undefined) return 0;

  // Say a line in the thread and, with a voice room, in the voice channel (or wait as long as a reader would):
  const deliver = (speaker: NpcDefinition, text: string) => Effect.gen(function* () {
    const say = children.request(speaker.id, { type: "say", channelId: input.threadId, text, files: [], scopeIds: [`thread:${input.threadId}`] }, ORDER_TIMEOUT_MS);
    const clip = input.roomId === undefined ? undefined : yield* input.tts.render(speaker.voice, text).pipe(Effect.catch(() => Effect.succeed(undefined)));
    const speak = clip === undefined || input.roomId === undefined ? Effect.sleep(readingDelayMs(text)) : children.request(speaker.id, { type: "play", file: clip.file, scopeId: `voice:${input.roomId}` }, clip.durationMs + ORDER_TIMEOUT_MS);
    yield* Effect.all([say, speak], { concurrency: 2, discard: true });
    yield* Effect.sleep("2 seconds");
  });

  // The sounds come first, played by the announcer in the voice channel (a missing file or player only skips the sound):
  if (input.roomId !== undefined) {
    for (const file of availableSounds(alert, soundsDir)) {
      yield* children.request(announcer.id, { type: "play", file, scopeId: `voice:${input.roomId}` }, SOUND_TIMEOUT_MS).pipe(
        Effect.catch((error) => Effect.logWarning(`Alert sound skipped: ${error.message}`)),
      );
    }
  }

  // The announcement: the title is fixed by the code, the words are the announcer's:
  const spoken = yield* ai.generate({
    npcId: announcer.id,
    instructions: `${announcer.persona}\nTu annonces une alerte à toute l'école, en pleine classe. ${alert.instructions} Deux phrases au plus, en français, dans ton caractère, sans markdown ni liste.`,
    conversation: "Fais ton annonce.",
  });
  const announcement = `**${alert.title}** ${spoken.text}`;
  yield* deliver(announcer, announcement);

  // One student reacts according to its conduct:
  const reaction = yield* ai.generate({
    npcId: student.id,
    instructions: `${student.persona}\nUne alerte vient d'être annoncée. ${student.conduct === "rowdy" ? "Tu fais une vanne ou une réplique impertinente (jamais grossière ni méchante) malgré le danger." : "Tu obéis calmement ou tu t'inquiètes poliment, comme un bon élève."} Une ou deux phrases, en français, sans markdown ni liste.`,
    conversation: `${announcer.displayName} vient d'annoncer : « ${announcement} » Réagis.`,
  });
  yield* deliver(student, reaction.text);
  return ALERT_TURNS;
});
