import type { SKRSContext2D } from "@napi-rs/canvas";
import type { StatsSummaryRow } from "#shared/stats/database";
import { createCanvas } from "@napi-rs/canvas";

const WIDTH = 1000;
const MARGIN = 24;
const FONT = "sans-serif";
const DAYS_SHOWN = 14;
const DAY_MS = 86_400_000;

export type StatsPalette = {
  background: string;
  card: string;
  text: string;
  muted: string;
  grid: string;
  accent: string;
  highlight: string;
  good: string;
  bad: string;
};

// Discord dark, used when a bot does not provide its own palette:
export const DEFAULT_STATS_PALETTE: StatsPalette = {
  background: "#1e1f22",
  card: "#2b2d31",
  text: "#f2f3f5",
  muted: "#949ba4",
  grid: "#3f4147",
  accent: "#5865f2",
  highlight: "#fee75c",
  good: "#57f287",
  bad: "#ed4245"
};
// The palette of the chart being drawn (drawing is synchronous, so setting it at the start of each render is safe):
let COLORS: StatsPalette = DEFAULT_STATS_PALETTE;
const PROVIDER_COLORS: Record<string, string> = {
  openrouter: "#5865f2",
  bazaarlink: "#00b0f4",
  cloudflare: "#f0b232",
  gateway: "#f3efe0"
};

const providerColor = (provider: string) => PROVIDER_COLORS[provider] ?? COLORS.muted;

/** Format an integer the French way, with plain spaces (the narrow no-break space is missing from many fonts) */
const formatNumber = (value: number) => value.toLocaleString("fr-FR").replace(/[\u202F\u00A0]/gu, " ");

/** Cut a long model name to fit its column */
const shorten = (name: string) => (name.length > 34 ? `${name.slice(0, 33)}…` : name);

const formatLatency = (milliseconds: number) =>
  milliseconds < 1000 ? `${String(Math.round(milliseconds))} ms` : `${(milliseconds / 1000).toFixed(1).replace(".", ",")} s`;

type ProviderTotals = {
  provider: string;
  model: string;
  requests: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  neurons: number;
  /** Latency averaged over the requests of the provider */
  latencyMs: number;
};

/** Merge the summary rows (one per provider, SDK and model) into one line per provider and model */
const totalsByProvider = (rows: StatsSummaryRow[]) => {
  const totals = new Map<string, ProviderTotals>();

  for (const row of rows) {
    const key = `${row.provider}|${row.model}`;
    const current = totals.get(key) ?? {
      provider: row.provider,
      model: row.model,
      requests: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      neurons: 0,
      latencyMs: 0
    };
    const requests = current.requests + row.requests;
    totals.set(key, {
      provider: row.provider,
      model: row.model,
      requests,
      failures: current.failures + row.failures,
      inputTokens: current.inputTokens + row.input_tokens,
      outputTokens: current.outputTokens + row.output_tokens,
      neurons: current.neurons + row.neurons,
      latencyMs: requests === 0 ? 0 : (current.latencyMs * current.requests + row.avg_latency_ms * row.requests) / requests
    });
  }

  return [...totals.values()].sort((first, second) => second.requests - first.requests);
};

/** Paint a dark section of the given height */
const render = (height: number, paint: (ctx: SKRSContext2D) => void) => {
  const canvas = createCanvas(WIDTH, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, WIDTH, height);
  paint(ctx);
  return canvas;
};

const drawCard = (ctx: SKRSContext2D, x: number, y: number, width: number, height: number) => {
  ctx.fillStyle = COLORS.card;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 16);
  ctx.fill();
};

const drawText = (ctx: SKRSContext2D, text: string, x: number, y: number, options: {
  size: number;
  color?: string;
  bold?: boolean;
  align?: "left" | "right" | "center";
}) => {
  ctx.font = `${options.bold === true ? "bold " : ""}${String(options.size)}px ${FONT}`;
  ctx.fillStyle = options.color ?? COLORS.text;
  ctx.textAlign = options.align ?? "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, y);
};

const drawBar = (ctx: SKRSContext2D, x: number, y: number, width: number, height: number, color: string) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(width, 4), height, 6);
  ctx.fill();
};

/** Render the /stats dashboard as one PNG: key numbers, requests per provider, requests per day and token share */
export const renderStatsCharts = (summaryRows: StatsSummaryRow[], dailyRows: StatsSummaryRow[], now: number, palette: StatsPalette = DEFAULT_STATS_PALETTE) => {
  COLORS = palette;
  const providers = totalsByProvider(summaryRows);
  const requests = providers.reduce((sum, item) => sum + item.requests, 0);
  const failures = providers.reduce((sum, item) => sum + item.failures, 0);
  const inputTokens = providers.reduce((sum, item) => sum + item.inputTokens, 0);
  const outputTokens = providers.reduce((sum, item) => sum + item.outputTokens, 0);
  const neurons = providers.reduce((sum, item) => sum + item.neurons, 0);
  const neuronRequests = providers.filter((item) => item.neurons > 0).reduce((sum, item) => sum + item.requests - item.failures, 0);
  const today = new Date(now).toISOString().slice(0, 10);
  const neuronsToday = dailyRows.filter((row) => row.period === today).reduce((sum, row) => sum + row.neurons, 0);
  const latencyMs = requests === 0 ? 0 : providers.reduce((sum, item) => sum + item.latencyMs * item.requests, 0) / requests;
  const successRate = requests === 0 ? 0 : Math.round(((requests - failures) / requests) * 100);

  // Key numbers, four cards side by side:
  const overview = render(176, (ctx) => {
    const cards = [
      {
        label: "Requêtes",
        value: formatNumber(requests),
        detail: `${formatNumber(failures)} en échec`,
        color: COLORS.accent
      },
      {
        label: "Taux de réussite",
        value: `${String(successRate)} %`,
        detail: `${formatNumber(requests - failures)} réussies`,
        color: COLORS.good
      },
      {
        label: "Tokens",
        value: formatNumber(inputTokens + outputTokens),
        detail: `${formatNumber(inputTokens)} in · ${formatNumber(outputTokens)} out`,
        color: COLORS.highlight
      },
      {
        label: "Latence moyenne",
        value: formatLatency(latencyMs),
        detail: "par requête",
        color: COLORS.bad
      }
    ];
    const gap = 16;
    const cardWidth = (WIDTH - MARGIN * 2 - gap * (cards.length - 1)) / cards.length;

    for (const [index, card] of cards.entries()) {
      const x = MARGIN + index * (cardWidth + gap);
      drawCard(ctx, x, MARGIN, cardWidth, 128);
      drawBar(ctx, x + 20, MARGIN + 18, 28, 5, card.color);
      drawText(ctx, card.label, x + 20, MARGIN + 50, {
        size: 15,
        color: COLORS.muted
      });
      drawText(ctx, card.value, x + 20, MARGIN + 88, {
        size: 34,
        bold: true
      });
      drawText(ctx, card.detail, x + 20, MARGIN + 112, {
        size: 13,
        color: COLORS.muted
      });
    }
  });

  // Requests per provider and model, horizontal bars:
  const rowHeight = 54;
  const providersImage = render(136 + Math.max(providers.length, 1) * rowHeight, (ctx) => {
    drawCard(ctx, MARGIN, MARGIN, WIDTH - MARGIN * 2, 136 + Math.max(providers.length, 1) * rowHeight - MARGIN * 2);
    drawText(ctx, "Requêtes par fournisseur et modèle", MARGIN + 24, MARGIN + 40, {
      size: 22,
      bold: true
    });
    const maxRequests = Math.max(...providers.map((item) => item.requests), 1);
    const barStart = 330;
    const barMax = 440;

    for (const [index, item] of providers.entries()) {
      const y = MARGIN + 72 + index * rowHeight;
      drawText(ctx, item.provider, MARGIN + 24, y + 17, { size: 17 });
      drawText(ctx, shorten(item.model), MARGIN + 24, y + 35, {
        size: 12,
        color: COLORS.muted
      });
      const barWidth = (item.requests / maxRequests) * barMax;
      drawBar(ctx, barStart, y + 4, barWidth, 28, providerColor(item.provider));
      drawText(ctx, formatNumber(item.requests), barStart + barWidth + 12, y + 25, {
        size: 16,
        bold: true
      });
      if (item.failures > 0) drawText(ctx, `${formatNumber(item.failures)} ko`, WIDTH - MARGIN - 24, y + 25, {
        size: 15,
        color: COLORS.bad,
        align: "right"
      });
    }
  });

  // Requests per day over the last days, vertical bars with the busiest day highlighted:
  const days = Array.from({ length: DAYS_SHOWN }, (_unused, index) => {
    const date = new Date(now - (DAYS_SHOWN - 1 - index) * DAY_MS).toISOString().slice(0, 10);
    const dayRows = dailyRows.filter((row) => row.period === date);
    return {
      date,
      count: dayRows.reduce((sum, row) => sum + row.requests, 0),
      neurons: Math.round(dayRows.reduce((sum, row) => sum + row.neurons, 0)),
      label: `${date.slice(8, 10)}/${date.slice(5, 7)}`
    };
  });
  const drawDays = (ctx: SKRSContext2D, title: string, counts: number[], barColor: string) => {
    drawCard(ctx, MARGIN, MARGIN, WIDTH - MARGIN * 2, 312);
    drawText(ctx, title, MARGIN + 24, MARGIN + 40, {
      size: 22,
      bold: true
    });
    const maxCount = Math.max(...counts, 1);
    const top = MARGIN + 96;
    const bottom = MARGIN + 252;
    const left = MARGIN + 24;
    const slot = (WIDTH - MARGIN * 2 - 48) / DAYS_SHOWN;
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;

    for (let line = 0; line <= 3; line += 1) {
      const y = bottom - ((bottom - top) / 3) * line;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(WIDTH - MARGIN - 24, y);
      ctx.stroke();
    }

    for (const [index, day] of days.entries()) {
      const count = counts[index] ?? 0;
      const barHeight = (count / maxCount) * (bottom - top);
      const x = left + index * slot + slot * 0.2;
      if (count > 0) drawBar(ctx, x, bottom - barHeight, slot * 0.6, barHeight, count === maxCount ? COLORS.highlight : barColor);
      if (count > 0) drawText(ctx, formatNumber(count), x + slot * 0.3, bottom - barHeight - 8, {
        size: 13,
        align: "center"
      });
      drawText(ctx, day.label, x + slot * 0.3, bottom + 24, {
        size: 12,
        color: COLORS.muted,
        align: "center"
      });
    }
  };
  const daysImage = render(360, (ctx) => {
    drawDays(
      ctx,
      `${String(DAYS_SHOWN)} derniers jours`,
      days.map((day) => day.count),
      COLORS.accent
    );
  });

  // Neurons per day (Cloudflare only), with an info bubble on the right; skipped when no neuron was ever recorded:
  const neuronsImage = render(360, (ctx) => {
    drawDays(
      ctx,
      `Neurones Cloudflare : ${String(DAYS_SHOWN)} derniers jours`,
      days.map((day) => day.neurons),
      COLORS.good
    );
    const bubbleWidth = 250;
    const bubbleX = WIDTH - MARGIN - 24 - bubbleWidth;
    ctx.fillStyle = COLORS.background;
    ctx.beginPath();
    ctx.roundRect(bubbleX, MARGIN + 18, bubbleWidth, 56, 12);
    ctx.fill();
    drawText(ctx, `${formatNumber(Math.round(neurons))} au total`, bubbleX + 16, MARGIN + 42, {
      size: 15,
      bold: true
    });
    drawText(
      ctx,
      `${formatNumber(Math.round(neuronsToday))} auj. · ${formatNumber(Math.round(neuronRequests === 0 ? 0 : neurons / neuronRequests))}/requête`,
      bubbleX + 16,
      MARGIN + 62,
      {
        size: 13,
        color: COLORS.muted
      }
    );
  });

  // Token share per model, donut with a legend:
  const tokensImage = render(Math.max(340, 112 + providers.length * 44), (ctx) => {
    const height = Math.max(340, 112 + providers.length * 44);
    drawCard(ctx, MARGIN, MARGIN, WIDTH - MARGIN * 2, height - MARGIN * 2);
    drawText(ctx, "Répartition des tokens par modèle", MARGIN + 24, MARGIN + 40, {
      size: 22,
      bold: true
    });
    const total = inputTokens + outputTokens;
    const centerX = 250;
    const centerY = (height + 40) / 2;
    const outer = 100;
    const inner = 62;
    let start = -Math.PI / 2;
    const slices =
      total === 0
        ? [
            {
              provider: "",
              tokens: 1,
              color: COLORS.grid
            }
          ]
        : providers.map((item) => ({
            provider: item.provider,
            tokens: item.inputTokens + item.outputTokens,
            color: providerColor(item.provider)
          }));
    const sliceTotal = slices.reduce((sum, slice) => sum + slice.tokens, 0);

    for (const slice of slices) {
      const end = start + (slice.tokens / sliceTotal) * Math.PI * 2;
      ctx.fillStyle = slice.color;
      ctx.beginPath();
      ctx.arc(centerX, centerY, outer, start, end);
      ctx.arc(centerX, centerY, inner, end, start, true);
      ctx.closePath();
      ctx.fill();
      start = end;
    }

    drawText(ctx, formatNumber(total), centerX, centerY + 6, {
      size: 20,
      bold: true,
      align: "center"
    });
    drawText(ctx, "tokens", centerX, centerY + 26, {
      size: 13,
      color: COLORS.muted,
      align: "center"
    });

    for (const [index, item] of providers.entries()) {
      const y = MARGIN + 92 + index * 44;
      const tokens = item.inputTokens + item.outputTokens;
      ctx.fillStyle = providerColor(item.provider);
      ctx.beginPath();
      ctx.arc(520, y - 6, 8, 0, Math.PI * 2);
      ctx.fill();
      drawText(ctx, item.provider, 540, y - 4, { size: 17 });
      drawText(ctx, shorten(item.model), 540, y + 13, {
        size: 12,
        color: COLORS.muted
      });
      drawText(ctx, formatNumber(tokens), WIDTH - MARGIN - 130, y, {
        size: 17,
        bold: true,
        align: "right"
      });
      drawText(ctx, `${String(total === 0 ? 0 : Math.round((tokens / total) * 100))} %`, WIDTH - MARGIN - 40, y, {
        size: 15,
        color: COLORS.muted,
        align: "right"
      });
    }
  });

  // Stack the sections into a single image:
  const sections = neurons > 0 ? [overview, providersImage, daysImage, neuronsImage, tokensImage] : [overview, providersImage, daysImage, tokensImage];
  const dashboard = createCanvas(
    WIDTH,
    sections.reduce((sum, section) => sum + section.height, 0)
  );
  const dashboardContext = dashboard.getContext("2d");
  let top = 0;

  for (const section of sections) {
    dashboardContext.drawImage(section, 0, top);
    top += section.height;
  }

  return dashboard.toBuffer("image/png");
};
