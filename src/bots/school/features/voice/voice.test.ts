import type { VoiceRoom } from "#school/features/voice/voice-rooms";
import { assert, describe, it } from "@effect/vitest";
import { shiftPitch, wavToDiscordPcm } from "#school/features/voice/voice-pcm";
import { firstWaitMs, isExplicitAnswer, pleadDelayMs, pleadLine } from "#school/features/voice/voice-question";
import { pickVoiceRoom } from "#school/features/voice/voice-rooms";
import { audioCacheKey, spokenText, wavDurationMs } from "#school/features/voice/voice-tts";
import { Effect } from "effect";

const room = (overrides: Partial<VoiceRoom>): VoiceRoom => ({
  id: "room",
  categoryId: "agents",
  isAfk: false,
  userLimit: 0,
  members: 0,
  canView: true,
  canConnect: true,
  canSpeak: true,
  ...overrides
});

const options = {
  authorizedCategories: ["agents"],
  botsNeeded: 8
};

describe("voice room draw", () => {
  it.effect("skips the AFK room, other categories, rooms the bot cannot use and rooms too small", () =>
    Effect.gen(function* () {
      const rooms = [
        room({
          id: "afk",
          isAfk: true
        }),
        room({
          id: "other",
          categoryId: "elsewhere"
        }),
        room({
          id: "locked",
          canConnect: false
        }),
        room({
          id: "mute",
          canSpeak: false
        }),
        room({
          id: "hidden",
          canView: false
        }),
        room({
          id: "small",
          userLimit: 8
        }),
        room({
          id: "full",
          userLimit: 12,
          members: 3
        }),
        room({
          id: "good",
          userLimit: 12
        })
      ];
      const picked = yield* pickVoiceRoom(rooms, options);
      assert.strictEqual(picked?.id, "good");
    })
  );

  it.effect("returns nothing when no room fits, never a new channel", () =>
    Effect.gen(function* () {
      assert.isUndefined(
        yield* pickVoiceRoom(
          [
            room({ categoryId: null }),
            room({ isAfk: true })
          ],
          options
        )
      );
      assert.isUndefined(yield* pickVoiceRoom([], options));
    })
  );
});

describe("student questions", () => {
  it("only an explicit reply or mention stops the calls", () => {
    assert.isTrue(
      isExplicitAnswer({
        repliesToQuestionMessage: true,
        mentionsBot: false,
        inQuestionChannel: false
      })
    );
    assert.isTrue(
      isExplicitAnswer({
        repliesToQuestionMessage: false,
        mentionsBot: true,
        inQuestionChannel: true
      })
    );
    assert.isFalse(
      isExplicitAnswer({
        repliesToQuestionMessage: false,
        mentionsBot: true,
        inQuestionChannel: false
      })
    );
    assert.isFalse(
      isExplicitAnswer({
        repliesToQuestionMessage: false,
        mentionsBot: false,
        inQuestionChannel: true
      })
    );
  });

  it("waits 30 to 45 seconds first, then 45 to 90 seconds with a tone that rises", () => {
    assert.isTrue(firstWaitMs(0) >= 30_000 && firstWaitMs(0.999) <= 45_000);
    assert.isTrue(pleadDelayMs(0, 0) >= 45_000 && pleadDelayMs(0, 0.999) <= 90_000);
    assert.isAtLeast(pleadDelayMs(20, 0), 30_000);
    assert.strictEqual(
      pleadLine(
        {
          interrupt: [],
          plead: ["a", "b"],
          thanks: [],
          giveUp: []
        },
        5
      ),
      "b"
    );
  });
});

describe("audio cache", () => {
  const profile = {
    model: "fr_FR-siwis-medium",
    rate: 1,
    key: "mia"
  };

  it("gives a stable key per voice and text", () => {
    assert.strictEqual(audioCacheKey(profile, "bonjour"), audioCacheKey(profile, "bonjour"));
    assert.notStrictEqual(audioCacheKey(profile, "bonjour"), audioCacheKey(profile, "salut"));
    assert.notStrictEqual(
      audioCacheKey(profile, "bonjour"),
      audioCacheKey(
        {
          ...profile,
          key: "leo"
        },
        "bonjour"
      )
    );
    assert.notStrictEqual(
      audioCacheKey(profile, "bonjour"),
      audioCacheKey(
        {
          ...profile,
          rate: 1.1
        },
        "bonjour"
      )
    );
  });

  it("reads the duration of a WAV file from its header", () => {
    // One second of 16-bit mono audio at 22050 Hz:
    const wav = new Uint8Array(44 + 44_100);
    new DataView(wav.buffer).setUint32(28, 44_100, true);
    assert.strictEqual(wavDurationMs(wav), 1000);
    assert.strictEqual(wavDurationMs(new Uint8Array(10)), 0);
  });
});

describe("wav to Discord pcm", () => {
  // One second of a mono 22050 Hz 16-bit WAV, with the 44-byte header Piper writes:
  const monoWav = (seconds: number, rate: number) => {
    const data = rate * seconds * 2;
    const wav = Buffer.alloc(44 + data);
    wav.write("RIFF", 0, "ascii");
    wav.writeUInt32LE(36 + data, 4);
    wav.write("WAVEfmt ", 8, "ascii");
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36, "ascii");
    wav.writeUInt32LE(data, 40);
    return wav;
  };

  it("resamples a mono file to one second of 48 kHz stereo and refuses other files", () => {
    assert.strictEqual(wavToDiscordPcm(monoWav(1, 22_050)).length, 48_000 * 4);
    assert.throws(() => wavToDiscordPcm(Buffer.from("not a wav file, long enough to pass the size check............")));
  });
});

describe("spoken text", () => {
  it("removes the markdown, links, mentions, emojis and stage directions", () => {
    assert.strictEqual(spokenText("> **Attention** : lisez https://exemple.fr/a <#123> maintenant 😀"), "Attention : lisez maintenant");
    assert.strictEqual(spokenText("### Partie 1\n\nUn *mot* clé."), "Partie 1 Un mot clé.");
    assert.strictEqual(spokenText("*je m'approche de Max* Viens avec moi."), "Viens avec moi.");
  });
});

describe("pitch shift", () => {
  it("shortens the clip by the pitch factor and keeps a valid header", () => {
    const wav = new Uint8Array(44 + 2000);
    const view = new DataView(wav.buffer);
    view.setUint32(0, 0x52_49_46_46, false);
    view.setUint32(8, 0x57_41_56_45, false);
    view.setUint32(28, 1000, true);
    view.setUint32(40, 2000, true);
    const higher = shiftPitch(wav, 2);
    assert.strictEqual((higher.length - 44) / 2, 500);
    assert.strictEqual(new DataView(higher.buffer).getUint32(40, true), 1000);
    assert.strictEqual(wavDurationMs(higher) * 2, wavDurationMs(wav));
  });
});
