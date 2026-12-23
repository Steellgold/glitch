import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const WIDTH = 1280;
const HEIGHT = 720;
const FONT = "sans-serif";

/** Cut a text into lines of at most `maxChars` characters, at spaces (a longer word stays whole) */
export const wrapText = (text: string, maxChars: number) => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u).filter((part) => part !== "")) {
    if (line !== "" && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
      continue;
    }
    line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(line);
  return lines;
};

/** Draw one slide (title and key points) as a PNG */
export const renderSlide = (slide: { title: string; bullets: readonly string[] }, position: { index: number; total: number }) => {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");

  // A green blackboard with a wooden frame:
  ctx.fillStyle = "#6b4a2b";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#1f3d2e";
  ctx.fillRect(24, 24, WIDTH - 48, HEIGHT - 48);

  ctx.fillStyle = "#f3efe0";
  ctx.font = `bold 56px ${FONT}`;
  let y = 120;
  for (const line of wrapText(slide.title, 34)) {
    ctx.fillText(line, 72, y);
    y += 64;
  }

  ctx.font = `36px ${FONT}`;
  y += 24;
  for (const bullet of slide.bullets) {
    const lines = wrapText(bullet, 52);
    for (const [lineIndex, line] of lines.entries()) {
      ctx.fillText(lineIndex === 0 ? `• ${line}` : `   ${line}`, 72, y);
      y += 48;
    }
    y += 12;
  }

  ctx.font = `24px ${FONT}`;
  ctx.fillStyle = "#b9c9bd";
  ctx.fillText(`${String(position.index + 1)} / ${String(position.total)}`, WIDTH - 140, HEIGHT - 52);
  return canvas.toBuffer("image/png");
};

/** Render every slide of a course into a folder and return the file paths */
export const writeSlides = (folder: string, slides: readonly { title: string; bullets: readonly string[] }[]) => {
  mkdirSync(folder, { recursive: true });
  return slides.map((slide, index) => {
    const file = join(folder, `slide-${String(index + 1)}.png`);
    writeFileSync(file, renderSlide(slide, { index, total: slides.length }));
    return file;
  });
};
