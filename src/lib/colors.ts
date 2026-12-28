import { PAL } from '../data/bench';
import type { Theme } from '../types';

/** Model line/dot color: oklch(L 0.15 hue), L 0.6 light / 0.75 dark. */
export function modelColor(id: string, theme: Theme): string {
  const hue = (PAL[id] ?? [0, 0])[0];
  return `oklch(${theme === 'dark' ? 0.75 : 0.6} 0.15 ${hue})`;
}

/** Backend & T3 Code provider dot colors shared by badges, chains, and tables. */
export const BACKEND_DOT: Record<string, string> = {
  claude: 'oklch(0.62 0.14 45)',
  claudeAgent: 'oklch(0.62 0.14 45)',
  codex: 'oklch(0.58 0.14 255)',
  composer: 'oklch(0.6 0.13 160)',
  cursor: 'oklch(0.6 0.13 160)',
  opencode: 'oklch(0.57 0.14 315)',
  fx: 'oklch(0.62 0.16 145)',
  minimax: 'oklch(0.66 0.13 95)',
  kimi: 'oklch(0.6 0.12 335)',
  'antigravity-cli': 'oklch(0.62 0.17 195)',
  'gemini-neon': 'oklch(0.64 0.15 225)',
};
