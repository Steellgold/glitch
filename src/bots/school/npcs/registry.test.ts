import { assert, describe, it } from "@effect/vitest";
import { INTERLUDE_TURNS } from "#school/features/courses/interlude";
import { Order } from "#school/ipc";
import { ALL_NPCS, enabledNpcs } from "#school/npcs/registry";
import { Schema } from "effect";

describe("registry", () => {
  it("holds one teacher, five students and five staff members, plus the optional staff", () => {
    assert.lengthOf(
      ALL_NPCS.filter((npc) => npc.kind === "teacher"),
      1
    );
    assert.lengthOf(
      ALL_NPCS.filter((npc) => npc.kind === "student"),
      5
    );
    assert.lengthOf(
      ALL_NPCS.filter((npc) => npc.kind === "staff"),
      5 + 6
    );
  });

  it("gives every bot its own id and its own token variable", () => {
    assert.strictEqual(new Set(ALL_NPCS.map((npc) => npc.id)).size, ALL_NPCS.length);
    assert.strictEqual(new Set(ALL_NPCS.map((npc) => npc.tokenEnv)).size, ALL_NPCS.length);
    assert.isTrue(ALL_NPCS.every((npc) => npc.tokenEnv.startsWith("SCHOOL_") && npc.tokenEnv.endsWith("_BOT_TOKEN")));
  });

  it("starts only the bots whose token is set", () => {
    const enabled = enabledNpcs({
      SCHOOL_TEACHER_BOT_TOKEN: "x",
      SCHOOL_STUDENT_1_BOT_TOKEN: "y",
      SCHOOL_STUDENT_2_BOT_TOKEN: ""
    });
    assert.deepStrictEqual(
      enabled.map((npc) => npc.id),
      ["teacher", "leo"]
    );
  });

  it("gives students different levels of credulity", () => {
    const credulity = ALL_NPCS.filter((npc) => npc.kind === "student").map((npc) => npc.credulity);
    assert.isBelow(Math.min(...credulity), 0.1);
    assert.isAbove(Math.max(...credulity), 0.8);
  });
});

describe("personalities", () => {
  it("gives the ten known bots their Discord id and a character in their persona", () => {
    const known = ["teacher", "leo", "mia", "tom", "zoe", "max", "cpe", "nurse", "librarian", "caretaker"];

    for (const id of known) {
      const npc = ALL_NPCS.find((candidate) => candidate.id === id);
      assert.match(npc?.discordId ?? "", /^\d{17,20}$/u);
      assert.include(npc?.persona ?? "", "You are ");
    }
  });

  it("splits students into polite and rowdy, and gives the caretaker scenes to play", () => {
    const conducts = ALL_NPCS.filter((npc) => npc.kind === "student").map((npc) => npc.conduct);
    assert.include(conducts, "model");
    assert.include(conducts, "rowdy");
    assert.isAbove(ALL_NPCS.find((npc) => npc.id === "caretaker")?.interludes?.length ?? 0, 2);
  });

  it("keeps an interlude within the hard limit of ten agent turns after the eight turns of a course", () => {
    assert.isAtMost(8 + INTERLUDE_TURNS, 10);
  });
});

describe("voices", () => {
  const known = ["fr_FR-gilles-low", "fr_FR-siwis-low", "fr_FR-siwis-medium", "fr_FR-upmc-medium", "fr_FR-mls-medium", "fr_FR-tom-medium"];
  const core = ALL_NPCS.filter((npc) => npc.kind !== "staff" || npc.interludes !== undefined);

  it("never gives two characters of the core cast the same voice", () => {
    const voices = core.map((npc) => `${npc.voice.model}#${String(npc.voice.speaker ?? "")}`);
    assert.strictEqual(new Set(voices).size, voices.length);
  });

  it("only uses voices that exist in the Piper catalogue", () => {
    for (const npc of ALL_NPCS) assert.include(known, npc.voice.model);
  });
});

describe("orders", () => {
  it("decodes a valid order and refuses an unknown one", () => {
    assert.strictEqual(
      Schema.decodeUnknownSync(Order)({
        type: "leave",
        id: "1"
      }).type,
      "leave"
    );
    assert.throws(() =>
      Schema.decodeUnknownSync(Order)({
        type: "deleteChannel",
        id: "1"
      })
    );
  });
});
