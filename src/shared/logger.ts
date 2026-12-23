import { Cause, Logger, References } from "effect";
import { styleText } from "node:util";

process.env.FORCE_COLOR = "1";

const pad = (value: number) => String(value).padStart(2, "0");

const levelLabels: Partial<Record<string, string>> = {
  Info: styleText(["bgBlueBright", "black"], "INFO"),
  Error: styleText(["bgRed", "black"], "OUPS"),
  Fatal: styleText(["bgRed", "black"], "OUPS"),
  Warn: styleText(["bgYellow", "black"], "WARN")
};

/** Logger printing one line per log, prefixed with the bot scope so Coolify can filter logs per bot */
export const makeLoggerLayer = (scope: string) => {
  const scopeLabel = styleText("cyan", `[${scope}]`);
  return Logger.layer([
    Logger.make(({ date, logLevel, message, cause, fiber }) => {
      const datetime = `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
      const level = levelLabels[logLevel] ?? styleText(["bgGreen", "black"], "UNKN");
      const annotations = Object.entries(fiber.getRef(References.CurrentLogAnnotations))
        .map(([key, value]) => `[${key} ${String(value)}] `)
        .join("");
      const parts = (Array.isArray(message) ? message : [message]).map((part) => (typeof part === "string" ? part : JSON.stringify(part)));

      const details = cause.reasons.length > 0 ? `\n${Cause.pretty(cause)}` : "";

      process.stdout.write(`${styleText("underline", datetime)} ${level} ${scopeLabel} ${annotations}${parts.join(" ")}${details}\n`);
    })
  ]);
};
