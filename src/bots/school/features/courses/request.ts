import { readFlag } from "#school/features/notebook/notebook";
import { SchoolDb } from "#school/integrations/database";
import { Effect } from "effect";

const MAX_SUBJECT_LENGTH = 60;

/** Keep a subject typed by a human short and plain: letters, digits, spaces, apostrophes and hyphens (it ends up in a search and in a prompt) */
export const cleanSubject = (raw: string) => {
  const subject = raw
    .replaceAll(/[^\p{L}\p{N}\s'’-]/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim()
    .slice(0, MAX_SUBJECT_LENGTH)
    .trim();
  return subject.length < 2 ? undefined : subject;
};

/** Read a course request in a message to the teacher ("pourrais-je avoir un cours de géographie ?"): undefined when it is not one, a subject only when the message names one */
export const parseCourseRequest = (content: string) => {
  const text = content
    .replaceAll(/<[@#!&]+\d+>/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
  const asks =
    /\b(?:fais|fait|faire|donne|donner|lance|lancer|avoir|demande|pourrais|pourriez|peux|peut|pouvez|voudrais|voudriez|veux|aimerais)\b[^.?!]*\bun cours\b/iu;

  if (!asks.test(text)) return undefined;

  const named = /\bun cours\s+(?:de|d'|d’|du|des|sur)\s*(.+)/iu.exec(text)?.[1];
  const subject = named === undefined ? undefined : cleanSubject(named.split(/[,.?!]|\s+(?:monsieur|madame|mademoiselle|s'il|stp|svp|please)\b/iu)[0] ?? "");
  return { subject };
};

/** Ask for a course now: one at a time, refused while another is in preparation or running (the claim is a row in the shared database) */
export const requestCourse = Effect.fn("requestCourse")(function* (subject: string | undefined, roomId: string | undefined) {
  if (yield* readFlag("paused")) return "paused" as const;

  const db = yield* SchoolDb;
  const { changes } = yield* db.run("INSERT INTO settings (key, value) VALUES ('course_busy', '1') ON CONFLICT (key) DO NOTHING");

  if (changes === 0) return "busy" as const;

  yield* Effect.sync(() =>
    process.send?.({
      type: "requestCourse",
      ...(subject === undefined ? {} : { subject }),
      ...(roomId === undefined ? {} : { roomId })
    })
  );
  return "started" as const;
});
