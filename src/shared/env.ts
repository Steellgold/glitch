import { Config } from "effect";
import "dotenv/config";

/** Environment variables shared by every bot process */
export const coreEnv = {
  // Optional: grace period between SIGTERM and SIGKILL given by the hosting platform to finish in-flight work:
  SHUTDOWN_GRACE_SECONDS: Config.Int("SHUTDOWN_GRACE_SECONDS").pipe(Config.withDefault(0)),
};
