import { describe, expect, it } from 'vitest';
import {
  ACTIVE_TOOLS,
  CATEGORIES,
  TOOLS,
  WAVE_1_TOOLS,
  WAVE_2_TOOLS,
  WAVE_3_TOOLS,
  WAVE_4_TOOLS,
} from '@shared/catalog';
import {
  ALL_EXECUTORS,
  WAVE_1_EXECUTORS,
  WAVE_2_EXECUTORS,
  WAVE_3_EXECUTORS,
  WAVE_4_EXECUTORS,
} from '@main/tools/registry';

describe('Catalog & Full 70/70 Registry integrity', () => {
  it('declares all 7 categories and exactly 70 unique numbered tools', () => {
    expect(CATEGORIES).toHaveLength(7);
    expect(TOOLS).toHaveLength(70);

    const numbers = TOOLS.map((t) => t.number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 70 }, (_, i) => i + 1));

    const ids = new Set(TOOLS.map((t) => t.id));
    expect(ids.size).toBe(70);
  });

  it('registers real executors for ALL 70 tools across Waves 1-4 (70/70 active)', () => {
    expect(WAVE_1_TOOLS).toHaveLength(34);
    expect(WAVE_2_TOOLS).toHaveLength(21);
    expect(WAVE_3_TOOLS).toHaveLength(7);
    expect(WAVE_4_TOOLS).toHaveLength(8);
    expect(ACTIVE_TOOLS).toHaveLength(70);

    expect(Object.keys(WAVE_1_EXECUTORS)).toHaveLength(34);
    expect(Object.keys(WAVE_2_EXECUTORS)).toHaveLength(21);
    expect(Object.keys(WAVE_3_EXECUTORS)).toHaveLength(7);
    expect(Object.keys(WAVE_4_EXECUTORS)).toHaveLength(8);
    expect(Object.keys(ALL_EXECUTORS)).toHaveLength(70);

    for (const tool of TOOLS) {
      expect(tool.available).toBe(true);
      expect(typeof ALL_EXECUTORS[tool.id]).toBe('function');
    }
  });
});
