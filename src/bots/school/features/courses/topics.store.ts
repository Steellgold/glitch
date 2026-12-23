import type { Topic } from "#school/features/courses/topics";
import { TOPICS } from "#school/features/courses/topics";
import { SchoolDb } from "#school/integrations/database";
import { Clock, Effect, Random } from "effect";

/** Add the home catalogue to the database (a topic already there keeps its status) */
export const seedTopics = Effect.fn("seedTopics")(function* () {
  const db = yield* SchoolDb;

  for (const topic of TOPICS) {
    yield* db.run("INSERT OR IGNORE INTO topics (slug, label, category) VALUES (?, ?, ?)", topic.slug, topic.label, topic.category);
  }
});

/** Draw an available topic at random and reserve it ("en_cours") so no other course can pick it, even after a restart */
export const claimTopic = Effect.fn("claimTopic")(function* () {
  const db = yield* SchoolDb;
  const candidates = yield* db.all<Topic>("SELECT slug, label, category FROM topics WHERE status = 'disponible'");

  if (candidates.length === 0) return undefined;

  const shuffled = yield* Random.shuffle(candidates);

  for (const candidate of shuffled) {
    // The status check inside the UPDATE keeps the claim atomic when two processes race:
    const { changes } = yield* db.run("UPDATE topics SET status = 'en_cours' WHERE slug = ? AND status = 'disponible'", candidate.slug);

    if (changes === 1) return candidate;
  }

  return undefined;
});

/** A course asked for by a human: a one-off topic, reserved at once */
export const createRequestedTopic = Effect.fn("createRequestedTopic")(function* (subject: string) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  const topic: Topic = {
    slug: `demande-${String(now)}`,
    label: subject.charAt(0).toUpperCase() + subject.slice(1),
    category: "demande"
  };
  yield* db.run("INSERT INTO topics (slug, label, category, status) VALUES (?, ?, ?, 'en_cours')", topic.slug, topic.label, topic.category);
  return topic;
});

/** The course happens: the topic is used for good, with its session and sources */
export const markTopicUsed = Effect.fn("markTopicUsed")(function* (slug: string, sessionId: number, sourcesJson: string) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run("UPDATE topics SET status = 'utilisé', used_at = ?, session_id = ?, sources_json = ? WHERE slug = ?", now, sessionId, sourcesJson, slug);
});

/** The course did not start: the reserved topic goes back to the available ones */
export const releaseTopic = Effect.fn("releaseTopic")(function* (slug: string) {
  const db = yield* SchoolDb;
  yield* db.run("UPDATE topics SET status = 'disponible' WHERE slug = ? AND status = 'en_cours'", slug);
});

/** The topic cannot be taught (not enough reliable sources): it is set aside and never drawn again */
export const setTopicAside = Effect.fn("setTopicAside")(function* (slug: string) {
  const db = yield* SchoolDb;
  yield* db.run("UPDATE topics SET status = 'écarté' WHERE slug = ?", slug);
});

/** Topics still available */
export const countAvailableTopics = Effect.fn("countAvailableTopics")(function* () {
  const db = yield* SchoolDb;
  const row = yield* db.get<{
    total: number;
  }>("SELECT COUNT(*) AS total FROM topics WHERE status = 'disponible'");
  return row?.total ?? 0;
});
