import type { StatsSummaryRow } from "#shared/stats/database";
import { renderStatsCharts } from "./charts";
import { describe, expect, it } from "vitest";

const row = (period: string, provider: string, requests: number): StatsSummaryRow => ({
  period,
  provider,
  sdk: "fetch",
  model: "model",
  requests,
  successes: requests - 1,
  failures: 1,
  input_tokens: requests * 100,
  output_tokens: requests * 20,
  total_tokens: requests * 120,
  neurons: 0,
  avg_latency_ms: 1500
});

const isPng = (image: Buffer) => image.subarray(1, 4).toString() === "PNG";

describe("renderStatsCharts", () => {
  it("renders one PNG image from data", () => {
    const charts = renderStatsCharts(
      [
        row("total", "openrouter", 10),
        row("total", "cloudflare", 3)
      ],
      [row("2026-12-20", "openrouter", 4)],
      Date.parse("2026-12-20T10:00:00Z")
    );
    expect(isPng(charts)).toBe(true);
  });

  it("renders one PNG image without any data", () => {
    const charts = renderStatsCharts([], [], Date.now());
    expect(isPng(charts)).toBe(true);
  });
});
