import { searchExa } from "#school/integrations/exa";
import { defineTool } from "#school/npcs/definition";
import { isTransientFailure, retryTransient } from "#shared/retry";
import { Effect, Schema } from "effect";

const REQUEST_TIMEOUT = "10 seconds";
const USER_AGENT = "discord-school-bot/1.0";
/** What a tool hands back to the model is cut short, so a search never floods the conversation (and the token bill) */
const MAX_TOOL_CHARS = 2500;

export class WebError extends Schema.TaggedError<WebError>()("WebError", {
  message: Schema.String,
  cause: Schema.Defect(),
  retryable: Schema.Boolean
}) {}

/** Read a JSON answer of a public API: bounded by a timeout, retried when the failure is transient (these are reads) */
const getJson = (url: string) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        signal,
        headers: { "user-agent": USER_AGENT }
      });

      if (!response.ok) throw Object.assign(new Error(`HTTP ${String(response.status)}`), { status: response.status });

      return response.json();
    },
    catch: (cause) =>
      new WebError({
        message: "Web request failed",
        cause,
        retryable: isTransientFailure(cause)
      })
  }).pipe(
    Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT,
      orElse: () =>
        Effect.fail(
          new WebError({
            message: "Web request timed out",
            cause: new Error("timeout"),
            retryable: true
          })
        )
    }),
    retryTransient
  );

/** Search the web with Exa and return the best passages of the best pages with their links (the model may call it up to three times) */
export const searchWeb = defineTool({
  name: "searchWeb",
  description:
    "Search the web (preferably in French) and return the best passages from the best pages with their links. Use it for research, a presentation or to check information. You may search up to 3 times with different words.",
  parameters: Schema.Struct({ query: Schema.String }),
  execute: ({ query }) =>
    Effect.gen(function* () {
      const results = yield* searchExa(query.slice(0, 200), 3, {
        highlights: { maxCharacters: 700 }
      });

      if (results.length === 0) return "No results.";

      const text = results
        .map(
          (result) =>
            `${result.title ?? result.url} (${result.url}${result.publishedDate === undefined || result.publishedDate === null ? "" : `, ${result.publishedDate.slice(0, 10)}`}):\n${(result.highlights ?? []).join(" ")}`
        )
        .join("\n\n");
      return text.slice(0, MAX_TOOL_CHARS);
    }).pipe(Effect.catchTag("ExaError", () => Effect.succeed("Web search is not working right now.")))
});

const Meals = Schema.Struct({ meals: Schema.NullOr(Schema.Array(Schema.Record(Schema.String, Schema.NullOr(Schema.String)))) });

/** Look a recipe up in TheMealDB (public API, English names) */
export const findRecipe = defineTool({
  name: "findRecipe",
  description: 'Look up a cooking recipe by dish name, in English (for example "Arrabiata", "Chicken"). Return the ingredients and preparation steps.',
  parameters: Schema.Struct({ dish: Schema.String }),
  execute: ({ dish }) =>
    Effect.gen(function* () {
      const json = yield* getJson(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(dish.slice(0, 100))}`);
      const meal = (yield* Schema.decodeUnknownEffect(Meals)(json)).meals?.[0];

      if (meal === undefined) return "No recipe found; try the dish name in English.";

      const ingredients = Array.from({ length: 20 }, (_, index) =>
        `${meal[`strMeasure${String(index + 1)}`] ?? ""} ${meal[`strIngredient${String(index + 1)}`] ?? ""}`.trim()
      ).filter((line) => line !== "");
      return `${meal.strMeal ?? dish} (${meal.strCategory ?? "?"}, ${meal.strArea ?? "?"})\nIngredients: ${ingredients.join(", ")}\nPreparation: ${meal.strInstructions ?? ""}`.slice(
        0,
        MAX_TOOL_CHARS
      );
    })
});

const Geocoding = Schema.Struct({
  results: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        latitude: Schema.Number,
        longitude: Schema.Number
      })
    )
  )
});
const Forecast = Schema.Struct({
  current: Schema.Struct({
    temperature_2m: Schema.Number,
    wind_speed_10m: Schema.Number,
    precipitation: Schema.Number
  })
});

/** The weather right now in a city (Open-Meteo, no key) */
export const weather = defineTool({
  name: "weather",
  description: "Give the current weather in a city: temperature, wind and rain.",
  parameters: Schema.Struct({ city: Schema.String }),
  execute: ({ city }) =>
    Effect.gen(function* () {
      const geocoding = yield* Schema.decodeUnknownEffect(Geocoding)(
        yield* getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.slice(0, 80))}&count=1&language=fr`)
      );
      const place = geocoding.results?.[0];

      if (place === undefined) return "Unknown city.";

      const forecast = yield* Schema.decodeUnknownEffect(Forecast)(
        yield* getJson(
          `https://api.open-meteo.com/v1/forecast?latitude=${String(place.latitude)}&longitude=${String(place.longitude)}&current=temperature_2m,wind_speed_10m,precipitation`
        )
      );
      return `${place.name}: ${String(forecast.current.temperature_2m)} °C, wind ${String(forecast.current.wind_speed_10m)} km/h, rain ${String(forecast.current.precipitation)} mm.`;
    })
});

/** The date and time at the school (Paris), for the hall monitor who watches the clock */
export const schoolClock = defineTool({
  name: "schoolClock",
  description: "Give the current date and time at the school.",
  parameters: Schema.Struct({}),
  execute: () =>
    Effect.sync(() =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Paris",
        dateStyle: "full",
        timeStyle: "short"
      }).format(new Date())
    )
});
