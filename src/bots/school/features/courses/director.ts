import type { CourseScript } from "#school/features/courses/script";
import type { Source } from "#school/features/courses/sources";
import type { Topic } from "#school/features/courses/topics";
import type { Clip } from "#school/features/voice/voice-tts";
import type { NpcDefinition } from "#school/npcs/definition";
import { COURSE_PARENT_CHANNEL_ID, schoolEnv } from "#school/env";
import { HARD_TURN_LIMIT } from "#school/features/charter/charter";
import { readConfig } from "#school/features/config/config";
import { playAlert } from "#school/features/courses/alerts";
import { planArrivals, playEarlyArrival, playLateArrival } from "#school/features/courses/arrivals";
import { INTERLUDE_TURNS, playInterlude } from "#school/features/courses/interlude";
import { nextCourseAt } from "#school/features/courses/schedule";
import { buildTurns, COURSE_TURNS, spokenWords, writeCourseScript } from "#school/features/courses/script";
import { writeSlides } from "#school/features/courses/slides";
import { fetchIllustration, gatherSources } from "#school/features/courses/sources";
import { claimTopic, createRequestedTopic, markTopicUsed, releaseTopic, seedTopics, setTopicAside } from "#school/features/courses/topics.store";
import { openQuestion, readFlag } from "#school/features/notebook/notebook";
import { VoiceTts } from "#school/features/voice/voice-tts";
import { SchoolAi } from "#school/integrations/ai";
import { SchoolDb } from "#school/integrations/database";
import { ALL_NPCS, schoolTeacher as teacher } from "#school/npcs/registry";
import { Children } from "#school/supervisor/children";
import { Clock, Effect, Queue, Random, Schema } from "effect";
import { join } from "node:path";

const PREPARATION_MS = 10 * 60 * 1000;
const ANNOUNCEMENT_MS = 5 * 60 * 1000;
/** Early arrivals need at least this much time before the start */
const EARLY_MIN_REMAINING_MS = 90 * 1000;
const QUESTION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TOPIC_ATTEMPTS = 3;
const MIN_WORDS = 550;
const MAX_WORDS = 950;
const ORDER_TIMEOUT_MS = 30_000;

/** Time to read a message when there is no voice: about a word every 350 ms, between 4 and 45 seconds */
export const readingDelayMs = (text: string) => Math.min(45_000, Math.max(4_000, text.split(/\s+/u).length * 350));

/** A staff member who knows the subject may be the single guest of a course */
export const pickGuest = (staff: readonly NpcDefinition[], topic: Topic) =>
  staff.find((member) => member.subjects.some((subject) => topic.category.includes(subject) || topic.label.toLowerCase().includes(subject)));

/** Prepare and give one course: sources, script, slides, audio, thread, then the lesson turn by turn (startAt undefined: a human asked for it, it starts five minutes after the preparation) */
export const runCourse = Effect.fn("runCourse")(function* (startAt: number | undefined, requestedSubject?: string, requestedRoomId?: string) {
  const children = yield* Children;
  const db = yield* SchoolDb;
  const ai = yield* SchoolAi;
  const tts = yield* VoiceTts;
  const audioDir = yield* schoolEnv.SCHOOL_AUDIO_DIR;
  const parentChannelId = COURSE_PARENT_CHANNEL_ID;
  const config = yield* readConfig();
  const turnLimit = Math.min(config.agentTurnLimit, HARD_TURN_LIMIT);
  let voiceMode = (yield* schoolEnv.SCHOOL_VOICE_ENABLED) && tts.enabled;

  // Check that the school can open: not paused, the teacher and at least two students online:
  if (yield* readFlag("paused")) return yield* Effect.logInfo("Course skipped: the school is paused");

  const readyIds = yield* children.ready();
  const onlineStudents = ALL_NPCS.filter((npc) => npc.kind === "student" && readyIds.includes(npc.id));

  if (!readyIds.includes(teacher.id) || onlineStudents.length < 2) return yield* Effect.logWarning(
    "Course skipped: the teacher and two students must be online"
  );

  // Draw topics until one has two reliable sources and a script that agrees with them (a rejected topic is set aside for good):
  const askers = (yield* Random.shuffle(onlineStudents)).slice(0, 2);
  let prepared:
    | {
        topic: Topic;
        sources: Source[];
        script: CourseScript;
      }
    | undefined;
  // A subject asked for by a human is tried again when its script fails, but it never falls back on another topic:
  let failure: "sources" | "script" | undefined;

  for (let attempt = 0; attempt < MAX_TOPIC_ATTEMPTS && prepared === undefined; attempt += 1) {
    const topic = requestedSubject === undefined ? yield* claimTopic() : yield* createRequestedTopic(requestedSubject);

    if (topic === undefined) return yield* Effect.logWarning("Course skipped: no topic left, add some to the catalogue");

    const sources = yield* gatherSources(topic.label).pipe(
      Effect.catch((error) => Effect.as(Effect.logWarning(`Sources failed for ${topic.slug}: ${error.message}`), []))
    );

    if (sources.length < 2) {
      yield* setTopicAside(topic.slug);
      failure = "sources";
      // More tries would find the same sources:
      if (requestedSubject !== undefined) break;

      continue;
    }

    const outcome = yield* writeCourseScript({
      teacher,
      topic: topic.label,
      sources,
      students: askers
    }).pipe(
      Effect.map((script) => ({
        script,
        error: undefined
      })),
      Effect.catch((error) =>
        Effect.succeed({
          script: undefined,
          error
        })
      )
    );
    if (outcome.error !== undefined) yield* Effect.logWarning(`Course script failed for ${topic.slug}: ${outcome.error.message}`);
    if (outcome.error?._tag === "SchoolAiBudgetError") {
      yield* releaseTopic(topic.slug);
      return yield* Effect.logWarning("Course skipped: the school AI budget is spent");
    }

    const script = outcome.script;
    const words = script === undefined ? 0 : spokenWords(script);
    const askerIds = askers.map((student) => student.id);

    const questionsValid =
      script !== undefined &&
      script.questions[0].studentId !== script.questions[1].studentId &&
      script.questions.every((question) => askerIds.includes(question.studentId));

    if (script === undefined || !script.sourcesAgree || words < MIN_WORDS || words > MAX_WORDS || !questionsValid) {
      yield* Effect.logWarning(
        `Topic ${topic.slug} rejected (script ${script === undefined ? "missing" : `${String(words)} words, sources agree: ${String(script.sourcesAgree)}, questions valid: ${String(questionsValid)}`})`
      );
      yield* setTopicAside(topic.slug);
      failure = "script";
      continue;
    }

    prepared = { topic, sources, script };
  }

  if (prepared === undefined && requestedSubject !== undefined) {
    yield* children
      .request(
        teacher.id,
        {
          type: "say",
          channelId: parentChannelId,
          text:
            failure === "sources"
              ? `Je n'ai pas trouvé assez de sources fiables pour un cours sur « ${requestedSubject} ». Proposez-moi un autre sujet.`
              : `Je n'ai pas réussi à écrire un cours correct sur « ${requestedSubject} » pour l'instant. Réessayez dans un moment ou reformulez le sujet.`,
          files: [],
          scopeIds: [`channel:${parentChannelId}`]
        },
        ORDER_TIMEOUT_MS
      )
      .pipe(Effect.ignore);
  }

  if (prepared === undefined) return yield* Effect.logWarning("Course skipped: no topic could be prepared");

  const { topic, sources, script } = prepared;

  // Lay the script out as eight turns, write the sources line and draw the slides:
  const sourcesText = `**Sources :**\n${sources.map((source) => `- ${source.title} : ${source.url} (consulté le ${source.accessedAt.slice(0, 10)})`).join("\n")}`;
  const turns = buildTurns(script, teacher.id, sourcesText);

  if (turns.length !== COURSE_TURNS) {
    yield* releaseTopic(topic.slug);
    return yield* Effect.logError("Course skipped: the script does not make eight turns");
  }

  const created = yield* db.get<{
    id: number;
  }>(
    "INSERT INTO lesson_sessions (topic_slug, status, script_json, sources_json, created_at) VALUES (?, 'prepared', ?, ?, ?) RETURNING id",
    topic.slug,
    JSON.stringify(script),
    JSON.stringify(sources),
    yield* Clock.currentTimeMillis
  );
  const sessionId = created?.id ?? 0;
  const illustration = script.slides.some((slide) => slide.illustration === true) ? yield* fetchIllustration(sources) : undefined;
  const slideFiles = yield* Effect.promise(() => writeSlides(join(audioDir, "sessions", String(sessionId)), script.slides, illustration));

  // Pre-render every clip with the voice of its speaker; one failure puts the course in text only:
  const clips: Clip[] = [];

  if (voiceMode) {
    for (const turn of turns) {
      const speaker = ALL_NPCS.find((npc) => npc.id === turn.speakerId);
      const clip =
        speaker === undefined
          ? undefined
          : yield* tts
              .render(speaker.voice, turn.text)
              .pipe(Effect.catch((error) => Effect.as(Effect.logWarning(`Voice rendering failed, course in text only: ${error.message}`), undefined)));

      if (clip === undefined) {
        voiceMode = false;
        break;
      }

      clips.push(clip);
    }

    if (voiceMode) yield* Effect.logInfo(`Course audio: ${String(Math.round(clips.reduce((sum, clip) => sum + clip.durationMs, 0) / 1000))}s`);
  }

  yield* db.run(
    "UPDATE lesson_sessions SET timing_json = ?, audio_paths_json = ? WHERE id = ?",
    JSON.stringify(clips.map((clip) => clip.durationMs)),
    JSON.stringify(clips.map((clip) => clip.file)),
    sessionId
  );

  // Get the course room (the one a human chose, or one drawn in the audio category), or skip the course:
  let roomId: string | undefined;

  if (voiceMode) {
    const picked = yield* children
      .request(
        teacher.id,
        {
          type: "courseRoom",
          // The teacher, the students and one visitor:
          botsNeeded: onlineStudents.length + 2,
          ...(requestedRoomId === undefined ? {} : { forcedRoomId: requestedRoomId })
        },
        ORDER_TIMEOUT_MS
      )
      .pipe(Effect.catch((error) => Effect.as(Effect.logWarning(`Course room unavailable: ${error.message}`), undefined)));

    if (picked === undefined || picked === "none") {
      yield* releaseTopic(topic.slug);
      yield* db.run("UPDATE lesson_sessions SET status = 'skipped' WHERE id = ?", sessionId);
      return yield* Effect.logWarning("Course skipped: no voice room");
    }

    roomId = picked;
  }

  // The teacher joins the room and puts the course in its status (a voice channel status of the AGENTS category), the others join at the start:
  const joined: string[] = [];
  const openRoom = Effect.gen(function* () {
    if (roomId === undefined || joined.includes(teacher.id)) return;

    const ok = yield* children
      .request(
        teacher.id,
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

    if (!ok) {
      voiceMode = false;
      return;
    }

    joined.push(teacher.id);
    yield* children
      .request(
        teacher.id,
        {
          type: "setVoiceStatus",
          channelId: roomId,
          status: `Cours : ${topic.label}`.slice(0, 100)
        },
        ORDER_TIMEOUT_MS
      )
      .pipe(Effect.catch((error) => Effect.logWarning(`Voice channel status not set: ${error.message}`)));
  });
  const leaveAll = Effect.gen(function* () {
    if (roomId !== undefined && joined.includes(teacher.id)) yield* children
      .request(
        teacher.id,
        {
          type: "setVoiceStatus",
          channelId: roomId,
          status: ""
        },
        ORDER_TIMEOUT_MS
      )
      .pipe(Effect.ignore);
    yield* Effect.forEach(joined, (npcId) => children.request(npcId, { type: "leave" }, ORDER_TIMEOUT_MS).pipe(Effect.ignore), { discard: true });
  });

  // Who comes early, who comes late (most courses: nobody):
  const arrivals = yield* planArrivals(onlineStudents);

  // A course asked for by a human follows the same path as a scheduled one: the start is five minutes after the end of the preparation:
  const start = startAt ?? (yield* Clock.currentTimeMillis) + ANNOUNCEMENT_MS;

  // Announce five minutes before the start with the meeting place (no mention), the teacher already in the room, then wait for the start:
  {
    yield* Effect.sleep(Math.max(0, start - ANNOUNCEMENT_MS - (yield* Clock.currentTimeMillis)));
    yield* openRoom;
    const place =
      roomId === undefined || !voiceMode ? "dans le fil du cours, qui s'ouvrira ici" : `dans le salon vocal <#${roomId}>, le fil du cours s'ouvrira ici`;
    yield* children
      .request(
        teacher.id,
        {
          type: "say",
          channelId: parentChannelId,
          text: `Cours dans cinq minutes : **${topic.label}**. Rendez-vous ${place}.`,
          files: [],
          scopeIds: [`channel:${parentChannelId}`]
        },
        ORDER_TIMEOUT_MS
      )
      .pipe(Effect.catch((error) => Effect.logWarning(`Announcement not sent: ${error.message}`)));
    // Some students come early and chat with the teacher, waiting a little between them (only when the room is open and there is time):
    for (const student of arrivals.early) {
      if (!voiceMode || roomId === undefined || start - (yield* Clock.currentTimeMillis) < EARLY_MIN_REMAINING_MS) break;

      yield* Effect.sleep((5 + Math.floor((yield* Random.next) * 40)) * 1000);
      if (yield* playEarlyArrival({ roomId, tts, teacher }, student).pipe(Effect.catch(() => Effect.succeed(false)))) joined.push(student.id);
    }

    yield* Effect.sleep(Math.max(0, start - (yield* Clock.currentTimeMillis)));
  }

  // Open the course thread (the only Discord write of the school, checked by the charter), and use the topic for good:
  const threadId = yield* children.request(
    teacher.id,
    {
      type: "createThread",
      name: `Session du ${new Date(yield* Clock.currentTimeMillis).toLocaleDateString("fr-FR", { timeZone: config.timeZone })} : ${topic.label}`.slice(0, 100)
    },
    ORDER_TIMEOUT_MS
  );

  if (threadId === undefined) {
    yield* releaseTopic(topic.slug);
    yield* leaveAll;
    return yield* Effect.logWarning("Course skipped: no thread was created");
  }

  yield* markTopicUsed(topic.slug, sessionId, JSON.stringify(sources));
  yield* db.run("UPDATE lesson_sessions SET status = 'running', thread_id = ?, voice_channel_id = ? WHERE id = ?", threadId, roomId ?? null, sessionId);

  // The teacher and the students join the voice channel, one after the other (the staff only comes for its own scene, then leaves):
  yield* openRoom;
  const participants = ALL_NPCS.filter((npc) => readyIds.includes(npc.id) && (npc.kind === "teacher" || npc.kind === "student"));

  if (roomId !== undefined) {
    for (const npc of participants) {
      if (joined.includes(npc.id) || arrivals.late.some((student) => student.id === npc.id)) continue;

      const ok = yield* children
        .request(
          npc.id,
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
      if (ok) joined.push(npc.id);
      yield* Effect.sleep("2 seconds");
    }
  }

  // Maybe a staff member walks in after one of the teacher's explanations (only when the turn limit leaves room for it):
  const interludeChance = config.interludeChance;
  const interludeAfter =
    turnLimit >= COURSE_TURNS + INTERLUDE_TURNS && (yield* Random.next) < interludeChance ? (yield* Random.shuffle([1, 4, 6]))[0] : undefined;
  const alertInstead = (yield* Random.next) < config.alertShare;
  let extraTurns = 0;

  // Give the lesson turn by turn: the message with its slide in the thread, and the clip in the voice channel:
  yield* Effect.gen(function* () {
    for (const [index, turn] of turns.entries()) {
      const slideFile = turn.slide === undefined ? undefined : slideFiles[turn.slide];
      const say = children.request(
        turn.speakerId,
        {
          type: "say",
          channelId: threadId,
          text: turn.display,
          files: slideFile === undefined ? [] : [slideFile],
          scopeIds: [`thread:${threadId}`]
        },
        ORDER_TIMEOUT_MS
      );
      const clip = clips[index];
      const speak =
        voiceMode && roomId !== undefined && clip !== undefined
          ? children.request(
              turn.speakerId,
              {
                type: "play",
                file: clip.file,
                scopeId: `voice:${roomId}`
              },
              clip.durationMs + ORDER_TIMEOUT_MS
            )
          : Effect.sleep(readingDelayMs(turn.text));
      yield* Effect.all([say, speak], {
        concurrency: 2,
        discard: true
      });
      yield* Effect.sleep("2 seconds");

      // The late students come in after the intro and the teacher reacts (spoken only, the thread keeps its limit):
      if (index === 0 && voiceMode && roomId !== undefined) {
        for (const student of arrivals.late) {
          if (yield* playLateArrival({ roomId, tts, teacher }, student).pipe(Effect.catch(() => Effect.succeed(false)))) joined.push(student.id);
        }
      }

      // The visit of a staff member (a failure only skips the scene, the course goes on):
      if (index === interludeAfter) {
        extraTurns += yield* (alertInstead ? playAlert : playInterlude)({
          threadId,
          roomId,
          tts,
          staff: ALL_NPCS.filter((npc) => npc.kind === "staff" && readyIds.includes(npc.id)),
          students: onlineStudents
        }).pipe(Effect.catch((error) => Effect.as(Effect.logWarning(`Interlude skipped: ${String(error)}`), 0)));
      }
    }

    // Answer the questions the humans wrote in the thread, once (their messages gave the agents a fresh start):
    const written = yield* children.request(
      teacher.id,
      {
        type: "readHumanMessages",
        channelId: threadId
      },
      ORDER_TIMEOUT_MS
    );
    const questions = written === undefined ? [] : yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.String)))(written);

    if (questions.length > 0) {
      const answer = yield* ai.generate({
        npcId: teacher.id,
        instructions: `${teacher.persona}\nAnswer the students' questions in at most four sentences, using only what the sources say. If they do not answer, say so and refer back to the sources.`,
        conversation: `Sources:\n${sources.map((source) => source.text).join("\n\n")}\n\nQuestions:\n${questions.join("\n")}`
      });
      yield* children.request(
        teacher.id,
        {
          type: "say",
          channelId: threadId,
          text: answer.text,
          files: [],
          scopeIds: [`thread:${threadId}`]
        },
        ORDER_TIMEOUT_MS
      );
    }

    // A guest of the school adds a short remark, only when the turn limit leaves room after the eight turns of the course:
    const guest =
      turnLimit > COURSE_TURNS + extraTurns
        ? pickGuest(
            ALL_NPCS.filter((npc) => npc.kind === "staff" && readyIds.includes(npc.id)),
            topic
          )
        : undefined;

    if (guest !== undefined) {
      const remark = yield* ai.generate({
        npcId: guest.id,
        instructions: `${guest.persona}\nYou drop by at the end of the course about "${topic.label}". Make a short remark (two sentences) related to your job, without stating any number or date.`,
        conversation: "Say your remark to the students."
      });
      yield* children.request(
        guest.id,
        {
          type: "say",
          channelId: threadId,
          text: remark.text,
          files: [],
          scopeIds: [`thread:${threadId}`]
        },
        ORDER_TIMEOUT_MS
      );
    }
  }).pipe(Effect.ensuring(leaveAll));

  // The reference questions feed the next evaluations: each student will ask one of them to humans:
  for (const [index, student] of onlineStudents.entries()) {
    const question = script.questions[index % 2];

    if (question === undefined) continue;

    yield* openQuestion({
      npcId: student.id,
      subject: topic.category,
      lessonSessionId: sessionId,
      question: question.question,
      referenceAnswer: question.referenceAnswer,
      ttlMs: QUESTION_TTL_MS
    });
  }

  yield* db.run("UPDATE lesson_sessions SET status = 'done' WHERE id = ?", sessionId);
  yield* Effect.logInfo(`Course ${String(sessionId)} given: ${topic.label}`);
});

/** Plan courses forever: wait for the next slot (or a human request), then run the course */
export const courseLoop = Effect.gen(function* () {
  const children = yield* Children;
  yield* seedTopics();
  // A course lock left by a stopped supervisor would block every course:
  const db = yield* SchoolDb;
  yield* db.run("DELETE FROM settings WHERE key = 'course_busy'");
  yield* Effect.forever(
    Effect.gen(function* () {
      // The planning is read at each course, so a change made with /config applies to the next one:
      const config = yield* readConfig();
      const window = {
        intervalMinutes: config.courseIntervalMinutes,
        jitterMinutes: config.courseJitterMinutes,
        startHour: config.courseStartHour,
        endHour: config.courseEndHour,
        timeZone: config.timeZone
      };
      const now = yield* Clock.currentTimeMillis;
      const startAt = nextCourseAt(now, window, yield* Random.next);
      yield* Effect.logInfo(`Next course at ${new Date(startAt).toISOString()}`);

      // Wake up ten minutes before the slot, or at once when a human asks for a course:
      const requested = yield* Effect.raceFirst(
        Effect.sleep(Math.max(0, startAt - now - PREPARATION_MS)).pipe(Effect.as(undefined)),
        Queue.take(children.courseRequests)
      );

      // A scheduled course takes the lock when its preparation starts (a human request took it already, in its command):
      if (requested === undefined) {
        const { changes } = yield* db.run("INSERT INTO settings (key, value) VALUES ('course_busy', '1') ON CONFLICT (key) DO NOTHING");

        if (changes === 0) return yield* Effect.sleep("1 minute");
      }

      yield* runCourse(requested === undefined ? startAt : undefined, requested?.subject, requested?.roomId).pipe(
        Effect.catchCause((cause) => Effect.logError("Course failed:", cause)),
        Effect.ensuring(db.run("DELETE FROM settings WHERE key = 'course_busy'").pipe(Effect.ignore))
      );
    })
  );
});
