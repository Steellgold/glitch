import { GLITCH_PIXEL_IDS } from "#/utils/glitch-pixels";

// Custom emoji IDs: the model writes `:name:` and the reply is rewritten to Discord's `<:name:id>` syntax:
const EMOJI_IDS: Record<string, string> = {
  glitch_oeil: "1583991364926967949",
  glitch_flamme: "1583991363257639013",
  glitch_aura_moins: "1583991354869026846",
  glitch_fissure: "1583991361697353778",
  glitch_pixel: "1583991366843768923",
  glitch_bouche_o: "1583991356639150120",
  glitch_cringe: "1583991360112033936",
  glitch_cope: "1583991358589509783",
  glitch_rire: "1583992482000273488",
  glitch_pleure: "1583992480255320064",
  glitch_lunettes: "1583992485946990592",
  glitch_couronne: "1583992487507398748",
  glitch_poing: "1583992478305095751",
  glitch_dort: "1583992489138724954",
  glitch_point_interrogation: "1583992484059684970",
  glitch_mort: "1583992476421718119",
  meme_six_seven: "1584005124676784249",
  meme_quoicoubeh: "1584005120130162911",
  meme_feur: "1584005127541629089",
  meme_apagnan: "1584005123112312935",
  meme_hein_deux: "1584005132142514196",
  meme_poulet: "1584005129047252992",
  meme_ratio: "1584005121573130461",
  meme_carre: "1584005130536231023",
  meme_masterclass: "1584005126069162148",
};

// Every emoji by name, in Discord syntax:
export const EMOJI_TAGS = new Map<string, string>([
  ...Object.entries(EMOJI_IDS).map(([name, id]) => [name, `<:${name}:${id}>`] as const),
  ...Object.entries(GLITCH_PIXEL_IDS).map(([name, id]) => [name, `<a:${name}:${id}>`] as const),
]);

/** Find an emoji from a name the model wrote, even misspelled (missing underscore, wrong prefix); empty when nothing matches */
export const findEmojiTag = (name: string): string => {
  const exact = EMOJI_TAGS.get(name);
  if (exact !== undefined) return exact;

  const simplify = (value: string) => value.replace(/^(?:glitch|meme)_/u, "").replaceAll("_", "");
  for (const [knownName, tag] of EMOJI_TAGS) {
    if (simplify(knownName) === simplify(name)) return tag;
  }
  return "";
};

// Stickers sent with a reply, keyed by the name the model writes (an emoji name, or a sticker-only name that is stripped from the text):
const STICKER_IDS: Record<string, string> = {
  meme_six_seven: "1584159943207157830",
  glitch_couronne: "1584161150554079404",
  meme_ratio: "1584162769484386375",
  glitch_clown: "1584194915989069916",
  glitch_doigt: "1584194999170629663",
  glitch_explosion: "1584195200631443588",
  glitch_fesses: "1584195246403883009",
  glitch_joint: "1584195289042919464",
  glitch_poubelle: "1584195339102068868",
  glitch_prison: "1584195413433384981",
  glitch_rip: "1584195735631569066",
  glitch_vomi: "1584195777859690616",
};

// Words that also trigger a sticker, in the reply or in the message it answers:
const STICKER_KEYWORDS: Record<string, RegExp> = {
  meme_six_seven: /\b(?:6[\s-]?7|67|six[\s-]?seven|6h07)\b/iu,
  glitch_couronne: /\b(?:goat|roi|reine|boss|champion|champions|vainqueur|gagné|gagne|numéro un|numero un|meilleur|meilleure|king|gg)\b/iu,
  meme_ratio: /\bratio\b/iu,
  glitch_clown: /\b(?:clown|bouffon|cirque|honk|ridicule)\b/iu,
  glitch_doigt: /\b(?:fdp|ntm|fuck|doigt d'honneur|connard|enculé)\b/iu,
  glitch_explosion: /\b(?:explos\w*|bombe|boom|mind ?blown|exploser)\b/iu,
  glitch_fesses: /\b(?:fesses?|boules?|derrière|postérieur)\b/iu,
  glitch_joint: /\b(?:joint|beuh|weed|fumer|fumée|420)\b/iu,
  glitch_poubelle: /\b(?:poubelle|trash|déchets?|ordures?)\b/iu,
  glitch_prison: /\b(?:prison|taule|police|flics?|menottes?|condamné)\b/iu,
  glitch_rip: /\b(?:rip|mort|morte|décédé|enterrement|tombe|cimetière)\b/iu,
  glitch_vomi: /\b(?:vomi\w*|dégueu\w*|degueu\w*|beurk|écœur\w*|gerber?)\b/iu,
};

// Discord accepts at most 3 stickers per message:
const MAX_STICKERS = 3;

/** Stickers to attach to a reply: first those the model asked for (its emoji or sticker name), then those tied to keywords of the reply or of the message it answers */
export const findStickerIds = (content: string, plainText = "", modelText = ""): string[] => {
  const names = Object.keys(STICKER_IDS);
  const asked = names.filter((name) => content.includes(EMOJI_TAGS.get(name) ?? name) || modelText.includes(name));
  const matched = names.filter((name) => !asked.includes(name) && STICKER_KEYWORDS[name]?.test(plainText) === true);
  return [...asked, ...matched].slice(0, MAX_STICKERS).flatMap((name) => STICKER_IDS[name] ?? []);
};

/** One sticker taken at random, to give about half of the replies a sticker even when nothing triggers one */
export const pickRandomStickerId = (random: () => number): string => {
  const ids = Object.values(STICKER_IDS);
  return ids[Math.floor(random() * ids.length)] ?? "";
};
