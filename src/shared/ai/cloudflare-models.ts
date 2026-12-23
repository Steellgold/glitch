// Cloudflare models tried in this order (the next one is used when a model fails or answers nothing) and their price in neurons per token (see the Workers AI pricing page, update both together):
export const CLOUDFLARE_MODELS = [
  {
    id: "@cf/zai-org/glm-4.7-flash",
    neuronsPerInputToken: 5500 / 1_000_000,
    neuronsPerOutputToken: 36_400 / 1_000_000
  },
  {
    id: "@cf/google/gemma-4-26b-a4b-it",
    neuronsPerInputToken: 9091 / 1_000_000,
    neuronsPerOutputToken: 27_273 / 1_000_000
  },
  {
    id: "@cf/meta/llama-3.2-3b-instruct",
    neuronsPerInputToken: 4625 / 1_000_000,
    neuronsPerOutputToken: 30_475 / 1_000_000
  },
  {
    id: "@cf/ibm-granite/granite-4.0-h-micro",
    neuronsPerInputToken: 1542 / 1_000_000,
    neuronsPerOutputToken: 10_158 / 1_000_000
  }
] as const;
