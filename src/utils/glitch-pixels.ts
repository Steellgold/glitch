/** Animated glitch pixel emojis (Discord syntax `<a:name:id>`), usable in any number */
export const GLITCH_PIXEL_IDS: Record<string, string> = {
  glitch_slide: "1584013063412125886",
  glitch_reverse: "1584013061302259865",
  glitch_break: "1584013059645644944",
  glitch_scramble: "1584018599851597884",
  glitch_dropout: "1584018601596289086",
  glitch_jitter: "1584018603219619900",
};

const GLITCH_PIXELS = Object.entries(GLITCH_PIXEL_IDS).map(([name, id]) => `<a:${name}:${id}>`);

// Safety limits per message (50 glitches, and Discord's 2000 characters):
const MAX_GLITCHES = 50;
const MAX_LENGTH = 2000;

/** Sprinkle glitch pixels between the words of a reply: a few in most messages, a message drowned in them from time to time */
export const addGlitchPixels = (text: string, random: () => number): string => {
  // Choose how glitched this message is:
  const isHeavy = random() < 0.06;
  const gapChance = isHeavy ? 0.7 : 0.12;
  const maxRunLength = isHeavy ? 4 : 2;

  // Count the glitches the model already wrote against the cap:
  let remaining = MAX_GLITCHES - (text.match(/<a:glitch_[a-z_]+:\d+>/gu)?.length ?? 0);
  let length = text.length;

  // Build a run of random pixels, as long as the caps allow it:
  const buildRun = (): string => {
    if (random() >= gapChance) return "";
    const wantedLength = 1 + Math.floor(random() * maxRunLength);
    let run = "";
    for (let index = 0; index < wantedLength && remaining > 0; index += 1) {
      const pixel = GLITCH_PIXELS[Math.floor(random() * GLITCH_PIXELS.length)] ?? "";
      if (length + pixel.length + 1 > MAX_LENGTH) break;
      run += pixel;
      length += pixel.length;
      remaining -= 1;
    }
    // The run is separated from the words around it by a space:
    if (run !== "") length += 1;
    return run;
  };

  // Put a run before the first word and after each word:
  const parts: string[] = [];
  const firstRun = buildRun();
  if (firstRun !== "") parts.push(firstRun);
  for (const word of text.split(" ")) {
    parts.push(word);
    const run = buildRun();
    if (run !== "") parts.push(run);
  }
  return parts.join(" ");
};
