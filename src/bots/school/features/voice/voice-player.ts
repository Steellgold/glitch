import type { VoiceConnection } from "@discordjs/voice";
import { AudioPlayerStatus, createAudioPlayer, createAudioResource, entersState, joinVoiceChannel, StreamType, VoiceConnectionStatus } from "@discordjs/voice";
import { schoolEnv } from "#school/env";
import { wavToDiscordPcm } from "#school/features/voice/voice-pcm";
import { VoiceError } from "#school/features/voice/voice-tts";
import { DiscordClient, tryDiscord } from "#shared/discord/client";
import { Context, Effect, Layer } from "effect";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";

const JOIN_TIMEOUT_MS = 20_000;
const PLAY_TIMEOUT_MS = 5 * 60 * 1000;

/** Joins an existing voice channel and plays audio clips in it */
export class VoicePlayer extends Context.Service<
  VoicePlayer,
  {
    /** True when voice is turned on (otherwise the school speaks in text only) */
    readonly available: boolean;
    /** Join a voice channel; a muted bot unmutes itself only while a clip plays */
    readonly join: (channelId: string, muted: boolean) => Effect.Effect<void, VoiceError>;
    /** Play a 16-bit PCM WAV clip and finish when it ends */
    readonly play: (file: string) => Effect.Effect<void, VoiceError>;
    readonly leave: () => Effect.Effect<void>;
  }
>()("discord-agent/school/VoicePlayer") {
  public static readonly layer = Layer.effect(
    VoicePlayer,
    Effect.gen(function* () {
      const enabled = yield* schoolEnv.SCHOOL_VOICE_ENABLED;
      const client = yield* DiscordClient;
      const player = createAudioPlayer();
      let connection: VoiceConnection | undefined;
      // True for a bot that stays muted except while it speaks:
      let mutedByDefault = false;

      const voiceError = (message: string) => (cause: unknown) => new VoiceError({ message, cause });

      const join = Effect.fn("VoicePlayer.join")(function* (channelId: string, muted: boolean) {
        if (!enabled) return yield* new VoiceError({
          message: "Voice is turned off (SCHOOL_VOICE_ENABLED)",
          cause: new Error("voice disabled")
        });

        const channel = yield* tryDiscord(() => client.channels.fetch(channelId)).pipe(Effect.mapError(voiceError("Voice channel not found")));

        if (channel?.isVoiceBased() !== true) return yield* new VoiceError({
          message: "The channel is not a voice channel",
          cause: new Error(channelId)
        });

        // Join (muted unless it is the teacher, never deafened: a deafened bot looks like it ignores the course), then wait until the connection is ready:
        connection?.destroy();
        const joined = joinVoiceChannel({
          channelId,
          guildId: channel.guild.id,
          adapterCreator: channel.guild.voiceAdapterCreator,
          selfDeaf: false,
          selfMute: muted
        });
        connection = joined;
        mutedByDefault = muted;
        yield* Effect.tryPromise({
          try: () => entersState(joined, VoiceConnectionStatus.Ready, JOIN_TIMEOUT_MS),
          catch: voiceError("Could not join the voice channel")
        }).pipe(Effect.tapError(() => Effect.sync(() => joined.destroy())));
        joined.subscribe(player);
      });

      const play = Effect.fn("VoicePlayer.play")(function* (file: string) {
        if (connection === undefined) return yield* new VoiceError({
          message: "No voice channel joined",
          cause: new Error("not joined")
        });

        const current = connection;
        // Unmute for the time of the clip, and mute again after it (the connection signals the change and is ready again at once):
        const setMute = (selfMute: boolean) =>
          mutedByDefault
            ? Effect.tryPromise({
                try: async () => {
                  current.rejoin({ ...current.joinConfig, selfMute });
                  await entersState(current, VoiceConnectionStatus.Ready, JOIN_TIMEOUT_MS);
                },
                catch: voiceError("Changing the microphone failed")
              })
            : Effect.void;

        yield* setMute(false);
        yield* Effect.tryPromise({
          try: async () => {
            player.play(createAudioResource(Readable.from([wavToDiscordPcm(readFileSync(file))]), { inputType: StreamType.Raw }));
            await entersState(player, AudioPlayerStatus.Playing, JOIN_TIMEOUT_MS);
            await entersState(player, AudioPlayerStatus.Idle, PLAY_TIMEOUT_MS);
          },
          catch: voiceError("Playing the clip failed")
        }).pipe(Effect.ensuring(setMute(true).pipe(Effect.ignore)));
      });

      const leave = Effect.fn("VoicePlayer.leave")(function* () {
        yield* Effect.sync(() => {
          player.stop();
          connection?.destroy();
          connection = undefined;
        });
      });

      return VoicePlayer.of({
        available: enabled,
        join,
        play,
        leave
      });
    })
  );
}
