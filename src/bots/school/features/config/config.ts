import { SchoolDb } from "#school/integrations/database";
import { Effect } from "effect";

/** A setting the owner changes with /config: its default, its bounds and its label in the modal */
type NumberField = {
  readonly kind: "number";
  readonly label: string;
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly integer: boolean;
};
type TextField = {
  readonly kind: "timezone";
  readonly label: string;
  readonly default: string;
};

export const CONFIG_FIELDS = {
  agentTurnLimit: {
    kind: "number",
    label: "Messages d'agents d'affilée (1 à 10)",
    default: 10,
    min: 1,
    max: 10,
    integer: true
  },
  interludeChance: {
    kind: "number",
    label: "Chance de visite ou d'alerte par cours (0-1)",
    default: 0.7,
    min: 0,
    max: 1,
    integer: false
  },
  alertShare: {
    kind: "number",
    label: "Part des alertes parmi ces événements (0-1)",
    default: 0.2,
    min: 0,
    max: 1,
    integer: false
  },
  aiDailyPerNpc: {
    kind: "number",
    label: "Requêtes IA par jour et par bot",
    default: 80,
    min: 1,
    max: 10_000,
    integer: true
  },
  aiDailyTotal: {
    kind: "number",
    label: "Requêtes IA par jour pour l'école",
    default: 600,
    min: 1,
    max: 100_000,
    integer: true
  },
  neuronsDaily: {
    kind: "number",
    label: "Neurones Cloudflare par jour (0 = coupé)",
    default: 7000,
    min: 0,
    max: 10_000_000,
    integer: true
  },
  courseIntervalMinutes: {
    kind: "number",
    label: "Minutes entre deux cours (30 à 1440)",
    default: 180,
    min: 30,
    max: 1440,
    integer: true
  },
  courseJitterMinutes: {
    kind: "number",
    label: "Marge aléatoire en minutes (0 à 240)",
    default: 30,
    min: 0,
    max: 240,
    integer: true
  },
  courseStartHour: {
    kind: "number",
    label: "Heure d'ouverture (0 à 23)",
    default: 9,
    min: 0,
    max: 23,
    integer: true
  },
  courseEndHour: {
    kind: "number",
    label: "Heure de fermeture (1 à 24)",
    default: 17,
    min: 1,
    max: 24,
    integer: true
  },
  timeZone: {
    kind: "timezone",
    label: "Fuseau horaire (ex : Europe/Paris)",
    default: "Europe/Paris"
  }
} as const satisfies Record<string, NumberField | TextField>;

export type ConfigKey = keyof typeof CONFIG_FIELDS;

/** The groups of the /config command, in the order of the modal inputs */
export const CONFIG_GROUPS = {
  comportement: ["agentTurnLimit", "interludeChance", "alertShare"],
  ia: ["aiDailyPerNpc", "aiDailyTotal", "neuronsDaily"],
  planning: ["courseIntervalMinutes", "courseJitterMinutes", "courseStartHour", "courseEndHour", "timeZone"]
} as const satisfies Record<string, readonly ConfigKey[]>;

export type SchoolConfig = { [K in ConfigKey]: (typeof CONFIG_FIELDS)[K]["default"] extends string ? string : number };

/** Check one raw value (a number in range, or a known time zone): undefined when it is not valid */
export const parseField = (key: ConfigKey, raw: string): number | string | undefined => {
  const field: NumberField | TextField = CONFIG_FIELDS[key];
  const text = raw.trim();

  if (field.kind === "timezone") {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: text });
      return text;
    } catch {
      return undefined;
    }
  }

  if (text === "") return undefined;

  const value = Number(text.replace(",", "."));

  if (!Number.isFinite(value) || value < field.min || value > field.max) return undefined;
  if (field.integer && !Number.isInteger(value)) return undefined;

  return value;
};

/** Cross-field rule of the planning: the school opens before it closes */
export const planningError = (values: Pick<SchoolConfig, "courseStartHour" | "courseEndHour">) =>
  values.courseStartHour < values.courseEndHour ? undefined : "L'heure d'ouverture doit précéder l'heure de fermeture.";

const PREFIX = "config.";

/** Read every setting, falling back to its default when it was never set or is invalid (read at each use, so /config applies at once) */
export const readConfig = Effect.fn("readConfig")(function* () {
  const db = yield* SchoolDb;
  const rows = yield* db.all<{
    key: string;
    value: string;
  }>("SELECT key, value FROM settings WHERE key LIKE 'config.%'");
  const stored = new Map(
    rows.map((row) => [
      row.key.slice(PREFIX.length),
      row.value
    ])
  );
  const config: Record<string, number | string> = {};

  for (const key of Object.keys(CONFIG_FIELDS) as ConfigKey[]) {
    const raw = stored.get(key);
    config[key] = (raw === undefined ? undefined : parseField(key, raw)) ?? CONFIG_FIELDS[key].default;
  }

  return config as SchoolConfig;
});

/** Save already validated values */
export const writeConfig = Effect.fn("writeConfig")(function* (values: Partial<Record<ConfigKey, number | string>>) {
  const db = yield* SchoolDb;

  for (const [key, value] of Object.entries(values)) {
    yield* db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", `${PREFIX}${key}`, String(value));
  }
});
