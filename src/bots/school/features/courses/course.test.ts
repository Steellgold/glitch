import type { CourseScript } from "#school/features/courses/script";
import { assert, describe, it } from "@effect/vitest";
import { planArrivals } from "#school/features/courses/arrivals";
import { readingDelayMs } from "#school/features/courses/director";
import { nextCourseAt } from "#school/features/courses/schedule";
import { buildTurns, COURSE_TURNS, spokenWords } from "#school/features/courses/script";
import { parseMarkup, wrapText } from "#school/features/courses/slides";
import { students } from "#school/npcs/students";
import { isQuietHour, splitMessage } from "#school/runtime/npc";
import { Effect } from "effect";

const window = {
  intervalMinutes: 180,
  jitterMinutes: 30,
  startHour: 9,
  endHour: 23,
  timeZone: "Europe/Paris"
};

const parisHour = (timestamp: number) =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      hourCycle: "h23",
      hour: "2-digit"
    }).format(new Date(timestamp))
  );

const script: CourseScript = {
  sourcesAgree: true,
  intro: "Bonjour a tous.",
  parts: ["Premiere partie.", "Deuxieme partie.", "Troisieme partie."],
  conclusion: "Merci.",
  homework: "Relire.",
  slides: [
    {
      title: "A",
      bullets: ["a"]
    },
    {
      title: "B",
      bullets: ["b"]
    },
    {
      title: "C",
      bullets: ["c"]
    },
    {
      title: "D",
      bullets: ["d"]
    }
  ],
  questions: [
    {
      studentId: "leo",
      question: "Pourquoi ?",
      teacherAnswer: "Parce que.",
      referenceAnswer: "r1"
    },
    {
      studentId: "tom",
      question: "Comment ?",
      teacherAnswer: "Comme ca.",
      referenceAnswer: "r2"
    }
  ]
};

describe("nextCourseAt", () => {
  it("keeps courses inside the daily window, about three hours apart", () => {
    // 12:00 in Paris in winter (11:00 UTC):
    const noon = Date.UTC(2026, 0, 15, 11);

    for (const random of [0, 0.25, 0.5, 0.75, 1]) {
      const next = nextCourseAt(noon, window, random);
      const hour = parisHour(next);
      assert.isTrue(hour >= 9 && hour < 23);
      assert.isAtLeast(next - noon, 150 * 60_000);
      assert.isAtMost(next - noon, 210 * 60_000);
    }
  });

  it("moves a slot after closing time to the next morning, and a slot before opening to the morning", () => {
    const evening = Date.UTC(2026, 0, 15, 21);
    const next = nextCourseAt(evening, window, 0.5);
    assert.isAbove(next - evening, 8 * 60 * 60_000);
    assert.isTrue(parisHour(next) >= 9 && parisHour(next) < 23);

    const night = Date.UTC(2026, 0, 15, 0);
    const morning = nextCourseAt(night, window, 0.5);
    assert.strictEqual(parisHour(morning), 9);
  });
});

describe("course script", () => {
  it("lays out exactly eight turns, so the limit of ten agent turns is never reached", () => {
    const turns = buildTurns(script, "teacher", "Sources");
    assert.strictEqual(turns.length, COURSE_TURNS);
    assert.deepStrictEqual(
      turns.map((turn) => turn.speakerId),
      ["teacher", "teacher", "leo", "teacher", "teacher", "tom", "teacher", "teacher"]
    );
    assert.strictEqual(turns[0]?.slide, 0);
    assert.isTrue(turns[0]?.display.includes("Sources"));
    assert.isUndefined(turns[2]?.slide);
  });

  it("counts the spoken words of the teacher", () => {
    assert.strictEqual(spokenWords(script), 3 + 2 + 2 + 2 + 1);
  });
});

describe("text helpers", () => {
  it("wraps text on spaces", () => {
    assert.deepStrictEqual(wrapText("un deux trois quatre", 9), ["un deux", "trois", "quatre"]);
    assert.deepStrictEqual(wrapText("extraordinairement", 5), ["extraordinairement"]);
  });

  it("reads the light markup of the slides", () => {
    const words = parseMarkup("un **gros** mot, ==à retenir== et ~~faux~~*!*");
    assert.deepStrictEqual(
      words.map((word) => word.text),
      ["un", "gros", "mot,", "à", "retenir", "et", "faux", "!"]
    );
    assert.isTrue(words[1]?.bold);
    assert.isFalse(words[2]?.bold);
    assert.isTrue(words[4]?.mark);
    assert.isTrue(words[6]?.strike);
    assert.isTrue(words[7]?.glued);
    assert.isFalse(words[2].glued);
  });

  it("splits a long message under the Discord limit without losing words", () => {
    const text = Array.from({ length: 600 }, (_, index) => `mot${String(index)}`).join(" ");
    const parts = splitMessage(text, 1900);
    assert.isTrue(parts.every((part) => part.length <= 1900));
    assert.strictEqual(parts.join(" "), text);
  });

  it("keeps the reading delay between four and forty-five seconds", () => {
    assert.strictEqual(readingDelayMs("ok"), 4000);
    assert.strictEqual(readingDelayMs(Array.from({ length: 500 }, () => "mot").join(" ")), 45_000);
  });

  it("is quiet outside the school hours", () => {
    assert.isTrue(isQuietHour(Date.UTC(2026, 0, 15, 2), window));
    assert.isFalse(isQuietHour(Date.UTC(2026, 0, 15, 11), window));
  });
});

describe("arrivals", () => {
  it.effect("never plans more than two early and two late students, nobody both", () =>
    Effect.gen(function* () {
      for (let run = 0; run < 200; run += 1) {
        const { early, late } = yield* planArrivals(students);
        assert.isAtMost(early.length, 2);
        assert.isAtMost(late.length, 2);
        assert.isFalse(early.some((student) => late.includes(student)));
      }
    })
  );
});
