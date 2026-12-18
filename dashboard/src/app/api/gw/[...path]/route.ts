/**
 * PROXY KA GATEWAY-u (isto porijeklo).
 *
 * Zašto: dashboard je dosad zvao `http://127.0.0.1:4001` iz BROWSERA. Na drugom
 * računaru u mreži taj `127.0.0.1` je taj drugi računar — pa je panel bio prazan.
 *
 * Sada browser zove `/api/gw/...` na svom Next serveru, a Next (koji radi na
 * računaru gdje je gateway) prosljeđuje zahtjev na `127.0.0.1:4001`.
 * Posljedica: radi lokalno, radi preko LAN-a, radi preko tunela — a gateway
 * ostaje zatvoren za spolja.
 */

import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const GATEWAY = (process.env.GATEWAY_INTERNAL_URL || 'http://127.0.0.1:4001').replace(/\/+$/, '');

async function proxy(req: NextRequest, path: string[]): Promise<Response> {
  const target = `${GATEWAY}/${path.join('/')}${req.nextUrl.search}`;

  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.delete('connection');
  headers.delete('content-length');
  headers.delete('accept-encoding');

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? Buffer.from(await req.arrayBuffer()) : undefined;

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
    });

    const outHeaders = new Headers(upstream.headers);
    outHeaders.delete('content-encoding');
    outHeaders.delete('content-length');
    outHeaders.delete('transfer-encoding');

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'Gateway nije dostupan',
        detail: (err as Error).message,
        savjet: 'Provjeri da gateway radi: bash scripts/gateway-start.sh',
      }),
      { status: 502, headers: { 'content-type': 'application/json; charset=utf-8' } },
    );
  }
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function PUT(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function PATCH(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
