import { searchExa } from "#school/integrations/exa";
import { Clock, DateTime, Effect, Schema } from "effect";

const REQUEST_TIMEOUT = "15 seconds";
const MIN_SOURCE_CHARS = 600;
const MAX_SOURCE_CHARS = 14_000;
const SEARCH_RESULTS = 6;
const MAX_SOURCES = 3;

export class SourceError extends Schema.TaggedError<SourceError>()("SourceError", {
  message: Schema.String,
  cause: Schema.Defect(),
  /** True when a short retry can fix it */
  retryable: Schema.Boolean
}) {}

/** A fetched reference text, with where and when it was read */
export type Source = {
  readonly title: string;
  readonly url: string;
  readonly accessedAt: string;
  readonly text: string;
  /** Lead image of the article, when it has one */ readonly imageUrl?: string | undefined;
};

/**
 * Gather at least two independent reference texts for a topic from a web search (Exa).
 * Returns an empty list when fewer than two usable sources exist, so the course changes topic.
 */
export const gatherSources = Effect.fn("gatherSources")(function* (topicLabel: string) {
  const results = yield* searchExa(`${topicLabel} cours`, SEARCH_RESULTS, {
    text: { maxCharacters: MAX_SOURCE_CHARS }
  });
  const accessedAt = DateTime.formatIso(yield* DateTime.now);
  const sources = results
    .flatMap((result): Source[] => {
      const text = result.text?.trim() ?? "";

      if (text.length < MIN_SOURCE_CHARS) return [];

      return [
        {
          title: result.title ?? result.url,
          url: result.url,
          accessedAt,
          text,
          imageUrl: result.image
        }
      ];
    })
    .slice(0, MAX_SOURCES);
  yield* Effect.logInfo(
    `Sources for "${topicLabel}": ${String(sources.length)} usable of ${String(results.length)} results at ${String(yield* Clock.currentTimeMillis)}`
  );
  return sources.length >= 2 ? sources : ([] as Source[]);
});

/** Download the lead image of the first source that has one; undefined when there is none or the download fails (a course never depends on it) */
export const fetchIllustration = Effect.fn("fetchIllustration")(function* (sources: readonly Source[]) {
  const imageUrl = sources.find((source) => source.imageUrl !== undefined)?.imageUrl;

  if (imageUrl === undefined) return undefined;

  return yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(imageUrl, {
        signal,
        headers: { "user-agent": "discord-school-bot/1.0" }
      });

      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);

      return Buffer.from(await response.arrayBuffer());
    },
    catch: (cause) =>
      new SourceError({
        message: "Illustration download failed",
        cause,
        retryable: false
      })
  }).pipe(
    Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT,
      orElse: () =>
        Effect.fail(
          new SourceError({
            message: "Illustration download timed out",
            cause: new Error("timeout"),
            retryable: false
          })
        )
    }),
    Effect.catch((error) => Effect.as(Effect.logWarning(`No illustration: ${error.message}`), undefined))
  );
});
