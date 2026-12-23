import { NodeRuntime } from "@effect/platform-node";
import { loggerLayer } from "#core/logger";
import { AiStats } from "#core/stats.client";
import { courseLoop } from "#school/course/director";
import { schoolEnv } from "#school/env";
import { AgentCharter } from "#school/integrations/agent-charter";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { SchoolDb } from "#school/integrations/school-db.client";
import { Children } from "#school/supervisor/children";
import { VoiceTts } from "#school/voice/voice-tts";
import { Cause, Config, Effect, Layer } from "effect";

// The supervisor starts one process per school bot and runs the course director (it holds no Discord token itself):
const dbLayer = Layer.mergeAll(SchoolDb.layer, AiStats.layerAt(schoolEnv.SCHOOL_STATS_DB_PATH));
const servicesLayer = Layer.mergeAll(
  AgentCharter.layer,
  SchoolAi.layer,
  VoiceTts.layer,
  Children.layer,
).pipe(Layer.provideMerge(dbLayer));

// Validate the whole configuration before starting, and log fatal failures with the application logger:
Config.all(schoolEnv).pipe(
  Effect.andThen(courseLoop.pipe(Effect.scoped, Effect.provide(servicesLayer))),
  Effect.tapCause((cause) => Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("School supervisor stopped after a failure:", cause)),
  Effect.provide(loggerLayer),
  NodeRuntime.runMain({ disableErrorReporting: true }),
);
