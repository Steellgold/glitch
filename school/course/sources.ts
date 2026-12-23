import { isTransientFailure, retryTransient } from "#core/retry";
import { Clock, DateTime, Effect, Schema } from "effect";

const REQUEST_TIMEOUT = "15 seconds";
const MIN_SOURCE_CHARS = 600;
const MAX_SOURCE_CHARS = 14_000;

export class SourceError extends Schema.TaggedError<SourceError>()("SourceError", {
  message: Schema.String,
  cause: Schema.Defect(),
  /** True when a short retry can fix it */
  retryable: Schema.Boolean,
}) {}

/** A fetched reference text, with where and when it was read */
export type Source = { readonly title: string; readonly url: string; readonly accessedAt: string; readonly text: string };

const WikiResponse = Schema.Struct({
  query: Schema.Struct({
    pages: Schema.Record(Schema.String, Schema.Struct({
      title: Schema.String,
      extract: Schema.optionalKey(Schema.String),
      langlinks: Schema.optionalKey(Schema.Array(Schema.Struct({ "lang": Schema.String, "*": Schema.String }))),
    })),
  }),
});

/** Read the plain text extract of a Wikipedia article (and its English title when it has one) */
const fetchWikipedia = Effect.fn("fetchWikipedia")(function* (language: "fr" | "en", title: string) {
  const parameters = new URLSearchParams({
    action: "query",
    format: "json",
    prop: "extracts|langlinks",
    explaintext: "1",
    redirects: "1",
    lllang: "en",
    titles: title,
  });
  const url = `https://${language}.wikipedia.org/w/api.php?${parameters.toString()}`;
  const json = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, { signal, headers: { "user-agent": "discord-school-bot/1.0" } });
      if (!response.ok) throw Object.assign(new Error(`HTTP ${String(response.status)}`), { status: response.status });
      return response.json();
    },
    catch: (cause) => new SourceError({ message: `Wikipedia ${language} request failed`, cause, retryable: isTransientFailure(cause) }),
  }).pipe(
    Effect.timeoutOrElse({ duration: REQUEST_TIMEOUT, orElse: () => Effect.fail(new SourceError({ message: "Wikipedia request timed out", cause: new Error("timeout"), retryable: true })) }),
    retryTransient,
  );
  const decoded = yield* Schema.decodeUnknownEffect(WikiResponse)(json).pipe(
    Effect.mapError((cause) => new SourceError({ message: "Unexpected Wikipedia response", cause, retryable: false })),
  );
  const page = Object.values(decoded.query.pages)[0];
  if (page?.extract === undefined || page.extract.trim() === "") return undefined;
  const accessedAt = DateTime.formatIso(yield* DateTime.now);
  return {
    source: { title: page.title, url: `https://${language}.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`, accessedAt, text: page.extract.slice(0, MAX_SOURCE_CHARS) } satisfies Source,
    englishTitle: page.langlinks?.[0]?.["*"],
  };
});

/**
 * Gather at least two independent reference texts for a topic: the French article and, when it exists, the English one.
 * Returns an empty list when fewer than two usable sources exist, so the course changes topic.
 */
export const gatherSources = Effect.fn("gatherSources")(function* (topicLabel: string) {
  const french = yield* fetchWikipedia("fr", topicLabel);
  if (french?.englishTitle === undefined) return [] as Source[];
  const english = yield* fetchWikipedia("en", french.englishTitle);
  const sources = [french.source, english?.source].filter((source): source is Source => source !== undefined && source.text.length >= MIN_SOURCE_CHARS);
  yield* Effect.logInfo(`Sources for "${topicLabel}": ${String(sources.length)} usable at ${String(yield* Clock.currentTimeMillis)}`);
  return sources.length >= 2 ? sources : [] as Source[];
});

/** A short extract of one article, for the documentalist tool */
export const wikipediaExtract = Effect.fn("wikipediaExtract")(function* (title: string) {
  const french = yield* fetchWikipedia("fr", title);
  return french === undefined ? undefined : { ...french.source, text: french.source.text.slice(0, 1200) };
});
