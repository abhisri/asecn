/**
 * Deterministic Random Number Generator for ECN
 * Provides reproducible random number generation for evolutionary processes
 */

export class DeterministicRNG {
  private seed: number;
  private state: number;
  private callCount: number;

  constructor(seed: number = Date.now()) {
    this.seed = seed;
    this.state = seed;
    this.callCount = 0;
  }

  /**
   * Generate next random number in sequence
   * @returns {number} Random number between 0 and 1
   */
  next(): number {
    this.callCount++;
    
    // Use xorshift algorithm for good distribution and speed
    this.state ^= this.state << 13;
    this.state ^= this.state >> 17;
    this.state ^= this.state << 5;
    
    // Ensure positive 32-bit integer
    this.state = (this.state >>> 0) % 0x7FFFFFFF;
    
    // Normalize to 0-1 range
    return this.state / 0x7FFFFFFF;
  }

  /**
   * Generate random integer in range
   * @param {number} min - Minimum value (inclusive)
   * @param {number} max - Maximum value (exclusive)
   * @returns {number} Random integer
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min)) + min;
  }

  /**
   * Generate random float in range
   * @param {number} min - Minimum value
   * @param {number} max - Maximum value
   * @returns {number} Random float
   */
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  /**
   * Choose random element from array
   * @param {Array} array - Array to choose from
   * @returns {any} Random element
   */
  choice<T>(array: T[]): T {
    if (array.length === 0) {
      throw new Error('Cannot choose from empty array');
    }
    return array[this.nextInt(0, array.length)];
  }

  /**
   * Shuffle array deterministically
   * @param {Array} array - Array to shuffle
   * @returns {Array} Shuffled array (original not modified)
   */
  shuffle<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  /**
   * Generate random boolean with probability
   * @param {number} probability - Probability of true (0-1)
   * @returns {boolean} Random boolean
   */
  nextBoolean(probability: number = 0.5): boolean {
    return this.next() < probability;
  }

  /**
   * Generate random normal distribution
   * @param {number} mean - Mean of distribution
   * @param {number} stdDev - Standard deviation
   * @returns {number} Random number from normal distribution
   */
  nextNormal(mean: number = 0, stdDev: number = 1): number {
    // Box-Muller transform
    const u1 = this.next();
    const u2 = this.next();
    const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z0 * stdDev;
  }

  /**
   * Reset RNG to initial state
   */
  reset(): void {
    this.state = this.seed;
    this.callCount = 0;
  }

  /**
   * Set new seed and reset state
   * @param {number} newSeed - New seed value
   */
  setSeed(newSeed: number): void {
    this.seed = newSeed;
    this.reset();
  }

  /**
   * Get current RNG state
   * @returns {Object} Current state information
   */
  getState(): { seed: number; state: number; callCount: number } {
    return {
      seed: this.seed,
      state: this.state,
      callCount: this.callCount
    };
  }

  /**
   * Restore RNG state
   * @param {Object} state - State to restore
   */
  setState(state: { seed: number; state: number; callCount: number }): void {
    this.seed = state.seed;
    this.state = state.state;
    this.callCount = state.callCount;
  }

  /**
   * Create a new RNG instance with incremented seed
   * @returns {DeterministicRNG} New RNG instance
   */
  fork(): DeterministicRNG {
    return new DeterministicRNG(this.seed + this.callCount + 1);
  }

  /**
   * Generate deterministic hash from string
   * @param {string} input - Input string
   * @returns {number} Deterministic hash
   */
  static hashString(input: string): number {
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
      const char = input.charCodeAt(i);
      hash = ((hash << 5) - hash + char) & 0xFFFFFFFF;
    }
    return hash >>> 0; // Ensure positive
  }

  /**
   * Create RNG from string seed
   * @param {string} seedString - String seed
   * @returns {DeterministicRNG} New RNG instance
   */
  static fromString(seedString: string): DeterministicRNG {
    const seed = DeterministicRNG.hashString(seedString);
    return new DeterministicRNG(seed);
  }
}

// Global RNG instance for ECN system
export const globalRNG = new DeterministicRNG();

// Utility functions for common ECN operations
export const RNGUtils = {
  /**
   * Generate mutation probability based on contradiction pressure
   * @param {number} contradictionEntropy - Current contradiction entropy
   * @param {number} baseProbability - Base mutation probability
   * @returns {number} Adjusted mutation probability
   */
  getMutationProbability(contradictionEntropy: number, baseProbability: number = 0.1): number {
    // Higher contradiction entropy = higher mutation probability
    const adjusted = baseProbability * (1 + contradictionEntropy * 2);
    return Math.min(adjusted, 0.8); // Cap at 80%
  },

  /**
   * Generate fitness noise for evolutionary stability
   * @param {number} baseFitness - Base fitness value
   * @param {number} noiseLevel - Noise level (0-1)
   * @returns {number} Fitness with noise
   */
  addFitnessNoise(baseFitness: number, noiseLevel: number = 0.05): number {
    const noise = globalRNG.nextNormal(0, noiseLevel);
    return Math.max(0, Math.min(1, baseFitness + noise));
  },

  /**
   * Generate random primitive symbol
   * @param {number} length - Symbol length
   * @returns {string} Random symbol
   */
  generateRandomSymbol(length: number = 3): string {
    const symbols = 'ⅅΔ∧≈⇔∇⇶≅⊢⊣⊤⊥∀∃∈∉⊂⊃∪∩⊕⊗';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += globalRNG.choice(symbols.split(''));
    }
    return result;
  },

  /**
   * Generate random problem complexity
   * @param {number} baseComplexity - Base complexity
   * @returns {number} Random complexity
   */
  generateProblemComplexity(baseComplexity: number = 5): number {
    // Normal distribution around base complexity
    const complexity = globalRNG.nextNormal(baseComplexity, 2);
    return Math.max(1, Math.round(complexity));
  }
};

// For CommonJS compatibility
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DeterministicRNG, globalRNG, RNGUtils };
}
