import { isTransientFailure, retryTransient } from "#core/retry";
import { defineTool } from "#school/sdk/npc";
import { Effect, Schema } from "effect";

const REQUEST_TIMEOUT = "10 seconds";
const USER_AGENT = "discord-school-bot/1.0";
/** What a tool hands back to the model is cut short, so a search never floods the conversation (and the token bill) */
const MAX_TOOL_CHARS = 2500;

export class WebError extends Schema.TaggedError<WebError>()("WebError", { message: Schema.String, cause: Schema.Defect(), retryable: Schema.Boolean }) {}

/** Read a JSON answer of a public API: bounded by a timeout, retried when the failure is transient (these are reads) */
const getJson = (url: string) => Effect.tryPromise({
  try: async (signal) => {
    const response = await fetch(url, { signal, headers: { "user-agent": USER_AGENT } });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${String(response.status)}`), { status: response.status });
    return response.json();
  },
  catch: (cause) => new WebError({ message: "Web request failed", cause, retryable: isTransientFailure(cause) }),
}).pipe(
  Effect.timeoutOrElse({ duration: REQUEST_TIMEOUT, orElse: () => Effect.fail(new WebError({ message: "Web request timed out", cause: new Error("timeout"), retryable: true })) }),
  retryTransient,
);

const WikiSearch = Schema.Struct({
  query: Schema.Struct({
    pages: Schema.optionalKey(Schema.Record(Schema.String, Schema.Struct({ title: Schema.String, index: Schema.optionalKey(Schema.Number), extract: Schema.optionalKey(Schema.String) }))),
  }),
});

/** Search Wikipedia (the free, sourced part of the web) and return the beginning of the best articles with their links */
export const searchWeb = defineTool({
  name: "searchWeb",
  description: "Cherche un sujet sur Wikipédia en français et rend le début des meilleurs articles avec leurs liens. À utiliser pour une recherche, un exposé ou vérifier une information.",
  parameters: Schema.Struct({ query: Schema.String }),
  execute: ({ query }) => Effect.gen(function* () {
    const parameters = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: query.slice(0, 200), gsrlimit: "3", prop: "extracts", exintro: "1", explaintext: "1", exchars: "900", redirects: "1" });
    const json = yield* getJson(`https://fr.wikipedia.org/w/api.php?${parameters.toString()}`);
    const decoded = yield* Schema.decodeUnknownEffect(WikiSearch)(json);
    const pages = Object.values(decoded.query.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (pages.length === 0) return "Aucun article trouvé.";
    const text = pages.map((page) => `${page.title} (https://fr.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}) :\n${page.extract ?? ""}`).join("\n\n");
    return text.slice(0, MAX_TOOL_CHARS);
  }),
});

const Meals = Schema.Struct({ meals: Schema.NullOr(Schema.Array(Schema.Record(Schema.String, Schema.NullOr(Schema.String)))) });

/** Look a recipe up in TheMealDB (public API, English names) */
export const findRecipe = defineTool({
  name: "findRecipe",
  description: "Cherche une recette de cuisine par le nom du plat, en anglais (par exemple « Arrabiata », « Chicken »). Rend les ingrédients et la préparation.",
  parameters: Schema.Struct({ dish: Schema.String }),
  execute: ({ dish }) => Effect.gen(function* () {
    const json = yield* getJson(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(dish.slice(0, 100))}`);
    const meal = (yield* Schema.decodeUnknownEffect(Meals)(json)).meals?.[0];
    if (meal === undefined) return "Aucune recette trouvée, essaie le nom du plat en anglais.";
    const ingredients = Array.from({ length: 20 }, (_, index) => `${meal[`strMeasure${String(index + 1)}`] ?? ""} ${meal[`strIngredient${String(index + 1)}`] ?? ""}`.trim()).filter((line) => line !== "");
    return `${meal.strMeal ?? dish} (${meal.strCategory ?? "?"}, ${meal.strArea ?? "?"})\nIngrédients : ${ingredients.join(", ")}\nPréparation : ${meal.strInstructions ?? ""}`.slice(0, MAX_TOOL_CHARS);
  }),
});

const Geocoding = Schema.Struct({ results: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String, latitude: Schema.Number, longitude: Schema.Number }))) });
const Forecast = Schema.Struct({ current: Schema.Struct({ temperature_2m: Schema.Number, wind_speed_10m: Schema.Number, precipitation: Schema.Number }) });

/** The weather right now in a city (Open-Meteo, no key) */
export const weather = defineTool({
  name: "weather",
  description: "Donne la météo du moment dans une ville : température, vent et pluie.",
  parameters: Schema.Struct({ city: Schema.String }),
  execute: ({ city }) => Effect.gen(function* () {
    const geocoding = yield* Schema.decodeUnknownEffect(Geocoding)(yield* getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.slice(0, 80))}&count=1&language=fr`));
    const place = geocoding.results?.[0];
    if (place === undefined) return "Ville inconnue.";
    const forecast = yield* Schema.decodeUnknownEffect(Forecast)(yield* getJson(`https://api.open-meteo.com/v1/forecast?latitude=${String(place.latitude)}&longitude=${String(place.longitude)}&current=temperature_2m,wind_speed_10m,precipitation`));
    return `${place.name} : ${String(forecast.current.temperature_2m)} °C, vent ${String(forecast.current.wind_speed_10m)} km/h, pluie ${String(forecast.current.precipitation)} mm.`;
  }),
});

/** The date and time at the school (Paris), for the hall monitor who watches the clock */
export const schoolClock = defineTool({
  name: "schoolClock",
  description: "Donne la date et l'heure qu'il est à l'école.",
  parameters: Schema.Struct({}),
  execute: () => Effect.sync(() => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" }).format(new Date())),
});
