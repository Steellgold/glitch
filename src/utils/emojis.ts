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

// Build a word matcher that works with accents (\b does not): a trailing * accepts any ending of the word:
const words = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((word) => word.endsWith("*") ? `${word.slice(0, -1).replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\p{L}*` : word.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|")})(?![\\p{L}\\p{N}])`, "iu");

// Words that also trigger a sticker, in the reply or in the message it answers:
const STICKER_KEYWORDS: Record<string, RegExp> = {
  meme_six_seven: words(["67", "6-7", "6 7", "six seven", "six-seven", "six sept", "6h07", "6h67", "67h", "soixante-sept", "soixante sept", "sixseven", "6/7", "67%", "67k", "sixty seven"]),
  glitch_couronne: words(["goat*", "roi", "rois", "reine", "boss", "champion*", "vainqueur*", "gagn*", "victoire", "numéro un", "numero un", "meilleur*", "king", "queen", "gg", "légende", "legende", "légendaire", "imbattable", "invincible", "top", "premier", "première", "chef", "patron*", "maître", "empereur", "couronne*", "trône", "mvp", "le plus fort", "le plus beau", "génie", "génial", "parfait", "excellent", "bravo", "félicitations", "respect", "chad", "sigma", "alpha", "dieu", "divin"]),
  meme_ratio: words(["ratio", "skill issue", "cope", "seethe", "dommage", "pleure*", "perdu", "humilié", "détruit", "défonc*", "clash*", "owned", "rekt", "nul", "nulle", "nuls", "mauvais", "tort", "n'importe quoi", "cringe", "faux", "personne t'a demandé", "on s'en fout", "osef", "tg", "ferme la", "bouffé", "maladroit", "aucun intérêt", "hors sujet", "inutile", "tu as raison", "t'as raison", "t'as tort", "faux", "mdr nul", "pas d'accord", "désaccord", "avis", "opinion", "argument", "débat"]),
  glitch_clown: words(["clown*", "bouffon*", "cirque", "honk", "ridicul*", "blague*", "rigol*", "débile*", "idiot*", "con", "conne", "cons", "abruti*", "crétin*", "stupide*", "bête", "bêtise*", "imbécile*", "ahuri*", "nigaud*", "andouille*", "guignol*", "mdr", "ptdr", "lol", "lmao", "lmfao", "xd", "mdrr*", "hahaha*", "huhu", "troll*", "plaisanter", "plaisanterie", "farce", "gag", "drôle", "marrant", "fou rire", "humour", "meme", "mème", "blagueur", "comique"]),
  glitch_doigt: words(["fdp", "ntm", "fuck*", "doigt d'honneur", "doigt", "connard*", "connasse*", "enculé*", "enculer", "salaud*", "salope*", "pute*", "putain", "merde", "chier", "chie", "gueule", "ta gueule", "ferme ta gueule", "va te faire", "tg", "dégage*", "casse-toi", "casse toi", "ferme-la", "nique*", "niquer", "bâtard*", "batard*", "emmerd*", "crève", "crever", "ordure*", "fils de", "ta mère", "ta race", "pd", "tapette", "gros con", "sale con", "bordel", "foutre", "foutu", "j'en ai rien à foutre", "rien à foutre", "j'en ai marre", "marre", "stop", "arrête", "tais-toi", "tais toi", "silence"]),
  glitch_explosion: words(["explos*", "bombe*", "boom", "mindblown", "mind blown", "bam", "bang", "choc", "choqué*", "choquant*", "wow", "wtf", "omg", "incroyable*", "dingue*", "folie", "fou", "dinguerie*", "de ouf", "ouf", "hallucin*", "impossible", "nucléaire", "atomique", "détonant", "tête", "cerveau", "cervelle", "mindfuck", "sérieux", "sans déconner", "sans dec", "non mais", "attends quoi", "c'est pas possible", "ça craint", "catastrophe", "chaos", "bordel", "énorme", "gigantesque", "colossal", "monstrueux", "dingo", "malade", "fou furieux", "surprise", "surpris", "révélation", "plot twist", "twist"]),
  glitch_fesses: words(["fess*", "boule", "boules", "derrière", "postérieur", "cul", "culs", "fessier*", "popotin*", "booty", "ass", "butt", "miches", "croupe", "mon cul", "sexy", "sexe", "chaud", "hot", "bonne", "bombasse", "nude*", "nu", "nue", "nus", "slip", "caleçon", "string", "short", "pantalon", "jean", "maillot", "plage", "gros", "grosse", "gras", "rond", "ronde", "rebondi", "pet", "prout", "flatulence", "twerk*", "sport", "squat*", "muscu", "salle", "gym", "danser", "danse"]),
  glitch_joint: words(["joint*", "beuh", "weed", "fum*", "420", "4:20", "chill*", "zen", "détente", "relax*", "cannabis", "shit", "herbe", "ganja", "bédo", "bedo", "pétard", "tarpé", "clope*", "cigarette*", "vape*", "vapot*", "plan*", "défoncé*", "stone*", "sieste*", "tranquille*", "calme*", "pépère*", "pause", "vacances", "week-end", "weekend", "dimanche", "soirée", "fête", "teuf", "apéro", "bière", "alcool", "bourré*", "saoul*", "ivre", "dormir", "dodo", "paresse", "flemme", "cool", "peace", "paix", "pote*", "frère", "bro"]),
  glitch_poubelle: words(["poubelle*", "trash", "déchet*", "ordure*", "détritus", "sale", "sales", "crade*", "à jeter", "jeter", "jeté*", "benne", "décharge", "caca", "pourri*", "nul", "nulle", "nuls", "médiocre*", "pitoyable*", "minable*", "naze*", "moche*", "laid*", "horrible*", "affreux", "affreuse", "horreur", "torché*", "daube*", "bouse*", "merde", "poubelles", "recyclage", "recycler", "gâché*", "gaspillage", "raté*", "échec", "flop", "fail", "foirer", "foiré*", "bug*", "cassé*", "inutile*", "useless", "poussière", "vieux", "vieille", "périmé*", "moisi*", "puant*", "pue", "odeur"]),
  glitch_prison: words(["prison*", "taule", "police", "policier*", "flic*", "menotte*", "condamn*", "juge*", "tribunal", "procès", "avocat*", "amende*", "arrêté", "arrêter", "arrestation*", "gendarme*", "garde à vue", "coupable*", "innocent*", "crime*", "criminel*", "voleur*", "volé*", "voler", "vol", "délit*", "loi", "lois", "illégal*", "interdit*", "enfermé*", "enfermer", "cage", "barreaux", "perpétuité", "bagne", "sanction*", "bannir", "ban", "banni*", "kick", "mute", "muté*", "expulsé*", "règle", "règles", "modo", "modération", "admin", "signaler", "signalement", "report", "dénoncer", "police nationale", "justice", "tribunal", "SNCF"]),
  glitch_rip: words(["rip", "mort", "morte", "morts", "mourir", "meurs", "meurt", "mourra", "décédé*", "décès", "enterr*", "tombe", "tombes", "tombeau", "cimetière*", "cercueil*", "funérailles", "repose", "fini", "finie", "finis", "foutu*", "cuit", "cuite", "cramé*", "dead", "ded", "fantôme*", "zombie*", "squelette*", "crevé*", "game over", "adieu", "au revoir", "bye", "ciao", "à plus", "a plus", "à demain", "bonne nuit", "tchao", "j'abandonne", "abandon*", "plus rien", "terminé*", "c'est fini", "dernier", "dernière", "fin", "la fin", "disparu*", "disparaît", "perdu*", "plus jamais", "jamais plus", "hier", "avant", "souvenir*", "nostalgie", "regret*"]),
  glitch_vomi: words(["vomi*", "vomir", "dégueu*", "degueu*", "beurk", "berk", "écœur*", "ecoeur*", "écoeur*", "gerber", "gerbe*", "nauséeux", "nausée*", "malade*", "mal au cœur", "mal au coeur", "indigeste", "immonde*", "répugnant*", "infect*", "pourri*", "caca", "pipi", "pet", "prout", "diarrhée", "bave*", "glaire*", "toxique*", "poison*", "intoxiqué*", "mal au ventre", "ventre", "estomac", "bouffe", "manger", "mangé*", "repas", "kebab*", "mcdo", "dégoût*", "dégoût", "dégoûtant*", "dégoutant*", "gras", "graisse", "sauce", "fromage", "lait", "oeuf", "œuf", "cantine", "restaurant", "burger", "pizza", "tacos", "nourriture", "cuisine", "recette", "faim", "boire", "soif", "gueule de bois", "lendemain"]),
};

/** The single sticker of a reply: one the model asked for (its emoji or sticker name), else one tied to keywords of the reply or of the message it answers, chosen at random among the matches */
export const findStickerIds = (content: string, plainText = "", modelText = ""): string[] => {
  const names = Object.keys(STICKER_IDS);
  const asked = names.filter((name) => content.includes(EMOJI_TAGS.get(name) ?? name) || modelText.includes(name));
  const matched = names.filter((name) => STICKER_KEYWORDS[name]?.test(plainText) === true);
  const candidates = asked.length > 0 ? asked : matched;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  return chosen === undefined ? [] : [STICKER_IDS[chosen] ?? ""];
};

/** One sticker taken at random, to give about half of the replies a sticker even when nothing triggers one */
export const pickRandomStickerId = (random: () => number): string => {
  const ids = Object.values(STICKER_IDS);
  return ids[Math.floor(random() * ids.length)] ?? "";
};
