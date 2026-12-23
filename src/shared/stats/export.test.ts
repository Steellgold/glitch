import { toCsv, toJson } from "./export";
import { describe, expect, it } from "vitest";

describe("stats export", () => {
  it("writes a CSV with a header, empty cells for null and quoted special characters", () => {
    const csv = toCsv([
      {
        provider: "openrouter",
        error: null,
        requests: 3
      },
      {
        provider: "a,b",
        error: 'say "no"',
        requests: 1
      }
    ]);
    expect(csv).toBe('provider,error,requests\nopenrouter,,3\n"a,b","say ""no""",1\n');
  });

  it("writes nothing for no row and a JSON array otherwise", () => {
    expect(toCsv([])).toBe("");
    expect(
      JSON.parse(
        toJson([
          {
            provider: "cloudflare",
            requests: 2
          }
        ])
      )
    ).toEqual([
      {
        provider: "cloudflare",
        requests: 2
      }
    ]);
  });
});
