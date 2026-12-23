import type { SKRSContext2D } from "@napi-rs/canvas";
import { createCanvas, loadImage } from "@napi-rs/canvas";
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

type Style = {
  bold: boolean;
  italic: boolean;
  mark: boolean;
  strike: boolean;
  code: boolean;
};
/** A word with its style, and whether it sticks to the previous word (no space between them) */
export type Word = Style & {
  text: string;
  glued: boolean;
};

const MARKS: Record<string, keyof Style> = {
  "**": "bold",
  "*": "italic",
  "==": "mark",
  "~~": "strike",
  "`": "code"
};

/** Read the light markup of a slide text: **bold**, *italic*, ==highlight==, ~~strike~~ and `code` */
export const parseMarkup = (text: string): Word[] => {
  const style: Style = {
    bold: false,
    italic: false,
    mark: false,
    strike: false,
    code: false
  };
  const words: Word[] = [];
  let glued = false;

  for (const chunk of text.split(/(\*\*|==|~~|`|\*)/u)) {
    const flag = MARKS[chunk];

    if (flag !== undefined) {
      style[flag] = !style[flag];
      continue;
    }

    for (const part of chunk.split(/(\s+)/u)) {
      if (part === "") continue;
      if (part.trim() === "") {
        glued = false;
        continue;
      }

      words.push({
        ...style,
        text: part,
        glued
      });
      glued = true;
    }
  }

  return words;
};

const fontOf = (word: Style, size: number) =>
  word.code ? `${String(size)}px monospace` : `${word.italic ? "italic " : ""}${word.bold ? "bold " : ""}${String(size)}px ${FONT}`;

/** Draw styled words from (x, y), wrapping at maxWidth; returns the y of the next free line */
const drawRuns = (ctx: SKRSContext2D, words: readonly Word[], box: {
  x: number;
  y: number;
  maxWidth: number;
  size: number;
  lineHeight: number;
  firstPrefix: string;
}) => {
  let x = box.x;
  let y = box.y;
  // End of the last highlighted word on this line, so a highlighted phrase is one block:
  let markEnd: number | undefined;
  const indent = box.firstPrefix === "" ? 0 : 28;
  ctx.font = fontOf(
    {
      bold: false,
      italic: false,
      mark: false,
      strike: false,
      code: false
    },
    box.size
  );
  ctx.fillStyle = "#f3efe0";
  ctx.fillText(box.firstPrefix, x, y);
  x += indent;
  const lineStart = box.x + indent;

  for (const word of words) {
    ctx.font = fontOf(word, box.size);
    const space = word.glued || x === lineStart ? 0 : ctx.measureText(" ").width;
    const width = ctx.measureText(word.text).width;

    if (x > lineStart && x + space + width > box.x + box.maxWidth) {
      x = lineStart;
      y += box.lineHeight;
      markEnd = undefined;
    }

    const left = x + (x === lineStart ? 0 : space);

    if (word.mark) {
      ctx.fillStyle = "#f2d45c";
      const start = markEnd === undefined ? left - 4 : markEnd - 1;
      markEnd = left + width + 4;
      ctx.fillRect(start, y - box.size + 6, markEnd - start + 1, box.size + 8);
    } else markEnd = undefined;

    ctx.fillStyle = word.mark ? "#1f3d2e" : "#f3efe0";
    ctx.fillText(word.text, left, y);
    if (word.strike) ctx.fillRect(left, y - box.size / 3, width, 3);
    x = left + width;
  }

  return y + box.lineHeight;
};

const ILLUSTRATION_WIDTH = 400;

/** Draw one slide (title and styled key points, with an optional illustration) as a PNG */
export const renderSlide = async (slide: {
  title: string;
  bullets: readonly string[];
  illustration?: boolean | undefined;
}, position: {
  index: number;
  total: number;
}, illustration?: Buffer) => {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");

  // A green blackboard with a wooden frame:
  ctx.fillStyle = "#6b4a2b";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#1f3d2e";
  ctx.fillRect(24, 24, WIDTH - 48, HEIGHT - 48);

  // The illustration of the topic on the right (kept in its ratio, inside a pale frame):
  // (a picture that cannot be decoded is simply left out)
  let image: Awaited<ReturnType<typeof loadImage>> | undefined;

  try {
    image = slide.illustration === true && illustration !== undefined ? await loadImage(illustration) : undefined;
  } catch {
    image = undefined;
  }

  const withImage = image !== undefined;

  if (image !== undefined) {
    const height = Math.min(HEIGHT - 240, Math.round((ILLUSTRATION_WIDTH * image.height) / image.width));
    const width = Math.round((height * image.width) / image.height);
    const left = WIDTH - 72 - width;
    ctx.fillStyle = "#f3efe0";
    ctx.fillRect(left - 8, 112 - 8, width + 16, height + 16);
    ctx.drawImage(image, left, 112, width, height);
  }

  const textWidth = withImage ? WIDTH - 72 * 2 - ILLUSTRATION_WIDTH - 40 : WIDTH - 72 * 2;

  // Smaller text next to the illustration, so everything fits:
  ctx.fillStyle = "#f3efe0";
  ctx.font = `bold ${withImage ? "46" : "56"}px ${FONT}`;
  let y = 120;

  for (const line of wrapText(slide.title, withImage ? 27 : 34)) {
    ctx.fillText(line, 72, y);
    y += withImage ? 54 : 64;
  }

  y += 20;

  for (const bullet of slide.bullets) {
    y =
      drawRuns(ctx, parseMarkup(bullet), {
        x: 72,
        y,
        maxWidth: textWidth,
        size: withImage ? 31 : 36,
        lineHeight: withImage ? 42 : 48,
        firstPrefix: "•"
      }) + 10;
  }

  ctx.font = `24px ${FONT}`;
  ctx.fillStyle = "#b9c9bd";
  ctx.fillText(`${String(position.index + 1)} / ${String(position.total)}`, WIDTH - 140, HEIGHT - 52);
  return canvas.toBuffer("image/png");
};

/** Render every slide of a course into a folder and return the file paths */
export const writeSlides = async (folder: string, slides: readonly {
  title: string;
  bullets: readonly string[];
  illustration?: boolean | undefined;
}[], illustration?: Buffer) => {
  mkdirSync(folder, { recursive: true });
  const files: string[] = [];

  for (const [index, slide] of slides.entries()) {
    const file = join(folder, `slide-${String(index + 1)}.png`);
    writeFileSync(
      file,
      await renderSlide(
        slide,
        {
          index,
          total: slides.length
        },
        illustration
      )
    );
    files.push(file);
  }

  return files;
};
