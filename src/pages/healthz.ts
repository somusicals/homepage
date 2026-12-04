import type { APIRoute } from 'astro';
import { get } from '../server/db';

export const GET: APIRoute = () => {
  try {
    get('SELECT 1');
    return new Response('ok\n', { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('database error\n', { status: 503, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  }
};
