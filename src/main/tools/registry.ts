import type { ToolExecutor } from '../job-runner';
import { aiExecutors } from './ai';
import { documentExecutors } from './documents';
import { downloaderExecutors } from './downloads';
import { formatExecutors } from './formats';
import { imageExecutors } from './images';
import { mediaExecutors } from './media';
import { pdfExecutors } from './pdf';
import { utilityExecutors } from './utilities';

export const WAVE_1_EXECUTORS: Record<string, ToolExecutor> = {
  ...utilityExecutors,
  ...imageExecutors,
  ...pdfExecutors,
  ...formatExecutors,
};

export const WAVE_2_EXECUTORS: Record<string, ToolExecutor> = {
  ...mediaExecutors,
  ...downloaderExecutors,
};

export const WAVE_3_EXECUTORS: Record<string, ToolExecutor> = {
  ...documentExecutors,
};

export const WAVE_4_EXECUTORS: Record<string, ToolExecutor> = {
  ...aiExecutors,
};

export const ALL_EXECUTORS: Record<string, ToolExecutor> = {
  ...WAVE_1_EXECUTORS,
  ...WAVE_2_EXECUTORS,
  ...WAVE_3_EXECUTORS,
  ...WAVE_4_EXECUTORS,
};
