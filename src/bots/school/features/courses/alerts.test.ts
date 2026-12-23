import { assert, describe, it } from "@effect/vitest";
import { ALERT_TURNS, ALERTS, availableSounds, pickAnnouncer } from "#school/features/courses/alerts";
import { INTERLUDE_TURNS } from "#school/features/courses/interlude";
import { ALL_NPCS } from "#school/npcs/registry";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const staff = ALL_NPCS.filter((npc) => ["cpe", "nurse", "librarian", "cook", "caretaker"].includes(npc.id));

describe("alerts", () => {
  it("fits in the turns left after a course, like an interlude", () => {
    assert.isAtMost(ALERT_TURNS, INTERLUDE_TURNS);
    assert.isAtMost(8 + ALERT_TURNS, 10);
  });

  it("has unique ids and announcers that exist", () => {
    assert.strictEqual(new Set(ALERTS.map((alert) => alert.id)).size, ALERTS.length);
    const ids = ALL_NPCS.map((npc) => npc.id);

    for (const alert of ALERTS) assert.isTrue(alert.announcers.every((id) => ids.includes(id)));
  });

  it("picks the preferred announcer that is online, else any staff member", () => {
    const fire = ALERTS.find((alert) => alert.id === "fire");
    assert.isDefined(fire);
    assert.strictEqual(pickAnnouncer(fire, staff)?.id, "cpe");
    assert.strictEqual(
      pickAnnouncer(
        fire,
        staff.filter((member) => member.id !== "cpe")
      )?.id,
      "caretaker"
    );
    assert.strictEqual(
      pickAnnouncer(
        fire,
        staff.filter((member) => member.id === "nurse")
      )?.id,
      "nurse"
    );
    assert.isUndefined(pickAnnouncer(fire, []));
  });

  it("plays only the sound files that exist", () => {
    const folder = mkdtempSync(join(tmpdir(), "sounds-"));
    const fire = ALERTS.find((alert) => alert.id === "fire");
    assert.isDefined(fire);
    assert.deepStrictEqual(availableSounds(fire, folder), []);
    writeFileSync(join(folder, "bell.wav"), "x");
    assert.deepStrictEqual(availableSounds(fire, folder), [join(folder, "bell.wav")]);
  });
});
