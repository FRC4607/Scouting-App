// Chance for the tests: numbers that look random and are the same in every run.

export interface Dice {
  below(n: number): number;
  chance(percent: number): boolean;
  pick<T>(list: readonly T[]): T;
}

/** Random numbers that are the same every time for the same seed. */
export function dice(seed: number): Dice {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, chance: percent => next() * 100 < percent, pick: list => list[below(list.length)]! };
}
