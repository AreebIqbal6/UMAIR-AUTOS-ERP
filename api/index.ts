import { handle } from 'hono/vercel';
import { erpApp } from '../src/server/app.js';

const handler = handle(erpApp);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
