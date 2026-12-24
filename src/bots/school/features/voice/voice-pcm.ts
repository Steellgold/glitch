/**
 * Change the pitch of a mono 16-bit PCM WAV file with a 44-byte header (what Piper writes) by playing it faster or slower
 * (linear interpolation); the clip gets shorter or longer by the same factor, which the caller compensates when rendering.
 */
export const shiftPitch = (wav: Uint8Array, factor: number) => {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const count = (wav.length - 44) >> 1;
  const length = Math.floor((count - 1) / factor) + 1;
  const out = new Uint8Array(44 + length * 2);
  const outView = new DataView(out.buffer);
  out.set(wav.subarray(0, 44));
  outView.setUint32(4, 36 + length * 2, true);
  outView.setUint32(40, length * 2, true);

  for (let index = 0; index < length; index += 1) {
    const position = index * factor;
    const base = Math.floor(position);
    const first = view.getInt16(44 + base * 2, true);
    const second = base + 1 < count ? view.getInt16(44 + (base + 1) * 2, true) : first;
    outView.setInt16(44 + index * 2, Math.round(first + (second - first) * (position - base)), true);
  }

  return out;
};

/** Discord voice wants raw 48 kHz stereo 16-bit little-endian PCM when no ffmpeg is there to decode a file */
const DISCORD_RATE = 48_000;

/**
 * Turn a 16-bit PCM WAV file (what Piper writes) into 48 kHz stereo PCM, resampling by linear interpolation
 * (good enough for speech). Throws when the file is not a 16-bit PCM WAV.
 */
export const wavToDiscordPcm = (wav: Uint8Array) => {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

  if (wav.length < 44 || view.getUint32(0, false) !== 0x52_49_46_46 || view.getUint32(8, false) !== 0x57_41_56_45) throw new Error("Not a WAV file");

  // Walk the chunks to find the format and the samples:
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataStart = -1;
  let dataLength = 0;

  for (let offset = 12; offset + 8 <= wav.length;) {
    const size = view.getUint32(offset + 4, true);
    const id = view.getUint32(offset, false);

    if (id === 0x66_6d_74_20) {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    }

    if (id === 0x64_61_74_61) {
      dataStart = offset + 8;
      dataLength = Math.min(size, wav.length - dataStart);
      break;
    }

    offset += 8 + size + (size % 2);
  }

  if (dataStart < 0 || bits !== 16 || channels < 1 || sampleRate < 1) throw new Error("Only 16-bit PCM WAV files are supported");

  const inputFrames = Math.floor(dataLength / (2 * channels));
  const outputFrames = Math.floor((inputFrames * DISCORD_RATE) / sampleRate);
  const output = Buffer.alloc(outputFrames * 4);
  const sample = (frame: number, channel: number) => view.getInt16(dataStart + (Math.min(frame, inputFrames - 1) * channels + channel) * 2, true);

  for (let frame = 0; frame < outputFrames; frame += 1) {
    const position = (frame * sampleRate) / DISCORD_RATE;
    const base = Math.floor(position);
    const fraction = position - base;

    for (let channel = 0; channel < 2; channel += 1) {
      // A mono file feeds both ears, a stereo one keeps its channels:
      const source = Math.min(channel, channels - 1);
      const value = sample(base, source) * (1 - fraction) + sample(base + 1, source) * fraction;
      output.writeInt16LE(Math.round(value), frame * 4 + channel * 2);
    }
  }

  return output;
};
