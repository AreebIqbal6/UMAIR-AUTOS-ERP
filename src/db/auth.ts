import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { getDb } from './index.js';
import * as schema from './schema.js';

let cachedAuth: ReturnType<typeof createAuthInstance> | null = null;

function createAuthInstance() {
  const db = getDb();
  if (!db) return null;

  const baseURL =
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_ENV === 'production'
      ? 'https://umairautoserp.vercel.app'
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : 'http://localhost:5173');

  return betterAuth({
    appName: 'Umair Autos ERP (Karachi)',
    baseURL,
    secret: process.env.BETTER_AUTH_SECRET,
    plugins: [bearer()],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: process.env.ALLOW_PUBLIC_SIGNUP !== 'true',
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: 'counter',
          input: false,
        },
      },
    },
    session: {
      additionalFields: {
        deviceName: {
          type: 'string',
          required: false,
          defaultValue: 'Madina Plaza Counter PC',
        },
      },
    },
    trustedOrigins: [
      'http://localhost:5173',
      'http://localhost:4173',
      'https://umairautoserp.vercel.app',
      'http://tauri.localhost',
      'https://tauri.localhost',
      'tauri://localhost',
      ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    ],
  });
}

/**
 * Returns initialized Better Auth handler when cloud database is configured, or null in standalone local mode.
 */
export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = createAuthInstance();
  }
  return cachedAuth;
}
