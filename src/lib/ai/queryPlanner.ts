import { z } from "zod";
import { isAdvisoryPrompt } from "../searchMatch";

export const QueryOverridesSchema = z.object({
  maxHours: z.number().positive().nullable().optional(),
  maxPriceUsd: z.number().positive().nullable().optional(),
  requireEnglish: z.boolean().nullable().optional(),
  excludeSameFranchise: z.boolean().nullable().optional(),
  boostHiddenGems: z.boolean().nullable().optional(),
  desiredTags: z.array(z.string()).max(10).optional(),
  avoidTags: z.array(z.string()).max(10).optional(),
  boostKeywords: z.array(z.string()).max(20).optional(),
  referenceTitle: z.string().nullable().optional(),
  requireTasteMatch: z.boolean().optional(),
  searchKeywords: z.string().nullable().optional(),
});

export type QueryOverrides = z.infer<typeof QueryOverridesSchema>;

interface ArchetypeRule {
  pattern: RegExp;
  desiredTags: string[];
  avoidTags?: string[];
  boostKeywords: string[];
}

const REFERENCE_ARCHETYPES: ArchetypeRule[] = [
  {
    pattern: /\b(genshin(?:\s+impact)?|wuthering\s+waves|tower\s+of\s+fantasy|honkai\s+impact)\b/i,
    desiredTags: [
      "open world",
      "exploration",
      "action",
      "rpg",
      "action rpg",
      "anime",
      "fantasy",
    ],
    avoidTags: [
      "first-person shooter",
      "deckbuilder",
      "board game",
      "sports",
      "racing",
    ],
    boostKeywords: [
      "open world",
      "action",
      "rpg",
      "role-playing",
      "anime",
      "fantasy",
      "immortals fenyx",
      "xenoblade",
      "breath of the wild",
      "tears of the kingdom",
      "ys viii",
      "ys ix",
      "ys x",
      "ys origin",
      "ni no kuni",
      "atelier",
      "trials of mana",
      "tales of",
      "nier",
      "astral chain",
      "legends: arceus",
    ],
  },
  {
    pattern: /\b(honkai(?:\s+star\s+rail)?|star\s+rail)\b/i,
    desiredTags: ["turn-based", "rpg", "sci-fi", "anime", "visual novel"],
    avoidTags: ["first-person shooter", "sports", "racing"],
    boostKeywords: [
      "turn-based",
      "rpg",
      "role-playing",
      "persona",
      "xenoblade",
      "octopath",
      "dragon quest",
      "atelier",
      "tales of",
      "anime",
    ],
  },
  {
    pattern: /\b(zelda|botw|totk|breath\s+of\s+the\s+wild|tears\s+of\s+the\s+kingdom)\b/i,
    desiredTags: ["open world", "exploration", "adventure", "puzzle", "action"],
    avoidTags: ["first-person shooter", "deckbuilder", "sports"],
    boostKeywords: [
      "open world",
      "exploration",
      "immortals fenyx",
      "okami",
      "xenoblade",
      "tunic",
      "oceanhorn",
    ],
  },
  {
    pattern: /\b(hollow\s+knight|silksong)\b/i,
    desiredTags: ["metroidvania", "exploration", "platformer", "action"],
    avoidTags: ["sports", "racing", "board game"],
    boostKeywords: [
      "metroidvania",
      "ori and the",
      "metroid",
      "ender lilies",
      "blasphemous",
      "dead cells",
      "nine sols",
    ],
  },
  {
    pattern: /\b(dark\s+souls|elden\s+ring|bloodborne|sekiro|souls[\s-]*like)\b/i,
    desiredTags: ["parry combat", "action", "rpg", "exploration"],
    avoidTags: ["cozy", "farming", "board game", "sports"],
    boostKeywords: [
      "dark souls",
      "blasphemous",
      "ender lilies",
      "ashen",
      "mortal shell",
      "salt and sanctuary",
      "hollow knight",
    ],
  },
  {
    pattern: /\b(stardew(?:\s+valley)?|animal\s+crossing|acnh|harvest\s+moon|story\s+of\s+seasons|the\s+sims)\b/i,
    desiredTags: ["cozy", "farming", "crafting", "simulation"],
    avoidTags: ["first-person shooter", "horror"],
    boostKeywords: [
      "stardew",
      "story of seasons",
      "rune factory",
      "animal crossing",
      "spiritfarer",
      "dreamlight",
      "cozy",
    ],
  },
  {
    pattern: /\b(persona|p5r|p4g|p3p|metaphor|shin\s+megami|smtv)\b/i,
    desiredTags: ["rpg", "turn-based", "visual novel", "anime"],
    avoidTags: ["first-person shooter", "sports", "racing"],
    boostKeywords: [
      "persona 5",
      "persona 4",
      "persona 3",
      "shin megami",
      "tokyo mirage",
      "fire emblem",
      "dragon quest",
      "octopath",
      "trails of",
    ],
  },
  {
    pattern: /\b(hades|dead\s+cells|binding\s+of\s+isaac|vampire\s+survivors|enter\s+the\s+gungeon)\b/i,
    desiredTags: ["roguelike", "action", "indie"],
    boostKeywords: ["roguelike", "roguelite", "transistor", "bastion", "dead cells", "slay the spire"],
  },
  {
    pattern: /\b(slay\s+the\s+spire|balatro|hearthstone|inscryption)\b/i,
    desiredTags: ["deckbuilder", "roguelike", "strategy"],
    boostKeywords: ["deckbuilder", "card", "roguelike", "monster train", "griftlands"],
  },
  {
    pattern: /\b(fire\s+emblem|fe3h|xcom|triangle\s+strategy|final\s+fantasy\s+tactics)\b/i,
    desiredTags: ["tactics", "turn-based", "strategy", "rpg"],
    boostKeywords: ["tactics", "tactical", "fire emblem", "unicorn overlord", "disgaea", "mario + rabbids"],
  },
  {
    pattern: /\b(minecraft|terraria|palworld|valheim)\b/i,
    desiredTags: ["sandbox", "crafting", "survival", "exploration"],
    boostKeywords: ["sandbox", "crafting", "survival", "dragon quest builders", "subnautica", "no man's sky"],
  },
  {
    pattern: /\b(skyrim|witcher|cyberpunk|fallout|baldurs?\s+gate)\b/i,
    desiredTags: ["open world", "rpg", "exploration", "action rpg"],
    boostKeywords: ["open world", "skyrim", "witcher", "kingdoms of amalur", "dragon's dogma", "outer worlds"],
  },
  {
    pattern: /\b(valorant|overwatch|apex(?:\s+legends)?|call\s+of\s+duty|halo|counter[\s-]*strike)\b/i,
    desiredTags: ["first-person shooter", "shooter", "multiplayer", "action"],
    boostKeywords: ["shooter", "first-person", "splatoon", "doom", "borderlands", "overwatch"],
  },
  {
    pattern: /\b(celeste|super\s+mario|smo|sonic)\b/i,
    desiredTags: ["platformer", "adventure"],
    boostKeywords: ["platformer", "mario", "celeste", "hat in time", "donkey kong", "kirby"],
  },
];

const REFERENCE_FILLER_REGEX =
  /^(?:i\s+(?:just\s+)?want(?:\s+to\s+play)?|want\s+to\s+play|looking\s+for|recommend(?:\s+me)?|suggest(?:\s+me)?|find(?:\s+me)?|play|some|any|good|best|cool|fun|switch|nintendo|a|an|the|something|games?|titles?)\s+/i;

const TRAILING_CONSTRAINT_REGEX =
  /(?:\s+(?:under|below|<|less than|max)\s*(?:\$|\d)|\s+(?:with|without)\s+(?:english|demo|co-?op|multiplayer|physical|digital)|\s+(?:not|no|besides|other than|beyond|except|instead of)\s+(?:zelda|mario|nintendo|pokemon|xenoblade|turn[- ]?based|roguelike|gacha|horror|shooter|cozy)|\s+for\s+switch\b).*$/i;

function cleanExtractedReference(raw: string): string | null {
  let text = raw
    .replace(TRAILING_CONSTRAINT_REGEX, "")
    .replace(/[^\p{L}\p{N}:'&\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (let i = 0; i < 6; i++) {
    const next = text.replace(REFERENCE_FILLER_REGEX, "").trim();
    if (next === text) break;
    text = next;
  }

  text = text.replace(/\s+(?:games?|titles?|style|vibes?)$/i, "").trim();
  if (text.length < 2 || /^(?:rogue|rpg|action|cozy|indie|chill)$/i.test(text)) {
    return null;
  }
  return text.slice(0, 60);
}

function extractReferenceTitle(lowerPrompt: string): string | null {
  // Suffix patterns: "i want to play genshin like games", "zelda-like game"
  const suffixMatch = lowerPrompt.match(
    /^(.+?)(?:[-\s]+like)\s*(?:games?|titles?|rpgs?|adventures?|ones?)?(?:\s+(?:under|below|with|without|not|no|please).*)?$/i
  );
  if (suffixMatch?.[1] && !/\brogue$/i.test(suffixMatch[1].trim())) {
    const cleaned = cleanExtractedReference(suffixMatch[1]);
    if (cleaned) return cleaned;
  }

  // Prefix patterns: "games like hollow knight", "similar to persona 5", "alternatives to botw"
  const prefixMatch = lowerPrompt.match(
    /\b(?:similar\s+to|alternatives?\s+to|instead\s+of|inspired\s+by|like)\s+(.+)$/i
  );
  if (prefixMatch?.[1]) {
    const cleaned = cleanExtractedReference(prefixMatch[1]);
    if (cleaned) return cleaned;
  }

  return null;
}

export function fallbackPlanQuery(prompt: string): QueryOverrides {
  const lower = prompt.toLowerCase();
  const desiredSet = new Set<string>();
  const avoidSet = new Set<string>();
  const boostSet = new Set<string>();

  const overrides: QueryOverrides = {
    desiredTags: [],
    avoidTags: [],
    boostKeywords: [],
  };

  const hoursMatch = lower.match(
    /(?:under|below|<|less than|max)\s*(\d+)\s*(?:h|hr|hrs|hours)/
  );
  if (hoursMatch) overrides.maxHours = Number(hoursMatch[1]);

  const priceMatch = lower.match(
    /(?:under|below|<|less than|max)\s*(?:\$\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:\$|usd|dollars?|bucks))/
  );
  if (priceMatch) {
    const rawVal = priceMatch[1] ?? priceMatch[2];
    if (rawVal) overrides.maxPriceUsd = Number(rawVal);
  }

  if (/\benglish\b/.test(lower)) {
    overrides.requireEnglish = true;
  }

  if (
    /\b(not|no|besides|other than|beyond|except|instead of)\s+(zelda|mario|nintendo|pokemon|xenoblade)\b/.test(
      lower
    )
  ) {
    overrides.excludeSameFranchise = true;
  }

  if (/(hidden gem|underrated|overlooked|lesser known|niche)/.test(lower)) {
    overrides.boostHiddenGems = true;
  }

  const refTitle = extractReferenceTitle(lower);
  if (refTitle) {
    overrides.referenceTitle = refTitle;
  }

  const tagMap: Array<[RegExp, string]> = [
    [/\bopen[\s-]*world\b/, "open world"],
    [/\bexplor/, "exploration"],
    [/\b(?:cozy|wholesome|chill|relax(?:ing)?|camper\s*van)\b/, "cozy"],
    [/\bfarm/, "farming"],
    [/\b(?:rhythm|music)\b/, "rhythm"],
    [/\bmetroidvania/, "metroidvania"],
    [/\brogueli(?:ke|te)/, "roguelike"],
    [/\bdeckbuild|\bcard\b/, "deckbuilder"],
    [/\bsurvival/, "survival"],
    [/\bcraft/, "crafting"],
    [/\bturn[\s-]*based/, "turn-based"],
    [/\b(?:tactical|tactics|strategy)\b/, "tactics"],
    [/\b(?:action[\s-]*rpg|jrpg)\b/, "action rpg"],
    [/\banime\b/, "anime"],
    [/\bfantasy\b/, "fantasy"],
    [/\bsci[\s-]*fi\b/, "sci-fi"],
    [/\bhorror\b/, "horror"],
    [/\bpuzzle\b/, "puzzle"],
    [/\b(?:co-op|multiplayer)\b/, "co-op"],
    [/\bsandbox\b/, "sandbox"],
    [/\b(?:shooter|fps)\b/, "shooter"],
    [/\baction\b/, "action"],
    [/\badventure\b/, "adventure"],
    [/\b(?:rpg|role[\s-]*playing)\b/, "rpg"],
    [/\bplatformer/, "platformer"],
    [/\b(?:story\s*rich|narrative|visual\s*novel)\b/, "visual novel"],
    [/\bpixel/, "pixel art"],
  ];

  for (const [rx, label] of tagMap) {
    if (!rx.test(lower)) continue;
    const avoidRx = new RegExp(`(?:no|not|avoid|without|hate)\\s+${rx.source}`);
    if (avoidRx.test(lower)) {
      avoidSet.add(label);
    } else {
      desiredSet.add(label);
    }
  }

  // Match curated reference archetypes against extracted referenceTitle or advisory prompt
  const isAdv = isAdvisoryPrompt(prompt);
  if (refTitle || isAdv) {
    for (const arch of REFERENCE_ARCHETYPES) {
      if (
        (refTitle && arch.pattern.test(refTitle)) ||
        arch.pattern.test(lower)
      ) {
        for (const t of arch.desiredTags) desiredSet.add(t);
        for (const a of arch.avoidTags ?? []) {
          if (!desiredSet.has(a)) avoidSet.add(a);
        }
        for (const b of arch.boostKeywords) boostSet.add(b);
      }
    }
  }

  overrides.desiredTags = Array.from(desiredSet).slice(0, 10);
  overrides.avoidTags = Array.from(avoidSet).slice(0, 10);
  overrides.boostKeywords = Array.from(boostSet).slice(0, 20);

  const hasTasteSignals =
    overrides.desiredTags.length > 0 ||
    Boolean(overrides.referenceTitle) ||
    overrides.boostKeywords.length > 0;

  if (isAdv) {
    if (hasTasteSignals) {
      overrides.requireTasteMatch = true;
    } else {
      const stripped = cleanExtractedReference(prompt);
      if (stripped) overrides.searchKeywords = stripped;
    }
  }

  return QueryOverridesSchema.parse(overrides);
}

/**
 * Parses natural-language constraints locally using deterministic rules (0 tokens).
 */
export async function planQueryWithDeepSeek(prompt: string): Promise<{
  overrides: QueryOverrides;
  usedAi: boolean;
}> {
  const trimmed = prompt.trim();
  if (!trimmed) return { overrides: {}, usedAi: false };
  return { overrides: fallbackPlanQuery(trimmed), usedAi: false };
}
