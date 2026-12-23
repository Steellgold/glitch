import { VoiceError } from "#school/voice/voice-tts";
import { Context, Effect, Layer } from "effect";

/** Joins an existing voice channel and plays audio clips in it */
export class VoicePlayer extends Context.Service<VoicePlayer, {
  /** True when a real voice connection is available (otherwise the school speaks in text only) */
  readonly available: boolean;
  readonly join: (channelId: string) => Effect.Effect<void, VoiceError>;
  /** Play a clip and finish when it ends */
  readonly play: (file: string) => Effect.Effect<void, VoiceError>;
  readonly leave: () => Effect.Effect<void>;
}>()("discord-agent/school/VoicePlayer") {
  // The voice connection needs a voice library that is not installed yet: until it is, every voice call fails cleanly and the school stays in text.
  public static readonly layer = Layer.succeed(VoicePlayer, VoicePlayer.of({
    available: false,
    join: () => Effect.fail(new VoiceError({ message: "No voice library is installed", cause: new Error("voice unavailable") })),
    play: () => Effect.fail(new VoiceError({ message: "No voice library is installed", cause: new Error("voice unavailable") })),
    leave: () => Effect.void,
  }));
}
