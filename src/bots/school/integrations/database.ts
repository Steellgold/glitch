import type { SQLInputValue } from "node:sqlite";
import { schoolEnv } from "#school/env";
import { Context, Effect, Layer, Schema } from "effect";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class SchoolDbError extends Schema.TaggedError<SchoolDbError>()("SchoolDbError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}

/** Run a synchronous database call and keep its failure as a typed error */
const trySchoolDb = <A>(label: string, call: () => A) =>
  Effect.try({
    try: call,
    catch: (cause) =>
      new SchoolDbError({
        message: `School database failed to ${label}`,
        cause
      })
  });

// Every table of the school (the database only holds school data, never Glitch data):
const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS topics (
    slug TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'disponible',
    used_at INTEGER,
    session_id INTEGER,
    sources_json TEXT
  );

  CREATE TABLE IF NOT EXISTS lesson_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_slug TEXT NOT NULL,
    status TEXT NOT NULL,
    thread_id TEXT,
    voice_channel_id TEXT,
    script_json TEXT,
    timing_json TEXT,
    audio_paths_json TEXT,
    sources_json TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS knowledge (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    npc_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    lesson_session_id INTEGER,
    question TEXT NOT NULL,
    belief TEXT NOT NULL,
    reference_answer TEXT NOT NULL,
    confidence REAL NOT NULL,
    source_user_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS knowledge_npc ON knowledge (npc_id, created_at);

  CREATE TABLE IF NOT EXISTS pending_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    npc_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    lesson_session_id INTEGER,
    question TEXT NOT NULL,
    reference_answer TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    channel_id TEXT,
    message_id TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS pending_questions_open ON pending_questions (npc_id, status);

  CREATE TABLE IF NOT EXISTS evaluations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    knowledge_id INTEGER NOT NULL,
    npc_id TEXT NOT NULL,
    verdict TEXT NOT NULL,
    score REAL NOT NULL,
    comment TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    npc_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    score REAL NOT NULL,
    out_of REAL NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS human_reputation (
    npc_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    truths INTEGER NOT NULL DEFAULT 0,
    lies INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (npc_id, user_id, subject)
  );

  CREATE TABLE IF NOT EXISTS dm_contacts (
    user_id TEXT NOT NULL,
    npc_id TEXT NOT NULL,
    first_seen_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, npc_id)
  );

  CREATE TABLE IF NOT EXISTS agent_exchange_counters (
    scope_id TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_usage_school (
    day TEXT NOT NULL,
    npc_id TEXT NOT NULL,
    requests INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, npc_id)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

// Tables emptied by the /reset command (the /config settings and the school flags are kept):
export const RESETTABLE_TABLES = [
  "topics",
  "lesson_sessions",
  "knowledge",
  "pending_questions",
  "evaluations",
  "grades",
  "human_reputation",
  "dm_contacts",
  "agent_exchange_counters",
  "ai_usage_school"
] as const;

// NPC ids that were persisted under their former French names:
const NPC_ID_TABLES = ["knowledge", "pending_questions", "evaluations", "grades", "human_reputation", "dm_contacts", "ai_usage_school"] as const;
const NPC_ID_RENAMES = [
  ["professeur", "teacher"],
  ["infirmiere", "nurse"],
  ["documentaliste", "librarian"],
  ["cantinier", "cook"],
  ["concierge", "caretaker"],
  ["proviseur", "principal"],
  ["secretaire", "secretary"],
  ["surveillant", "prefect"],
  ["psychologue", "psychologist"],
  ["technicien", "technician"]
] as const;

/** Rename the NPC ids stored by earlier versions, keeping notebooks, grades and reputation */
const migrateNpcIds = (database: DatabaseSync) => {
  for (const [oldId, newId] of NPC_ID_RENAMES) {
    for (const table of NPC_ID_TABLES) database.prepare(`UPDATE ${table} SET npc_id = ? WHERE npc_id = ?`).run(newId, oldId);
  }
};

/** Open the school database (a SQLite file shared by every school process) and create its tables */
export const makeSchoolDb = (path: string) =>
  Effect.acquireRelease(
    trySchoolDb("open", () => {
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      const database = new DatabaseSync(path);
      database.exec(SCHEMA);
      migrateNpcIds(database);

      return database;
    }),
    (database) => Effect.sync(() => database.close())
  ).pipe(
    Effect.map((database) =>
      SchoolDb.of({
        run: (sql, ...params) =>
          trySchoolDb("run a statement", () => {
            const result = database.prepare(sql).run(...params);
            return {
              changes: Number(result.changes)
            };
          }),
        all: <Row>(sql: string, ...params: SQLInputValue[]) =>
          trySchoolDb("read rows", () =>
            database
              .prepare(sql)
              .all(...params)
              .map((row) => ({ ...row }) as unknown as Row)
          ),
        get: <Row>(sql: string, ...params: SQLInputValue[]) =>
          trySchoolDb("read a row", () => {
            const row = database.prepare(sql).get(...params);
            return row === undefined ? undefined : ({ ...row } as unknown as Row);
          })
      })
    )
  );

/** The school database: topics, lessons, notebooks, grades, reputation, charter counters and AI usage */
export class SchoolDb extends Context.Service<
  SchoolDb,
  {
    /** Run a statement and return the number of changed rows */
    readonly run: (
      sql: string,
      ...params: SQLInputValue[]
    ) => Effect.Effect<
      {
        changes: number;
      },
      SchoolDbError
    >;
    /** Read every row of a query */
    readonly all: <Row>(sql: string, ...params: SQLInputValue[]) => Effect.Effect<Row[], SchoolDbError>;
    /** Read the first row of a query */
    readonly get: <Row>(sql: string, ...params: SQLInputValue[]) => Effect.Effect<Row | undefined, SchoolDbError>;
  }
>()("discord-agent/school/SchoolDb") {
  public static readonly layer = Layer.effect(
    SchoolDb,
    Effect.gen(function* () {
      return yield* makeSchoolDb(yield* schoolEnv.SCHOOL_DB_PATH);
    })
  );
}
