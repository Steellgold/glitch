import { Config } from "effect";
import "dotenv/config";

/** Environment variables shared by every bot process */
export const coreEnv = {
  // Set by Railway: delay between SIGTERM and SIGKILL, used to finish in-flight work before a deployment stops:
  RAILWAY_DEPLOYMENT_DRAINING_SECONDS: Config.Int("RAILWAY_DEPLOYMENT_DRAINING_SECONDS").pipe(Config.withDefault(0)),
};
