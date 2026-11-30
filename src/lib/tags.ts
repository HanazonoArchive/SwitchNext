const NON_ENGLISH_TAG_SCRIPT_REGEX =
  /[^\u0020-\u007E\u00C0-\u024F\u2010-\u2027\u2122\u00AE\u00A9]/;

const RUSSIAN_TAG_TO_ENGLISH: Record<string, string> = {
  "для одного игрока": "Singleplayer",
  "инди": "Indie",
  "приключение": "Adventure",
  "экшен": "Action",
  "для нескольких игроков": "Multiplayer",
  "отличный саундтрек": "Great Soundtrack",
  "атмосфера": "Atmospheric",
  "глубокий сюжет": "Story Rich",
  "ролевая игра": "RPG",
  "стратегия": "Strategy",
  "казуальная игра": "Casual",
  "открытый мир": "Open World",
  "шутер": "Shooter",
  "симулятор": "Simulation",
  "от первого лица": "First-Person",
  "смешная": "Funny",
  "от третьего лица": "Third Person",
  "головоломка": "Puzzle",
  "насилие": "Violent",
  "сложная": "Difficult",
  "мясо": "Gore",
  "фэнтези": "Fantasy",
  "юмор": "Comedy",
  "научная фантастика": "Sci-Fi",
  "шедевр": "Masterpiece",
  "пиксельная графика": "Pixel Graphics",
  "бесплатная игра": "Free to Play",
  "исследование": "Exploration",
  "милая": "Cute",
  "классика": "Classic",
  "женщина-протагонист": "Female Protagonist",
  "тайна": "Mystery",
  "симулятор ходьбы": "Walking Simulator",
  "расслабляющая": "Relaxing",
  "3d-платформер": "3D Platformer",
  "выживание": "Survival",
  "платформер": "Platformer",
  "космос": "Space",
  "рогалик": "Roguelike",
  "паркур": "Parkour",
  "песочница": "Sandbox",
  "для всей семьи": "Family Friendly",
  "война": "War",
  "アクション": "Action",
  "アドベンチャー": "Adventure",
  "ロールプレイング": "Role-Playing",
  "シミュレーション": "Simulation",
  "ストラテジー": "Strategy",
  "パズル": "Puzzle",
  "アーケード": "Arcade",
  "シューティング": "Shooter",
  "レーシング": "Racing",
  "スポーツ": "Sports",
  "格闘": "Fighting",
  "音楽": "Music",
  "パーティー": "Party",
  "パーティ": "Party",
  "テーブル": "Board Game",
  "トレーニング": "Education",
  "学習": "Education",
  "ホラー": "Horror",
  "インディー": "Indie",
  "ドット絵": "Pixel Graphics",
};

/**
 * Translates known localized (e.g., Russian RAWG) tags to English, drops any
 * remaining non-English script tags, and deduplicates case-insensitively.
 */
export function sanitizeEnglishTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const mapped = RUSSIAN_TAG_TO_ENGLISH[trimmed.toLowerCase()];
    const candidate = mapped ?? trimmed;
    if (NON_ENGLISH_TAG_SCRIPT_REGEX.test(candidate)) {
      continue;
    }

    const dedupeKey = candidate.toLowerCase().replace(/-/g, " ");
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      out.push(candidate);
    }
  }

  return out;
}

export function isEnglishTag(tag: string): boolean {
  const trimmed = tag.trim();
  return Boolean(trimmed) && !NON_ENGLISH_TAG_SCRIPT_REGEX.test(trimmed);
}
