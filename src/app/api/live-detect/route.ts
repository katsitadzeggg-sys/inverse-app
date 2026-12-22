import { requireSession } from '@/lib/session';

/**
 * The live camera's model, run on Roboflow's servers instead of the phone
 * (Giorgi, 22.12: on the iPhone the in-browser model failed with "Failed to
 * compile fragment shader"). The phone sends one small JPEG frame; boxes come
 * back. Signed-in managers only, like the live camera itself. Nothing is
 * stored: the frame goes to Roboflow and the boxes come back, no database.
 * The key stays on the server.
 */
const isManager = (role: string) => role === 'owner' || role === 'admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

type RfPrediction = {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
  class?: string;
};

export async function POST(request: Request) {
  const session = await requireSession();
  if (!isManager(session.profile.role))
    return Response.json({ error: 'forbidden' }, { status: 403 });

  const model = process.env.NEXT_PUBLIC_SHELF_MODEL_ID;
  const key =
    process.env.ROBOFLOW_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_ROBOFLOW_PUBLISHABLE_KEY;
  if (!model || !key) return Response.json({ error: 'model not set up' }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { image?: unknown } | null;
  const image = typeof body?.image === 'string' ? body.image.replace(/^data:[^,]*,/, '') : '';
  // One small frame (≈640 px JPEG) is well under this.
  if (!image || image.length > 1_500_000)
    return Response.json({ error: 'bad request' }, { status: 400 });

  const url = `https://serverless.roboflow.com/${model}?api_key=${encodeURIComponent(key)}&confidence=0.4&overlap=0.5`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: image,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) return Response.json({ error: 'model failed' }, { status: 502 });
  const data = (await res.json().catch(() => null)) as {
    predictions?: RfPrediction[];
    image?: { width: number; height: number };
  } | null;
  const boxes = (data?.predictions ?? [])
    .filter((d) => !/^background/.test(d.class ?? ''))
    .map((d) => ({
      // Roboflow gives the centre of the box.
      x: d.x - d.width / 2,
      y: d.y - d.height / 2,
      w: d.width,
      h: d.height,
      score: d.confidence ?? 0,
    }));
  return Response.json({ boxes, width: data?.image?.width ?? null });
}
