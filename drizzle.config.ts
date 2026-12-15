import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

function readEnvLocalDatabaseUrl(): string {
  const direct = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (direct) return direct;
  if (!existsSync('.env.local')) return '';

  const lines = readFileSync('.env.local', 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^(?:DATABASE_URL|POSTGRES_URL)\s*=\s*["']?([^"'\r\n]+)["']?/);
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: readEnvLocalDatabaseUrl(),
  },
});
