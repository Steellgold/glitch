import { assert, describe, it } from "@effect/vitest";
import { makeAgentCharter } from "#school/features/charter/charter";
import { CONFIG_FIELDS, CONFIG_GROUPS, parseField, planningError, readConfig, writeConfig } from "#school/features/config/config";
import { makeSchoolDb, SchoolDb } from "#school/integrations/database";
import { Effect } from "effect";

describe("parseField", () => {
  it("accepts values in range and refuses the others", () => {
    assert.strictEqual(parseField("agentTurnLimit", "8"), 8);
    assert.isUndefined(parseField("agentTurnLimit", "11"));
    assert.isUndefined(parseField("agentTurnLimit", "0"));
    assert.isUndefined(parseField("agentTurnLimit", "2.5"));
    assert.strictEqual(parseField("interludeChance", "0,5"), 0.5);
    assert.isUndefined(parseField("interludeChance", "1.5"));
    assert.isUndefined(parseField("courseStartHour", ""));
    assert.isUndefined(parseField("courseStartHour", "abc"));
  });

  it("accepts a real time zone only", () => {
    assert.strictEqual(parseField("timeZone", " Europe/Paris "), "Europe/Paris");
    assert.isUndefined(parseField("timeZone", "Mars/Olympus"));
  });

  it("checks that the school opens before it closes", () => {
    assert.isUndefined(
      planningError({
        courseStartHour: 9,
        courseEndHour: 23
      })
    );
    assert.isDefined(
      planningError({
        courseStartHour: 23,
        courseEndHour: 9
      })
    );
  });

  it("puts at most five inputs in a modal and covers every setting once", () => {
    const grouped = [...CONFIG_GROUPS.comportement, ...CONFIG_GROUPS.ia, ...CONFIG_GROUPS.planning];
    assert.isAtMost(CONFIG_GROUPS.comportement.length, 5);
    assert.isAtMost(CONFIG_GROUPS.ia.length, 5);
    assert.isAtMost(CONFIG_GROUPS.planning.length, 5);
    assert.strictEqual(new Set(grouped).size, Object.keys(CONFIG_FIELDS).length);
  });
});

describe("modal labels", () => {
  it("stay within the 45 characters Discord allows", () => {
    for (const field of Object.values(CONFIG_FIELDS)) assert.isAtMost(field.label.length, 45);
  });
});

describe("school config", () => {
  it.effect("falls back to defaults, keeps saved values and ignores an invalid stored value", () =>
    Effect.gen(function* () {
      const db = yield* makeSchoolDb(":memory:");
      yield* Effect.gen(function* () {
        assert.strictEqual((yield* readConfig()).courseIntervalMinutes, 180);
        yield* writeConfig({
          courseIntervalMinutes: 120,
          timeZone: "Europe/London"
        });
        const saved = yield* readConfig();
        assert.strictEqual(saved.courseIntervalMinutes, 120);
        assert.strictEqual(saved.timeZone, "Europe/London");
        yield* db.run("INSERT INTO settings (key, value) VALUES ('config.agentTurnLimit', '99') ON CONFLICT (key) DO UPDATE SET value = excluded.value");
        assert.strictEqual((yield* readConfig()).agentTurnLimit, 10);
      }).pipe(Effect.provideService(SchoolDb, db));
    }).pipe(Effect.scoped)
  );

  it.effect("applies a new turn limit at once, without restarting the charter", () =>
    Effect.gen(function* () {
      const db = yield* makeSchoolDb(":memory:");
      yield* Effect.gen(function* () {
        const charter = makeAgentCharter(
          db,
          readConfig().pipe(
            Effect.map((config) => config.agentTurnLimit),
            Effect.provideService(SchoolDb, db)
          )
        );
        yield* writeConfig({ agentTurnLimit: 2 });
        assert.isTrue(yield* charter.reserveTurn("thread:1"));
        assert.isTrue(yield* charter.reserveTurn("thread:1"));
        assert.isFalse(yield* charter.reserveTurn("thread:1"));
        yield* writeConfig({ agentTurnLimit: 3 });
        assert.isTrue(yield* charter.reserveTurn("thread:1"));
      }).pipe(Effect.provideService(SchoolDb, db));
    }).pipe(Effect.scoped)
  );
});
