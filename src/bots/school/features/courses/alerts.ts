import type { VoiceTts } from "#school/features/voice/voice-tts";
import type { NpcDefinition } from "#school/npcs/definition";
import { schoolEnv } from "#school/env";
import { joinRoom, leaveRoom } from "#school/features/courses/interlude";
import { SchoolAi } from "#school/integrations/ai";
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
    id: "fire",
    title: "ALERTE INCENDIE",
    announcers: ["cpe", "principal", "prefect", "caretaker"],
    sounds: ["bell.wav", "fire-alarm.wav"],
    instructions:
      "The fire alarm is ringing. Give the instructions: stop everything, leave your bags, leave in line by the stairs, gather in the courtyard. Stay calm and firm."
  },
  {
    id: "lockdown",
    title: "ALERTE INTRUSION",
    announcers: ["principal", "cpe", "prefect"],
    sounds: ["intrusion-alert.wav"],
    instructions:
      "A lockdown drill has been triggered. Give the instructions: lock yourselves in, turn off the lights, stay away from the windows, answer nobody, total silence. Say it is a drill, but speak with the utmost seriousness."
  },
  {
    id: "tsunami",
    title: "ALERTE TSUNAMI",
    announcers: ["principal", "cpe", "caretaker"],
    sounds: ["siren.wav"],
    instructions:
      "A tsunami alert (drill) has been issued. Give the instructions: go up to the highest floor, do not stay on the ground floor, do not take the elevator. Use a serious tone, with a hint of disbelief since the school is far from the sea."
  },
  {
    id: "earthquake",
    title: "ALERTE SEISME",
    announcers: ["cpe", "principal", "nurse"],
    sounds: ["bell.wav", "earthquake.wav"],
    instructions:
      "A tremor has just shaken the school. Give the instructions: get under the desks, protect your heads, stay still until the shaking stops, then evacuate calmly."
  }
];

/** The sound files of an alert that exist in the sounds folder */
export const availableSounds = (alert: Alert, soundsDir: string) => alert.sounds.map((name) => join(soundsDir, name)).filter((file) => existsSync(file));

/** Who announces an alert: the first preferred staff member that is online, else any staff member online */
export const pickAnnouncer = (alert: Alert, staff: readonly NpcDefinition[]) =>
  alert.announcers.map((id) => staff.find((member) => member.id === id)).find((member) => member !== undefined) ?? staff[0];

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

  // The announcer is in the voice room only for the alert (undefined when it could not join: the alert stays in text):
  const roomId = (yield* joinRoom(announcer.id, input.roomId)) ? input.roomId : undefined;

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
      const clip = roomId === undefined ? undefined : yield* input.tts.render(speaker.voice, text).pipe(Effect.catch(() => Effect.succeed(undefined)));
      const speak =
        clip === undefined || roomId === undefined
          ? Effect.sleep(readingDelayMs(text))
          : children.request(
              speaker.id,
              {
                type: "play",
                file: clip.file,
                scopeId: `voice:${roomId}`
              },
              clip.durationMs + ORDER_TIMEOUT_MS
            );
      yield* Effect.all([say, speak], {
        concurrency: 2,
        discard: true
      });
      yield* Effect.sleep("2 seconds");
    });

  try {
    // The sounds come first, played by the announcer in the voice channel (a missing file or player only skips the sound):
    if (roomId !== undefined) {
      for (const file of availableSounds(alert, soundsDir)) {
        yield* children
          .request(
            announcer.id,
            {
              type: "play",
              file,
              scopeId: `voice:${roomId}`
            },
            SOUND_TIMEOUT_MS
          )
          .pipe(Effect.catch((error) => Effect.logWarning(`Alert sound skipped: ${error.message}`)));
      }
    }

    // The announcement: the title is fixed by the code, the words are the announcer's:
    const spoken = yield* ai.generate({
      npcId: announcer.id,
      instructions: `${announcer.persona}\nYou are announcing an alert to the whole school, in the middle of class. ${alert.instructions} At most two sentences, in character, without markdown or lists.`,
      conversation: "Make your announcement."
    });
    const announcement = `**${alert.title}** ${spoken.text}`;
    yield* deliver(announcer, announcement);

    // One student reacts according to its conduct:
    const reaction = yield* ai.generate({
      npcId: student.id,
      instructions: `${student.persona}\nAn alert has just been announced. ${student.conduct === "rowdy" ? "You make a joke or a cheeky remark (never rude or mean) despite the danger." : "You obey calmly or worry politely, like a good student."} One or two sentences, without markdown or lists.`,
      conversation: `${announcer.displayName} just announced: "${announcement}" React to it.`
    });
    yield* deliver(student, reaction.text);
  } finally {
    yield* leaveRoom(announcer.id);
  }

  return ALERT_TURNS;
});
