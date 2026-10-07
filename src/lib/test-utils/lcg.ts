// =============================================================================
// Test utility — deterministic PRNG for property-based/fuzz tests
// Linear congruential generator (Numerical Recipes constants). Seeded and
// 100% reproductible : même seed -> mêmes tirages, aucun flake possible.
// Usage : `const rng = makeLcg(42); rng()` renvoie un float dans [0, 1).
// =============================================================================

export function makeLcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** Float uniforme dans [min, max). */
export function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** Entier uniforme dans [min, max] (inclusif). */
export function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(randRange(rng, min, max + 1));
}

/**
 * Pioche une valeur "spéciale" (NaN/Infinity/-Infinity/0/-0/négatif) avec une
 * probabilité `specialProb`, sinon une valeur normale dans [min, max) — pour
 * les tests d'invariant "ne doit jamais produire NaN même sur une entrée
 * invalide".
 */
export function randMaybeSpecial(
  rng: () => number,
  min: number,
  max: number,
  specialProb = 0.3
): number {
  if (rng() < specialProb) {
    const specials = [NaN, Infinity, -Infinity, 0, -0, -1, -1e9];
    return specials[Math.floor(rng() * specials.length)] ?? NaN;
  }
  return randRange(rng, min, max);
}
