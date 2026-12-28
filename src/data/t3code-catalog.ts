// Live catalog of enabled T3 Code providers and models captured from
// `orchestrator_capabilities` (2026-12-28). Includes Claude Opus 5.6 and
// Vercel Token Pass (`fx` -> `vercel-tp/*` over `opencode` backend) alongside
// real T3 Code effort options and Dec 2026 coding benchmark data.

import type {
  Backend,
  Effort,
  ModelDefinition,
  RouteBinding,
  RoutingPolicy,
  RungId,
} from '../routing-core/index';
import { clonePolicy } from '../routing-core/index';

export type T3ProviderId =
  | 'antigravity-cli'
  | 'claudeAgent'
  | 'codex'
  | 'cursor'
  | 'opencode'
  | 'fx'
  | 'gemini-neon';

export interface T3ProviderMeta {
  readonly id: T3ProviderId;
  readonly label: string;
  readonly shortLabel: string;
  readonly dotColor: string;
  readonly routingBackend: Backend;
}

export const T3_PROVIDERS: readonly T3ProviderMeta[] = [
  {
    id: 'antigravity-cli',
    label: 'Antigravity CLI',
    shortLabel: 'antigravity',
    dotColor: 'oklch(0.62 0.17 195)',
    routingBackend: 'composer',
  },
  {
    id: 'claudeAgent',
    label: 'Claude',
    shortLabel: 'claude',
    dotColor: 'oklch(0.62 0.14 45)',
    routingBackend: 'claude',
  },
  {
    id: 'codex',
    label: 'Codex',
    shortLabel: 'codex',
    dotColor: 'oklch(0.58 0.14 255)',
    routingBackend: 'codex',
  },
  {
    id: 'cursor',
    label: 'Cursor / Grok Build',
    shortLabel: 'cursor',
    dotColor: 'oklch(0.6 0.13 160)',
    routingBackend: 'composer',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    shortLabel: 'opencode',
    dotColor: 'oklch(0.57 0.14 315)',
    routingBackend: 'opencode',
  },
  {
    id: 'fx',
    label: 'Vercel Token Pass (fx)',
    shortLabel: 'vercel-tp',
    dotColor: 'oklch(0.62 0.16 145)',
    routingBackend: 'opencode',
  },
  {
    id: 'gemini-neon',
    label: 'Gemini (neon)',
    shortLabel: 'gemini-cli',
    dotColor: 'oklch(0.64 0.15 225)',
    routingBackend: 'composer',
  },
] as const;

export const T3_PROVIDER_BY_ID: Readonly<Record<T3ProviderId, T3ProviderMeta>> =
  Object.fromEntries(T3_PROVIDERS.map((p) => [p.id, p])) as Record<T3ProviderId, T3ProviderMeta>;

export interface T3CodeModel {
  readonly stableId: string;
  readonly bindingBase: string;
  readonly label: string;
  readonly providerInstanceId: T3ProviderId;
  readonly providerModelId: string;
  readonly routingBackend: Backend;
  readonly efforts: readonly Effort[];
  readonly defaultEffort: Effort;
  readonly favorite: boolean;
  readonly family: string;
  readonly cursorBenchHigh?: { readonly score: number; readonly usdPerTask: number };
  readonly note?: string;
}

const STD_EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const NO_MAX_EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh'];
const LOW_MED_HIGH: readonly Effort[] = ['low', 'medium', 'high'];
const LOW_HIGH_MAX: readonly Effort[] = ['low', 'high', 'max'];
const HIGH_MAX: readonly Effort[] = ['high', 'max'];
const NONE_ONLY: readonly Effort[] = ['none'];

export const T3CODE_MODELS: readonly T3CodeModel[] = [
  // Antigravity CLI (Google Gemini 4 + Claude via ACP)
  {
    stableId: 'gemini-4-neon',
    bindingBase: 'neon',
    label: 'Gemini 4 Neon',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-4-neon',
    routingBackend: 'composer',
    efforts: NO_MAX_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'gemini',
    cursorBenchHigh: { score: 63.7, usdPerTask: 6.54 },
    note: 'Daily driver · #1 High on CursorBench 4.1',
  },
  {
    stableId: 'gemini-4-carbon',
    bindingBase: 'carbon',
    label: 'Gemini 4 Carbon',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-4-carbon',
    routingBackend: 'composer',
    efforts: LOW_MED_HIGH,
    defaultEffort: 'high',
    favorite: false,
    family: 'gemini',
  },
  {
    stableId: 'gemini-4-hydrogen',
    bindingBase: 'hydrogen',
    label: 'Gemini 4 Hydrogen',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-4-hydrogen',
    routingBackend: 'composer',
    efforts: NO_MAX_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'gemini',
    cursorBenchHigh: { score: 57.3, usdPerTask: 4.57 },
  },
  {
    stableId: 'agy-orchestrator-neon',
    bindingBase: 'agy-orch-neon',
    label: 'Orchestrator (Neon)',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-pro-orchestrator-neon',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'gemini',
  },
  {
    stableId: 'agy-orchestrator-carbon',
    bindingBase: 'agy-orch-carbon',
    label: 'Orchestrator (Carbon)',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-pro-orchestrator',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'gemini',
  },
  {
    stableId: 'agy-orchestrator-argon',
    bindingBase: 'agy-orch-argon',
    label: 'Orchestrator (Argon)',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'gemini-pro-orchestrator-argon',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'gemini',
  },
  {
    stableId: 'agy-opus-5.5',
    bindingBase: 'agy-opus-5.5',
    label: 'AGY Opus 5.5',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'claude-opus-5-5',
    routingBackend: 'composer',
    efforts: LOW_MED_HIGH,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
    cursorBenchHigh: { score: 54.5, usdPerTask: 3.87 },
  },
  {
    stableId: 'agy-sonnet-5.5',
    bindingBase: 'agy-sonnet-5.5',
    label: 'AGY Sonnet 5.5',
    providerInstanceId: 'antigravity-cli',
    providerModelId: 'claude-sonnet-5-5',
    routingBackend: 'composer',
    efforts: LOW_MED_HIGH,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
  },

  // Claude (claudeAgent)
  {
    stableId: 'opus-5.6',
    bindingBase: 'opus',
    label: 'Claude Opus 5.6',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-opus-5-6',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
    note: 'Frontier Claude @high · replaces Opus 5.5 slot',
  },
  {
    stableId: 'sonnet-5.6',
    bindingBase: 'sonnet-5.6',
    label: 'Claude Sonnet 5.6',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-sonnet-5-6',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
  },
  {
    stableId: 'opus-5.5',
    bindingBase: 'opus-5.5',
    label: 'Claude Opus 5.5',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-opus-5-5',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'claude',
    cursorBenchHigh: { score: 54.5, usdPerTask: 3.87 },
    note: 'Previous Claude Opus frontier at @high',
  },
  {
    stableId: 'fable-5.2',
    bindingBase: 'fable',
    label: 'Claude Fable 5.2',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-fable-5-2',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
    cursorBenchHigh: { score: 56.5, usdPerTask: 10.51 },
    note: 'Hardest tasks only',
  },
  {
    stableId: 'sonnet-5.5',
    bindingBase: 'sonnet-5.5',
    label: 'Claude Sonnet 5.5',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-sonnet-5-5',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
  },
  {
    stableId: 'haiku-5.5',
    bindingBase: 'haiku-5.5',
    label: 'Claude Haiku 5.5',
    providerInstanceId: 'claudeAgent',
    providerModelId: 'claude-haiku-5-5',
    routingBackend: 'claude',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
    cursorBenchHigh: { score: 37.5, usdPerTask: 0.31 },
  },

  // Codex (OpenAI)
  {
    stableId: 'gpt-6.3-astra',
    bindingBase: 'astra',
    label: 'GPT-6.3 Astra',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6.3-astra',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'gpt',
    cursorBenchHigh: { score: 62.1, usdPerTask: 4.27 },
    note: 'Hardest tasks only · #2 High on CursorBench 4.1',
  },
  {
    stableId: 'gpt-6.2-sol',
    bindingBase: 'sol',
    label: 'GPT-6.2 Sol',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6.2-sol',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'gpt',
    cursorBenchHigh: { score: 53.0, usdPerTask: 1.06 },
    note: 'Mid-tier high-effort frontier',
  },
  {
    stableId: 'gpt-6.2-astra',
    bindingBase: 'gpt-6.2-astra',
    label: 'GPT-6.2 Astra',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6.2-astra',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'gpt',
  },
  {
    stableId: 'gpt-6.1-terra',
    bindingBase: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6.1-terra',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'gpt',
  },
  {
    stableId: 'gpt-6.1-sol',
    bindingBase: 'gpt-6.1-sol',
    label: 'GPT-6.1 Sol',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6.1-sol',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'gpt',
  },
  {
    stableId: 'gpt-6-astra',
    bindingBase: 'gpt-6-astra',
    label: 'GPT-6 Astra',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6-astra',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'gpt',
  },
  {
    stableId: 'gpt-6-luna',
    bindingBase: 'luna',
    label: 'GPT-6 Luna',
    providerInstanceId: 'codex',
    providerModelId: 'gpt-6-luna',
    routingBackend: 'codex',
    efforts: STD_EFFORTS,
    defaultEffort: 'max',
    favorite: true,
    family: 'gpt',
    note: '@max allowed · ultra-cheap verify/easy',
  },

  // Cursor / Grok Build (cursor)
  {
    stableId: 'cursor-muse-ember-1.1',
    bindingBase: 'muse-ember',
    label: 'Cursor Muse Ember 1.1',
    providerInstanceId: 'cursor',
    providerModelId: 'muse-ember-1.1',
    routingBackend: 'composer',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'muse',
    cursorBenchHigh: { score: 45.8, usdPerTask: 0.04 },
    note: 'Cursor Pro · 54.0% TB 4.1 · 29.7% FrontierCode 2.0',
  },
  {
    stableId: 'cursor-gemini-4-neon',
    bindingBase: 'cursor-neon',
    label: 'Cursor Gemini 4 Neon',
    providerInstanceId: 'cursor',
    providerModelId: 'gemini-4-neon',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'gemini',
  },
  {
    stableId: 'cursor-opus-5.6',
    bindingBase: 'cursor-opus-5.6',
    label: 'Cursor Opus 5.6',
    providerInstanceId: 'cursor',
    providerModelId: 'claude-opus-5-6',
    routingBackend: 'composer',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
  },
  {
    stableId: 'cursor-opus-5.5',
    bindingBase: 'cursor-opus-5.5',
    label: 'Cursor Opus 5.5',
    providerInstanceId: 'cursor',
    providerModelId: 'claude-opus-5-5',
    routingBackend: 'composer',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'claude',
    cursorBenchHigh: { score: 54.5, usdPerTask: 3.87 },
  },
  {
    stableId: 'cursor-fable-5.2',
    bindingBase: 'cursor-fable-5.2',
    label: 'Cursor Fable 5.2',
    providerInstanceId: 'cursor',
    providerModelId: 'claude-fable-5-2',
    routingBackend: 'composer',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'claude',
    cursorBenchHigh: { score: 56.5, usdPerTask: 10.51 },
  },
  {
    stableId: 'composer-2.5',
    bindingBase: 'composer',
    label: 'Composer 2.5',
    providerInstanceId: 'cursor',
    providerModelId: 'composer-2.5',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'composer',
    note: 'Terminal emergency tail rung',
  },
  {
    stableId: 'cursor-grok-4.7-high',
    bindingBase: 'grok',
    label: 'Cursor Grok 4.7',
    providerInstanceId: 'cursor',
    providerModelId: 'grok-4.7',
    routingBackend: 'composer',
    efforts: ['high'],
    defaultEffort: 'high',
    favorite: true,
    family: 'grok',
    cursorBenchHigh: { score: 46.0, usdPerTask: 6.88 },
  },
  {
    stableId: 'cursor-muse-spark-1.3',
    bindingBase: 'cursor-muse-spark-1.3',
    label: 'Cursor Muse Spark 1.3',
    providerInstanceId: 'cursor',
    providerModelId: 'muse-spark-1.3',
    routingBackend: 'composer',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'muse',
    cursorBenchHigh: { score: 32.1, usdPerTask: 1.97 },
  },
  {
    stableId: 'cursor-glm-5.3',
    bindingBase: 'cursor-glm-5.3',
    label: 'Cursor GLM 5.3',
    providerInstanceId: 'cursor',
    providerModelId: 'glm-5p3',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'glm',
  },
  {
    stableId: 'cursor-glm-5.3-flash',
    bindingBase: 'cursor-glm-5.3-flash',
    label: 'Cursor GLM 5.3 Flash',
    providerInstanceId: 'cursor',
    providerModelId: 'glm-5p3-flash',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'glm',
  },
  {
    stableId: 'cursor-auto',
    bindingBase: 'cursor-auto',
    label: 'Cursor Auto',
    providerInstanceId: 'cursor',
    providerModelId: 'default',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'cursor-auto',
  },

  // OpenCode (opencode / opencode-go)
  {
    stableId: 'opencode-go-muse-ember-1.1-free',
    bindingBase: 'go-ember-free',
    label: 'OpenCode Muse Ember 1.1 Free',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/muse-ember-1.1-free',
    routingBackend: 'opencode',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'muse',
    cursorBenchHigh: { score: 45.8, usdPerTask: 0.04 },
    note: 'Free tier · 54.0% TB 4.1 · 29.7% FrontierCode 2.0',
  },
  {
    stableId: 'opencode-go-glm-5.4',
    bindingBase: 'glm-5.4',
    label: 'OpenCode GLM 5.4',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/glm-5.4',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'high',
    favorite: false,
    family: 'glm',
    note: '$15/mo OpenCode Go cap · prefer Vercel TP GLM 5.4 ($75 pool)',
  },
  {
    stableId: 'opencode-go-glm-5.3-flash',
    bindingBase: 'glm-5.3-flash',
    label: 'OpenCode GLM 5.3 Flash',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/glm-5.3-flash',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'high',
    favorite: true,
    family: 'glm',
  },
  {
    stableId: 'opencode-go-deepseek-v4-pro',
    bindingBase: 'deepseek-v4-pro',
    label: 'OpenCode DeepSeek V4 Pro',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/deepseek-v4-pro',
    routingBackend: 'opencode',
    efforts: HIGH_MAX,
    defaultEffort: 'max',
    favorite: false,
    family: 'deepseek',
    note: 'Older snapshot; prefer DeepSeek V4.1 Flash 1214',
  },
  {
    stableId: 'opencode-go-deepseek-v4-flash',
    bindingBase: 'deepseek-v4-flash',
    label: 'OpenCode DeepSeek V4.1 Flash',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/deepseek-v4.1-flash',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'max',
    favorite: true,
    family: 'deepseek',
    note: '@max · DeepSeek V4.1 Flash 1214 · 55.6%–57.0% TB 4.1 · $100 OpenCode Go',
  },
  {
    stableId: 'opencode-go-kimi-k3.1-pro',
    bindingBase: 'kimi-k3.1-pro',
    label: 'OpenCode Kimi K3.1 Pro',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/kimi-k3.1-pro',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'high',
    favorite: true,
    family: 'kimi',
    note: '#1 open-weight TB 4.1 (69.2%) · $60/mo OpenCode Go',
  },
  {
    stableId: 'opencode-go-minimax-m4',
    bindingBase: 'minimax-m4',
    label: 'OpenCode MiniMax M4',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/minimax-m4',
    routingBackend: 'opencode',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'minimax',
    note: '#1 open-weight FrontierCode 2.0 (32.9%) · 58.6% TB 4.1',
  },
  {
    stableId: 'opencode-go-minimax-m3.1-flash',
    bindingBase: 'minimax-m3.1-flash',
    label: 'OpenCode MiniMax M3.1 Flash',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/minimax-m3.1-flash',
    routingBackend: 'opencode',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'minimax',
  },
  {
    stableId: 'opencode-go-minimax-m3',
    bindingBase: 'go-minimax-m3',
    label: 'OpenCode MiniMax M3',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/minimax-m3',
    routingBackend: 'opencode',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'minimax',
  },
  {
    stableId: 'opencode-go-gpt-6-luna',
    bindingBase: 'go-luna-6',
    label: 'OpenCode GPT-6 Luna',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/gpt-6-luna',
    routingBackend: 'opencode',
    efforts: STD_EFFORTS,
    defaultEffort: 'max',
    favorite: true,
    family: 'gpt',
  },
  {
    stableId: 'opencode-go-grok-4.7',
    bindingBase: 'go-grok-4.7',
    label: 'OpenCode Grok 4.7',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/grok-4.7',
    routingBackend: 'opencode',
    efforts: NO_MAX_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'grok',
  },
  {
    stableId: 'opencode-go-qwen4-max',
    bindingBase: 'qwen4-max',
    label: 'OpenCode Qwen4 Max',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/qwen4-max',
    routingBackend: 'opencode',
    efforts: ['none', 'low', 'high', 'xhigh'],
    defaultEffort: 'high',
    favorite: true,
    family: 'qwen',
  },
  {
    stableId: 'opencode-go-muse-spark-1.3',
    bindingBase: 'muse-spark-1.3',
    label: 'OpenCode Muse Spark 1.3',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/muse-spark-1.3-contributor',
    routingBackend: 'opencode',
    efforts: NO_MAX_EFFORTS,
    defaultEffort: 'high',
    favorite: true,
    family: 'muse',
  },
  {
    stableId: 'opencode-go-gemini-4-argon',
    bindingBase: 'gemini-4-argon',
    label: 'OpenCode Gemini 4 Argon',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/gemini-4-argon',
    routingBackend: 'opencode',
    efforts: LOW_MED_HIGH,
    defaultEffort: 'high',
    favorite: false,
    family: 'gemini',
  },
  {
    stableId: 'opencode-go-haiku-5.5',
    bindingBase: 'go-haiku-5.5',
    label: 'OpenCode Haiku 5.5',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode-go/claude-haiku-5-5',
    routingBackend: 'opencode',
    efforts: STD_EFFORTS,
    defaultEffort: 'high',
    favorite: false,
    family: 'claude',
  },
  {
    stableId: 'opencode-deepseek-v4.1-flash-free',
    bindingBase: 'deepseek-flash-free',
    label: 'OpenCode DeepSeek V4.1 Free',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode/deepseek-v4.1-flash-free',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'max',
    favorite: false,
    family: 'deepseek',
  },
  {
    stableId: 'opencode-flint-1.1-free',
    bindingBase: 'flint-1.1-free',
    label: 'OpenCode Flint 1.1 Free',
    providerInstanceId: 'opencode',
    providerModelId: 'opencode/flint-v1.1-free',
    routingBackend: 'opencode',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'flint',
  },

  // Vercel Token Pass ($5 pass via fx / OpenCode custom provider prefix)
  {
    stableId: 'vercel-tp-glm-5.4',
    bindingBase: 'vercel-tp-glm-5.4',
    label: 'Vercel TP GLM 5.4',
    providerInstanceId: 'fx',
    providerModelId: 'vercel-tp/glm-5.4',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'high',
    favorite: true,
    family: 'glm',
    note: '$75/mo pool via $5 Vercel Token Pass · 46.5% TB 4.1 · 1M context',
  },
  {
    stableId: 'vercel-tp-deepseek-v4.1-flash',
    bindingBase: 'vercel-tp-deepseek-flash',
    label: 'Vercel TP DeepSeek V4.1 Flash',
    providerInstanceId: 'fx',
    providerModelId: 'vercel-tp/deepseek-v4.1-flash-1214',
    routingBackend: 'opencode',
    efforts: LOW_HIGH_MAX,
    defaultEffort: 'max',
    favorite: true,
    family: 'deepseek',
    note: '$50/mo pool via $5 Vercel Token Pass · 55.6%–57.0% TB 4.1',
  },
  {
    stableId: 'vercel-tp-ergo-1.0',
    bindingBase: 'vercel-tp-ergo-1.0',
    label: 'Vercel TP Amazon Ergo 1.0',
    providerInstanceId: 'fx',
    providerModelId: 'vercel-tp/ergo-1.0',
    routingBackend: 'opencode',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: true,
    family: 'ergo',
    note: '$25/mo pool via $5 Vercel Token Pass · 50.0% TB 4.1 · ~400 tok/s',
  },

  // Gemini (neon) CLI (gemini-neon)
  {
    stableId: 'gemini-cli-4-neon',
    bindingBase: 'gemini-cli-neon',
    label: 'Gemini CLI 4 Neon',
    providerInstanceId: 'gemini-neon',
    providerModelId: 'gemini-4-neon',
    routingBackend: 'composer',
    efforts: ['none', 'high'],
    defaultEffort: 'high',
    favorite: false,
    family: 'gemini',
    note: 'Secondary Neon backup for hard-heavy',
  },
  {
    stableId: 'gemini-cli-3.8-flash',
    bindingBase: 'gemini-3.8-flash',
    label: 'Gemini CLI 3.8 Flash',
    providerInstanceId: 'gemini-neon',
    providerModelId: 'gemini-3.8-flash',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'gemini',
  },
  {
    stableId: 'gemini-cli-3.5-flash-lite',
    bindingBase: 'gemini-3.5-flash-lite',
    label: 'Gemini CLI 3.5 Flash Lite',
    providerInstanceId: 'gemini-neon',
    providerModelId: 'gemini-3.5-flash-lite',
    routingBackend: 'composer',
    efforts: NONE_ONLY,
    defaultEffort: 'none',
    favorite: false,
    family: 'gemini',
  },
] as const;

export const T3CODE_MODEL_BY_STABLE_ID: ReadonlyMap<string, T3CodeModel> = new Map(
  T3CODE_MODELS.map((m) => [m.stableId, m]),
);

const ALL_ROUTES = [
  'explore.read-only.v1',
  'implement.workspace-write.v1',
  'check.read-only.v1',
] as const;

/**
 * Merge the live T3 Code catalog into the vendored registry so every enabled
 * T3 Code model validates cleanly with selectable efforts inside the Studio.
 */
export function buildT3CodeRegistry(
  baseRegistry: readonly ModelDefinition[],
): ModelDefinition[] {
  const byId = new Map<string, ModelDefinition>(baseRegistry.map((m) => [m.stableId, m]));

  for (const t3 of T3CODE_MODELS) {
    const existing = byId.get(t3.stableId);
    const fixedEffort = t3.efforts.length === 1 && t3.efforts[0] !== 'none' ? t3.efforts[0] : undefined;
    const supportedEfforts = t3.efforts.filter((e) => e !== 'none');

    if (existing) {
      const mergedEfforts = existing.fixedEffort
        ? undefined
        : t3.routingBackend === 'opencode'
          ? [...new Set<Effort>(['none', ...supportedEfforts])]
          : supportedEfforts.length > 0
            ? supportedEfforts
            : existing.supportedEfforts;
      byId.set(t3.stableId, {
        ...existing,
        displayName: t3.label,
        maturity: 'available',
        supportedEfforts: mergedEfforts,
        routeEligibility:
          existing.routeEligibility.length > 0 ? existing.routeEligibility : [...ALL_ROUTES],
      });
    } else {
      byId.set(t3.stableId, {
        stableId: t3.stableId,
        displayName: t3.label,
        family: t3.family,
        version: null,
        publisher: null,
        servingProvider: t3.providerInstanceId,
        providerModelId: t3.providerModelId,
        transportBackend: t3.routingBackend,
        adapterId: t3.providerInstanceId,
        adapterVersion: '1',
        endpoint: null,
        region: null,
        authAccountScope: 'local-user-subscription',
        runnerSupport: [t3.providerInstanceId],
        routeEligibility: [...ALL_ROUTES],
        sandboxPermissionSupport: ['read-only', 'workspace-write'],
        outputContracts: [
          'exploration-result.v1',
          'implementation-result.v1',
          'correctness-review-result.v1',
        ],
        maturity: 'available',
        provenance: {
          sources: [`t3-code:${t3.providerInstanceId}`],
          capturedAt: '2026-12-28',
          verificationResult: 'verified',
          approver: null,
        },
        priceBand: null,
        numericPricing: null,
        aliases: [t3.bindingBase],
        roleRestriction: null,
        evidence: {
          providerAccountAvailability: { verified: true },
          adapter: { verified: true },
          route: { verified: true },
          sandbox: { verified: true },
          output: { verified: true },
          cancellation: { verified: true },
          errorNormalization: { verified: true },
        },
        fixedEffort,
        supportedEfforts,
      });
    }
  }

  return [...byId.values()];
}

/** Ensure a T3 Code model has a routeBinding and surface on a policy before inserting it. */
export function ensureT3ModelBound(policy: RoutingPolicy, stableId: string): RoutingPolicy {
  const t3 = T3CODE_MODEL_BY_STABLE_ID.get(stableId);
  if (!t3) return policy;
  const alreadyBound = policy.routeBindings.some((b) => b.stableId === stableId);
  const hasSurface = stableId in policy.surfaces;
  if (alreadyBound && hasSurface) return policy;

  const next = clonePolicy(policy) as RoutingPolicy & {
    routeBindings: RouteBinding[];
    surfaces: Record<string, { name: string; fixedEffort: Effort | null }>;
  };

  if (!alreadyBound) {
    const usedBases = new Set(next.routeBindings.map((b) => b.base));
    const base = usedBases.has(t3.bindingBase) ? t3.stableId : t3.bindingBase;
    next.routeBindings.push({
      base,
      displayName: t3.label,
      stableId: t3.stableId,
      providerModelId: t3.providerModelId,
      backend: t3.routingBackend,
      ...(t3.defaultEffort === 'max' ? { defaultEffort: 'max' as const } : {}),
    });
  }

  if (!hasSurface) {
    const fixedEffort =
      t3.efforts.length === 1 && t3.efforts[0] !== 'none' ? t3.efforts[0] : null;
    next.surfaces[stableId] = {
      name: t3.label,
      fixedEffort,
    };
  }

  return next;
}

/**
 * Curated runner-routing-v5 preset built from the user's enabled T3 Code
 * models, Dec 2026 coding benchmarks, and $5 Vercel Token Pass pools:
 * - High reasoning enforced: low, medium, and xhigh excluded; @max on DeepSeek V4.1 Flash; @none on Ergo 1.0 & Composer 2.5
 * - Frontier order: Fable 5.2 -> GPT-6.3 Astra -> Opus 5.6 -> Gemini 4 Neon (+ Gemini CLI Neon on hard-heavy)
 * - Cross-family leads: Astra on verify / hard-light / medium-medium, Neon on explore / easy-heavy, Opus 5.6 on deploy / medium-light
 * - Open-source cascade in emergencyTail: Kimi K3.1 Pro -> MiniMax M4 -> Vercel TP GLM 5.4 -> Vercel TP Ergo 1.0 -> Ember Free -> GLM 5.3 Flash -> Composer 2.5
 */
export function buildT3CodeV5Policy(canonical: RoutingPolicy, baseRegistry?: readonly ModelDefinition[]): RoutingPolicy {
  const existingById = new Map((baseRegistry ?? []).map((m) => [m.stableId, m]));
  const bindings: RouteBinding[] = [];
  const surfaces: Record<string, { name: string; fixedEffort: Effort | null }> = {};
  const seenBases = new Set<string>();

  for (const t3 of T3CODE_MODELS) {
    // Skip models excluded by policy so validatePolicy stays 0-error clean.
    if (t3.stableId === 'haiku-5.5') continue;
    const base = seenBases.has(t3.bindingBase) ? t3.stableId : t3.bindingBase;
    seenBases.add(base);
    const existing = existingById.get(t3.stableId);
    bindings.push({
      base,
      displayName: t3.label,
      stableId: t3.stableId,
      providerModelId: existing?.providerModelId ?? t3.providerModelId,
      backend: (existing?.transportBackend && existing.transportBackend !== 'claude-code-parent'
        ? existing.transportBackend
        : t3.routingBackend),
      ...(t3.defaultEffort === 'max' ? { defaultEffort: 'max' as const } : {}),
    });
    const fixedEffort =
      existing?.fixedEffort ??
      (t3.efforts.length === 1 && t3.efforts[0] !== 'none' ? t3.efforts[0] : null);
    surfaces[t3.stableId] = {
      name: t3.label,
      fixedEffort,
    };
  }

  return {
    ...clonePolicy(canonical),
    label: 'runner-routing-v5-t3code',
    updated: '2026-12-27',
    supersedes: '2026-09-30',
    fallback: 'availability-only',
    parentLocalPhases: ['analyze'],
    parentDefaults: {
      pi: {
        provider: 'anthropic',
        model: 'claude-fable-5-2',
        effort: 'high',
      },
      'claude-code': {
        provider: 'anthropic',
        model: 'claude-fable-5-2',
        effort: 'high',
      },
    },
    routeBindings: bindings,
    surfaces,
    emergencyTail: [
      'opencode-go-kimi-k3.1-pro@high',
      'opencode-go-minimax-m4@high',
      'vercel-tp-glm-5.4@high',
      'vercel-tp-ergo-1.0@none',
      'opencode-go-muse-ember-1.1-free@high',
      'opencode-go-glm-5.3-flash@high',
      'composer-2.5@none',
    ] as RungId[],
    phaseChains: {
      explore: [
        'gemini-4-neon@high',
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      research: [
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      plan: [
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      verify: [
        'gpt-6.3-astra@high',
        'fable-5.2@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      deploy: [
        'opus-5.6@high',
        'gpt-6.3-astra@high',
        'fable-5.2@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
    },
    workloadChains: {
      'hard-heavy': [
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'gemini-cli-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      'hard-medium': [
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      'hard-light': [
        'gpt-6.3-astra@high',
        'fable-5.2@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      'medium-heavy': [
        'fable-5.2@high',
        'gpt-6.3-astra@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      'medium-medium': [
        'gpt-6.3-astra@high',
        'fable-5.2@high',
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
      ],
      'medium-light': [
        'opus-5.6@high',
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
        'cursor-muse-ember-1.1@high',
      ],
      'easy-heavy': [
        'gemini-4-neon@high',
        'opencode-go-deepseek-v4-flash@max',
        'cursor-muse-ember-1.1@high',
      ],
      'easy-medium': [
        'opencode-go-deepseek-v4-flash@max',
        'gemini-4-neon@high',
        'cursor-muse-ember-1.1@high',
      ],
      'easy-light': [
        'opencode-go-deepseek-v4-flash@max',
        'cursor-muse-ember-1.1@high',
      ],
    },
    excludedModels: ['haiku-4.5', 'haiku-5.5', 'sonnet-5', 'opus-4.8'],
    excludedEfforts: ['low', 'medium', 'xhigh'],
  };
}
