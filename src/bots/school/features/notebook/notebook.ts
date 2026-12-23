import { SchoolDb } from "#school/integrations/database";
import { Clock, Effect } from "effect";

export type Verdict = "correct" | "partiel" | "faux";

/** Share of a human's answers that were true, softened by one true and one false answer of doubt (0.5 when unknown) */
export const trustFromCounts = (truths: number, lies: number) => (truths + 1) / (truths + lies + 2);

/**
 * Probability that a student keeps what a human told it:
 * the more credulous the student and the more trusted the human, the higher
 */
export const acceptProbability = (credulity: number, trust: number) => Math.min(1, Math.max(0, credulity * (0.4 + 0.6 * trust)));

/** Points out of 20 for a verdict */
export const scoreFor = (verdict: Verdict) => (verdict === "correct" ? 20 : verdict === "partiel" ? 10 : 0);

/** Average of scores (out of 20), rounded to one decimal, or null without any */
export const averageScore = (scores: readonly number[]) =>
  scores.length === 0 ? null : Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;

export type KnowledgeRow = {
  id: number;
  npc_id: string;
  subject: string;
  lesson_session_id: number | null;
  question: string;
  belief: string;
  reference_answer: string;
  confidence: number;
  source_user_id: string | null;
  created_at: number;
};

export type PendingQuestionRow = {
  id: number;
  npc_id: string;
  subject: string;
  lesson_session_id: number | null;
  question: string;
  reference_answer: string;
  status: string;
  channel_id: string | null;
  message_id: string | null;
  created_at: number;
  expires_at: number;
};

/** Trust of a student in a human on a subject */
export const trustOf = Effect.fn("trustOf")(function* (npcId: string, userId: string, subject: string) {
  const db = yield* SchoolDb;
  const row = yield* db.get<{
    truths: number;
    lies: number;
  }>("SELECT truths, lies FROM human_reputation WHERE npc_id = ? AND user_id = ? AND subject = ?", npcId, userId, subject);
  return trustFromCounts(row?.truths ?? 0, row?.lies ?? 0);
});

/** A human told the truth or a lie to a student on a subject */
export const recordReputation = Effect.fn("recordReputation")(function* (npcId: string, userId: string, subject: string, truthful: boolean) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run(
    `INSERT INTO human_reputation (npc_id, user_id, subject, truths, lies, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (npc_id, user_id, subject) DO UPDATE SET truths = truths + excluded.truths, lies = lies + excluded.lies, updated_at = excluded.updated_at`,
    npcId,
    userId,
    subject,
    truthful ? 1 : 0,
    truthful ? 0 : 1,
    now
  );
});

/** Save a question a student must ask humans */
export const openQuestion = Effect.fn("openQuestion")(function* (input: {
  npcId: string;
  subject: string;
  lessonSessionId: number | null;
  question: string;
  referenceAnswer: string;
  ttlMs: number;
}) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run(
    "INSERT INTO pending_questions (npc_id, subject, lesson_session_id, question, reference_answer, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    input.npcId,
    input.subject,
    input.lessonSessionId,
    input.question,
    input.referenceAnswer,
    now,
    now + input.ttlMs
  );
});

/** Where the student asked its question, so a reply to that message is recognised as the answer */
export const markQuestionAsked = Effect.fn("markQuestionAsked")(function* (id: number, channelId: string, messageId: string) {
  const db = yield* SchoolDb;
  yield* db.run("UPDATE pending_questions SET channel_id = ?, message_id = ? WHERE id = ?", channelId, messageId, id);
});

/** The next question of a student that is still waiting (and not expired) */
export const nextOpenQuestion = Effect.fn("nextOpenQuestion")(function* (npcId: string) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  return yield* db.get<PendingQuestionRow>(
    "SELECT * FROM pending_questions WHERE npc_id = ? AND status = 'open' AND expires_at > ? ORDER BY id LIMIT 1",
    npcId,
    now
  );
});

/** The open question of a student that a given message answers (a reply to the question message) */
export const questionAnsweredBy = Effect.fn("questionAnsweredBy")(function* (npcId: string, repliedMessageId: string) {
  const db = yield* SchoolDb;
  return yield* db.get<PendingQuestionRow>("SELECT * FROM pending_questions WHERE npc_id = ? AND status = 'open' AND message_id = ?", npcId, repliedMessageId);
});

export const closeQuestion = Effect.fn("closeQuestion")(function* (id: number, status: "answered" | "expired") {
  const db = yield* SchoolDb;
  yield* db.run("UPDATE pending_questions SET status = ? WHERE id = ?", status, id);
});

/** Write what a student now believes in its notebook */
export const rememberBelief = Effect.fn("rememberBelief")(function* (input: {
  npcId: string;
  subject: string;
  lessonSessionId: number | null;
  question: string;
  belief: string;
  referenceAnswer: string;
  confidence: number;
  sourceUserId: string | null;
}) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run(
    "INSERT INTO knowledge (npc_id, subject, lesson_session_id, question, belief, reference_answer, confidence, source_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    input.npcId,
    input.subject,
    input.lessonSessionId,
    input.question,
    input.belief,
    input.referenceAnswer,
    input.confidence,
    input.sourceUserId,
    now
  );
});

/** The latest notebook entries of a student, newest first */
export const recentBeliefs = Effect.fn("recentBeliefs")(function* (npcId: string, limit: number) {
  const db = yield* SchoolDb;
  return yield* db.all<KnowledgeRow>("SELECT * FROM knowledge WHERE npc_id = ? ORDER BY id DESC LIMIT ?", npcId, limit);
});

/** Notebook entries the teacher has not graded yet */
export const ungradedBeliefs = Effect.fn("ungradedBeliefs")(function* (npcId: string) {
  const db = yield* SchoolDb;
  return yield* db.all<KnowledgeRow>("SELECT * FROM knowledge WHERE npc_id = ? AND id NOT IN (SELECT knowledge_id FROM evaluations) ORDER BY id", npcId);
});

/** Save the teacher's verdict on a notebook entry, and the reputation of the human who taught it */
export const saveEvaluation = Effect.fn("saveEvaluation")(function* (knowledge: KnowledgeRow, verdict: Verdict, comment: string) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run(
    "INSERT INTO evaluations (knowledge_id, npc_id, verdict, score, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    knowledge.id,
    knowledge.npc_id,
    verdict,
    scoreFor(verdict),
    comment,
    now
  );
  if (knowledge.source_user_id !== null) yield* recordReputation(knowledge.npc_id, knowledge.source_user_id, knowledge.subject, verdict === "correct");
});

/** Save a test grade (out of 20) of a student */
export const saveGrade = Effect.fn("saveGrade")(function* (npcId: string, subject: string, score: number) {
  const db = yield* SchoolDb;
  const now = yield* Clock.currentTimeMillis;
  yield* db.run("INSERT INTO grades (npc_id, subject, score, out_of, created_at) VALUES (?, ?, ?, 20, ?)", npcId, subject, score, now);
});

/** Average grade of a student (null without any grade) */
export const studentAverage = Effect.fn("studentAverage")(function* (npcId: string) {
  const db = yield* SchoolDb;
  const rows = yield* db.all<{
    score: number;
  }>("SELECT score FROM grades WHERE npc_id = ?", npcId);
  return averageScore(rows.map((row) => row.score));
});

/** Humans ranked by how often they lied to students (the liars board) */
export const liarsBoard = Effect.fn("liarsBoard")(function* (limit: number) {
  const db = yield* SchoolDb;
  return yield* db.all<{
    user_id: string;
    lies: number;
    truths: number;
  }>("SELECT user_id, SUM(lies) AS lies, SUM(truths) AS truths FROM human_reputation GROUP BY user_id HAVING SUM(lies) > 0 ORDER BY lies DESC LIMIT ?", limit);
});

/** Forget a human: reputation, direct message contacts and the link between them and what students learned */
export const forgetUserData = Effect.fn("forgetUserData")(function* (userId: string) {
  const db = yield* SchoolDb;
  yield* db.run("DELETE FROM human_reputation WHERE user_id = ?", userId);
  yield* db.run("DELETE FROM dm_contacts WHERE user_id = ?", userId);
  yield* db.run("UPDATE knowledge SET source_user_id = NULL WHERE source_user_id = ?", userId);
});

/** Read a boolean setting (false when never set) */
export const readFlag = Effect.fn("readFlag")(function* (key: string) {
  const db = yield* SchoolDb;
  const row = yield* db.get<{
    value: string;
  }>("SELECT value FROM settings WHERE key = ?", key);
  return row?.value === "1";
});

export const writeFlag = Effect.fn("writeFlag")(function* (key: string, value: boolean) {
  const db = yield* SchoolDb;
  yield* db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value ? "1" : "0");
});
