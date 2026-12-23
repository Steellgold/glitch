import { schoolEnv } from "#school/env";
import { isTransientFailure, retryTransient } from "#shared/retry";
import { Effect, Option, Redacted, Schema } from "effect";

export class ExaError extends Schema.TaggedError<ExaError>()("ExaError", {
  message: Schema.String,
  cause: Schema.Defect(),
  retryable: Schema.Boolean
}) {}

const ExaResponse = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      title: Schema.NullOr(Schema.String),
      url: Schema.String,
      text: Schema.optionalKey(Schema.String),
      highlights: Schema.optionalKey(Schema.Array(Schema.String)),
      image: Schema.optionalKey(Schema.String),
      publishedDate: Schema.optionalKey(Schema.NullOr(Schema.String))
    })
  )
});

/** What Exa hands back for each result: the whole text of the page or its best passages */
export type ExaContents = {
  readonly text: {
    readonly maxCharacters: number;
  };
} | {
  readonly highlights: {
    readonly maxCharacters: number;
  };
};

/** Search the web with Exa (SCHOOL_EXA_API_KEY): a read, so it is bounded by a timeout and retried when the failure is transient */
export const searchExa = Effect.fn("searchExa")(function* (query: string, numResults: number, contents: ExaContents) {
  const apiKey = yield* schoolEnv.SCHOOL_EXA_API_KEY;

  if (Option.isNone(apiKey)) return yield* new ExaError({
    message: "SCHOOL_EXA_API_KEY is not set",
    cause: new Error("missing key"),
    retryable: false
  });

  const json = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch("https://api.exa.ai/search", {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": Redacted.value(apiKey.value)
        },
        body: JSON.stringify({ query, numResults, contents })
      });

      if (!response.ok) throw Object.assign(new Error(`HTTP ${String(response.status)}`), { status: response.status });

      return response.json();
    },
    catch: (cause) =>
      new ExaError({
        message: "Exa request failed",
        cause,
        retryable: isTransientFailure(cause)
      })
  }).pipe(
    Effect.timeoutOrElse({
      duration: "20 seconds",
      orElse: () =>
        Effect.fail(
          new ExaError({
            message: "Exa request timed out",
            cause: new Error("timeout"),
            retryable: true
          })
        )
    }),
    retryTransient
  );
  const decoded = yield* Schema.decodeUnknownEffect(ExaResponse)(json).pipe(
    Effect.mapError(
      (cause) =>
        new ExaError({
          message: "Unexpected Exa response",
          cause,
          retryable: false
        })
    )
  );
  return decoded.results;
});
