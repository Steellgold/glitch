import type { Order } from "#school/ipc";
import type { ChildProcess } from "node:child_process";
import { NpcEvent } from "#school/ipc";
import { enabledNpcs, schoolTeacher } from "#school/npcs/registry";
import { Context, Effect, Layer, Queue, Schema } from "effect";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const RESTART_DELAY_MS = 5000;

export class ChildError extends Schema.TaggedError<ChildError>()("ChildError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}

/** An order without its id (the supervisor adds one) */
export type OrderInput = Order extends infer O
  ? O extends {
      id: string;
    }
    ? Omit<O, "id">
    : never
  : never;

/** A human request for a course, with the subject and the voice room asked for if any */
export type CourseRequest = {
  readonly subject?: string;
  readonly roomId?: string;
};

/** The NPC processes: one child process per bot, each with its own token only */
export class Children extends Context.Service<
  Children,
  {
    /** NPC ids whose process is connected to Discord and ready */
    readonly ready: () => Effect.Effect<readonly string[]>;
    /** Send an order to one NPC and wait for its reply (undefined data when the order has none) */
    readonly request: (npcId: string, order: OrderInput, timeoutMs: number) => Effect.Effect<string | undefined, ChildError>;
    /** Fills each time a human asks for a course now */
    readonly courseRequests: Queue.Queue<CourseRequest>;
  }
>()("discord-agent/school/Children") {
  public static readonly layer = Layer.effect(
    Children,
    Effect.gen(function* () {
      const courseRequests = yield* Queue.unbounded<CourseRequest>();
      const processes = new Map<string, ChildProcess>();
      const readyIds = new Set<string>();
      const pending = new Map<
        string,
        {
          npcId: string;
          resolve: (data: string | undefined) => void;
          reject: (error: Error) => void;
        }
      >();
      let stopping = false;

      const entry = fileURLToPath(new URL("../npc.ts", import.meta.url));

      // The teacher is the main bot: the other bots run only while it is connected and ready:
      const mainId = schoolTeacher.id;
      const others = () => enabledNpcs(process.env).filter((npc) => npc.id !== mainId);

      const start = (npcId: string, token: string) => {
        if (processes.has(npcId)) return;
        // The child gets its own token and no other bot token:
        const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !(key.startsWith("SCHOOL_") && key.endsWith("_BOT_TOKEN"))));
        const child = fork(entry, [], {
          env: {
            ...environment,
            SCHOOL_ACTIVE_NPCS: enabledNpcs(process.env)
              .map((npc) => npc.id)
              .join(","),
            SCHOOL_NPC_ID: npcId,
            SCHOOL_NPC_TOKEN: token
          },
          execArgv: ["--no-deprecation", "--import", "@swc-node/register/esm-register"]
        });
        processes.set(npcId, child);
        // The process loads its code at once but waits for this signal to log in (the others wait for the main bot):
        if (npcId === mainId || readyIds.has(mainId)) child.send({ type: "go" });

        child.on("message", (raw) => {
          const event = Schema.decodeUnknownSync(NpcEvent)(raw);
          if (event.type === "ready") readyIds.add(event.npcId);
          if (event.type === "ready" && event.npcId === mainId) for (const npc of others()) {
            const loaded = processes.get(npc.id);
            if (loaded === undefined) start(npc.id, process.env[npc.tokenEnv] ?? "");
            else loaded.send({ type: "go" });
          }
          if (event.type === "requestCourse") Queue.offerUnsafe(courseRequests, {
            ...(event.subject === undefined ? {} : { subject: event.subject }),
            ...(event.roomId === undefined ? {} : { roomId: event.roomId })
          });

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
          if (code === 78) {
            process.stderr.write(`[school] ${npcId} will not restart: fix its Discord Developer Portal settings (Message Content Intent), then redeploy\n`);
            return;
          }
          // Without the main bot, every other bot stops too (they restart when it is ready again):
          if (npcId === mainId) for (const other of processes.values()) other.kill("SIGTERM");
          process.stderr.write(`[school] ${npcId} stopped with code ${String(code)}, restarting in ${String(RESTART_DELAY_MS / 1000)}s\n`);
          // ponytail: a fixed delay restart, add a growing backoff if a bot crashes in a loop
          setTimeout(() => {
            if (npcId === mainId || readyIds.has(mainId)) start(npcId, token);
          }, RESTART_DELAY_MS);
        });
      };

      // Start every process (the others log in once the teacher is ready), and stop everything when the supervisor stops:
      const mainToken = process.env[schoolTeacher.tokenEnv] ?? "";
      if (mainToken === "") process.stderr.write(`[school] ${schoolTeacher.tokenEnv} is not set: the main bot cannot start, so no school bot will run\n`);
      else {
        start(mainId, mainToken);
        // Load the other bots now, so they log in as soon as the main bot is ready:
        for (const npc of others()) start(npc.id, process.env[npc.tokenEnv] ?? "");
      }
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          stopping = true;

          for (const child of processes.values()) child.kill("SIGTERM");
        })
      );

      const request = (npcId: string, order: OrderInput, timeoutMs: number) =>
        Effect.tryPromise({
          try: () =>
            new Promise<string | undefined>((resolve, reject) => {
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
                }
              });
              child.send({ ...order, id });
            }),
          catch: (cause) =>
            new ChildError({
              message: `Order to ${npcId} failed`,
              cause
            })
        });

      return Children.of({
        ready: () => Effect.sync(() => [...readyIds]),
        request,
        courseRequests
      });
    })
  );
}
