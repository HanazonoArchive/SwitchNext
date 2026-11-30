export interface PlayMoodPreset {
  id: string;
  label: string;
  hint: string;
  vibes: string[];
}

export const PLAY_MOOD_PRESETS: PlayMoodPreset[] = [
  {
    id: "cozy",
    label: "Cozy & Low Stress",
    hint: "Relaxed pacing, farming & crafting",
    vibes: ["cozy", "farming"],
  },
  {
    id: "roguelike",
    label: "Quick Roguelike Runs",
    hint: "High replayability, crisp loop",
    vibes: ["roguelike", "deckbuilder"],
  },
  {
    id: "tactics",
    label: "Tactical & Turn-Based",
    hint: "Strategy, grid & party planning",
    vibes: ["tactics", "turn-based"],
  },
  {
    id: "exploration",
    label: "Open World & Exploration",
    hint: "Big worlds & freedom to roam",
    vibes: ["open world", "exploration"],
  },
  {
    id: "metroidvania",
    label: "Metroidvania & Action",
    hint: "Tight movement & boss fights",
    vibes: ["metroidvania", "platformer"],
  },
  {
    id: "story",
    label: "Story & Mystery",
    hint: "Narrative arcs, puzzles & twists",
    vibes: ["visual novel", "puzzle"],
  },
  {
    id: "coop",
    label: "Couch Co-op Fun",
    hint: "Play together in the same room",
    vibes: ["co-op", "arcade"],
  },
];
