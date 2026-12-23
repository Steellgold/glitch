import type { Order } from "#school/ipc";
import type { ChildProcess } from "node:child_process";
import { NpcEvent } from "#school/ipc";
import { enabledNpcs } from "#school/npcs/registry";
import { Context, Effect, Layer, Queue, Schema } from "effect";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const RESTART_DELAY_MS = 5000;

export class ChildError extends Schema.TaggedError<ChildError>()("ChildError", { message: Schema.String, cause: Schema.Defect() }) {}

/** An order without its id (the supervisor adds one) */
export type OrderInput = Order extends infer O ? O extends { id: string } ? Omit<O, "id"> : never : never;

/** The NPC processes: one child process per bot, each with its own token only */
export class Children extends Context.Service<Children, {
  /** NPC ids whose process is connected to Discord and ready */
  readonly ready: () => Effect.Effect<readonly string[]>;
  /** Send an order to one NPC and wait for its reply (undefined data when the order has none) */
  readonly request: (npcId: string, order: OrderInput, timeoutMs: number) => Effect.Effect<string | undefined, ChildError>;
  /** Fills each time a human asks for a course now */
  readonly courseRequests: Queue.Queue<undefined>;
}>()("discord-agent/school/Children") {
  public static readonly layer = Layer.effect(Children, Effect.gen(function* () {
    const courseRequests = yield* Queue.unbounded<undefined>();
    const processes = new Map<string, ChildProcess>();
    const readyIds = new Set<string>();
    const pending = new Map<string, { npcId: string; resolve: (data: string | undefined) => void; reject: (error: Error) => void }>();
    let stopping = false;

    const entry = fileURLToPath(new URL("../main.ts", import.meta.url));

    const start = (npcId: string, token: string) => {
      // The child gets its own token and no other bot token:
      const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.endsWith("_BOT_TOKEN")));
      const child = fork(entry, [], { env: { ...environment, SCHOOL_NPC_ID: npcId, SCHOOL_NPC_TOKEN: token }, execArgv: ["--import", "@swc-node/register/esm-register"] });
      processes.set(npcId, child);

      child.on("message", (raw) => {
        const event = Schema.decodeUnknownSync(NpcEvent)(raw);
        if (event.type === "ready") readyIds.add(event.npcId);
        if (event.type === "requestCourse") Queue.offerUnsafe(courseRequests, undefined);
        if (event.type === "reply") {
          const waiting = pending.get(event.id);
          pending.delete(event.id);
          if (waiting === undefined) return;
          if (event.ok) waiting.resolve(event.data);
          else waiting.reject(new Error(event.error ?? "order failed"));
        }
      });

      child.on("exit", (code) => {
        processes.delete(npcId);
        readyIds.delete(npcId);
        for (const [id, waiting] of pending) {
          if (waiting.npcId !== npcId) continue;
          pending.delete(id);
          waiting.reject(new Error(`${npcId} stopped`));
        }
        if (stopping) return;
        process.stderr.write(`[school] ${npcId} stopped with code ${String(code)}, restarting in ${String(RESTART_DELAY_MS / 1000)}s\n`);
        // ponytail: a fixed delay restart, add a growing backoff if a bot crashes in a loop
        setTimeout(() => start(npcId, token), RESTART_DELAY_MS);
      });
    };

    // Start every NPC whose token is set, and stop them all when the supervisor stops:
    for (const npc of enabledNpcs(process.env)) start(npc.id, process.env[npc.tokenEnv] ?? "");
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      stopping = true;
      for (const child of processes.values()) child.kill("SIGTERM");
    }));

    const request = (npcId: string, order: OrderInput, timeoutMs: number) => Effect.tryPromise({
      try: () => new Promise<string | undefined>((resolve, reject) => {
        const child = processes.get(npcId);
        if (child === undefined || !readyIds.has(npcId)) {
          reject(new Error(`${npcId} is not ready`));
          return;
        }
        const id = randomUUID();
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${npcId} did not answer in time`));
        }, timeoutMs);
        pending.set(id, {
          npcId,
          resolve: (data) => {
            clearTimeout(timer);
            resolve(data);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        child.send({ ...order, id });
      }),
      catch: (cause) => new ChildError({ message: `Order to ${npcId} failed`, cause }),
    });

    return Children.of({ ready: () => Effect.sync(() => [...readyIds]), request, courseRequests });
  }));
}
