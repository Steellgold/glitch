import type { VoiceProfile } from "#school/npcs/definition";
import { schoolEnv } from "#school/env";
import { shiftPitch } from "#school/features/voice/voice-pcm";
import { Context, Effect, Layer, Schema } from "effect";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export class VoiceError extends Schema.TaggedError<VoiceError>()("VoiceError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}

/** A rendered clip: the audio file and its real duration */
export type Clip = {
  readonly file: string;
  readonly durationMs: number;
};

/** Name of the cache file of a line: one per voice, model, rate and text */
export const audioCacheKey = (profile: VoiceProfile, text: string) =>
  createHash("sha256")
    .update(`${profile.key}|${profile.model}|${String(profile.speaker ?? "")}|${String(profile.rate)}|${String(profile.pitch ?? 1)}|${text}`)
    .digest("hex");

/** Duration of a 16-bit PCM WAV file, from its header (0 when the buffer is not a WAV file) */
export const wavDurationMs = (wav: Uint8Array) => {
  if (wav.length < 44) return 0;

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const byteRate = view.getUint32(28, true);
  return byteRate === 0 ? 0 : Math.round(((wav.length - 44) / byteRate) * 1000);
};

/**
 * What the voice may read: plain words only. Markdown marks, quotes, links, mentions, emojis and stage directions
 * between asterisks (three words or more) are removed, so the voice never says "astérisque" or reads an address.
 */
export const spokenText = (text: string) =>
  text
    .replaceAll(/https?:\/\/\S+/gu, " ")
    .replaceAll(/<[@#!&]+\d+>|<a?:\w+:\d+>|:\w+:/gu, " ")
    .replaceAll(/\*(?!\*)([^*\n]+)\*(?!\*)/gu, (_match, inner: string) => (inner.trim().split(/\s+/u).length >= 3 ? " " : inner))
    .replaceAll(/[*_~`|]+|={2,}/gu, "")
    .replaceAll(/^\s*(?:#{1,6}|>|[-•])\s+/gmu, "")
    .replaceAll(/\p{Extended_Pictographic}\uFE0F?/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();

/** Run a program, feeding it text on its standard input (spawned without a shell: the arguments are never interpreted) */
const runProgram = (command: string, args: readonly string[], input?: string) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(command, [...args], {
      stdio: ["pipe", "ignore", "pipe"]
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} exited with code ${String(code)}: ${stderr.slice(-300)}`))
    );
    child.stdin.end(input ?? "");
  });

/** Text to speech with a custom voice per NPC and a disk cache, so each line is rendered once */
export class VoiceTts extends Context.Service<
  VoiceTts,
  {
    /** True when an engine is configured (otherwise the school runs in text only) */
    readonly enabled: boolean;
    /** Render a line with a voice (or read it from the cache) */
    readonly render: (profile: VoiceProfile, text: string) => Effect.Effect<Clip, VoiceError>;
  }
>()("discord-agent/school/VoiceTts") {
  public static readonly layer = Layer.effect(
    VoiceTts,
    Effect.gen(function* () {
      const engine = yield* schoolEnv.SCHOOL_TTS_ENGINE;
      const piper = yield* schoolEnv.SCHOOL_PIPER_BINARY;
      const voicesDir = yield* schoolEnv.SCHOOL_VOICES_DIR;
      const audioDir = yield* schoolEnv.SCHOOL_AUDIO_DIR;

      const render = Effect.fn("VoiceTts.render")(function* (profile: VoiceProfile, rawText: string) {
        const text = spokenText(rawText);

        if (engine !== "piper") return yield* new VoiceError({
          message: "No TTS engine is configured",
          cause: new Error(engine)
        });

        const base = join(audioDir, audioCacheKey(profile, text));
        const wav = `${base}.wav`;
        const meta = `${base}.json`;

        if (existsSync(wav) && existsSync(meta)) return JSON.parse(readFileSync(meta, "utf8")) as Clip;

        // Piper writes a WAV (the voice player decodes it itself, no ffmpeg), and the WAV header gives the real duration:
        return yield* Effect.tryPromise({
          try: async () => {
            mkdirSync(audioDir, { recursive: true });
            await runProgram(
              piper,
              [
                "--model",
                join(voicesDir, `${profile.model}.onnx`),
                "--length_scale",
                String((profile.pitch ?? 1) / profile.rate),
                ...(profile.speaker === undefined
                  ? []
                  : [
                      "--speaker",
                      String(profile.speaker)
                    ]),
                "--output_file",
                wav
              ],
              text
            );
            // The pitch is changed after the synthesis (the speed was compensated above), so one model can voice several characters:
            if (profile.pitch !== undefined && profile.pitch !== 1) writeFileSync(wav, shiftPitch(readFileSync(wav), profile.pitch));

            const durationMs = wavDurationMs(readFileSync(wav));
            const clip: Clip = {
              file: wav,
              durationMs
            };
            writeFileSync(meta, JSON.stringify(clip));
            return clip;
          },
          catch: (cause) =>
            new VoiceError({
              message: `Voice rendering failed (${profile.key}): ${cause instanceof Error ? cause.message : String(cause)}`,
              cause
            })
        }).pipe(
          Effect.timeoutOrElse({
            duration: "60 seconds",
            orElse: () =>
              Effect.fail(
                new VoiceError({
                  message: "Voice rendering timed out",
                  cause: new Error("timeout")
                })
              )
          })
        );
      });

      return VoiceTts.of({
        enabled: engine === "piper",
        render
      });
    })
  );
}
