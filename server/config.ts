import 'dotenv/config';
import path from 'node:path';

export interface Config {
  port: number;
  nodeEnv: string;
  jwtSecret: string;
  dbPath: string;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  simulatorEnabled: boolean;
  simulatorIntervalMs: number;
  redisUrl: string | null;
  corsOrigin: string | null;
  geminiApiKey: string | null;
  geminiModel: string;
  groqApiKey: string | null;
  groqModel: string;
  openaiApiKey: string | null;
  openaiBaseUrl: string;
  openaiModel: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  return {
    port: Number(process.env.PORT ?? 3000),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    jwtSecret:
      process.env.JWT_SECRET ?? 'krikbuzz-live-dev-secret-change-in-production',
    dbPath:
      process.env.DB_PATH === ':memory:'
        ? ':memory:'
        : path.resolve(process.env.DB_PATH ?? './data/krikbuzz.db'),
    adminEmail: (process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live').toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD ?? 'admin12345',
    adminName: process.env.ADMIN_NAME ?? 'Match Referee',
    simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
    simulatorIntervalMs: Math.max(
      500,
      Number(process.env.SIMULATOR_INTERVAL_MS ?? 2500)
    ),
    redisUrl: process.env.REDIS_URL?.trim() || null,
    corsOrigin: process.env.CORS_ORIGIN?.trim() || null,
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash',
    groqApiKey: process.env.GROQ_API_KEY?.trim() || null,
    groqModel: process.env.GROQ_MODEL?.trim() || 'llama-3.1-8b-instant',
    openaiApiKey: process.env.OPENAI_API_KEY?.trim() || null,
    openaiBaseUrl:
      process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1',
    openaiModel: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    ...overrides,
  };
}

export const config = loadConfig();

export function getActiveLlmProvider(cfg: Config = config): string {
  if (cfg.geminiApiKey) return `gemini:${cfg.geminiModel}`;
  if (cfg.groqApiKey) return `groq:${cfg.groqModel}`;
  if (cfg.openaiApiKey) return `openai:${cfg.openaiModel}`;
  return 'grounded-deterministic';
}
