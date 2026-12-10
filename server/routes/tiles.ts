import { Router } from 'express';

const router = Router();

interface CachedTile {
  contentType: string;
  buffer: Buffer;
  storedAt: number;
}

const tileCache = new Map<string, CachedTile>();
const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour

const USER_AGENT = 'SmartRoute-JNN-Engineering/1.0 (https://github.com/smartroute)';

router.get('/:z/:x/:y', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const rawY = String(req.params.y).replace(/\.png$/i, '');
  const y = Number(rawY);

  if (
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 0 ||
    z > 19 ||
    x < 0 ||
    y < 0
  ) {
    res.status(400).send('Invalid tile coordinates');
    return;
  }

  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(cached.buffer);
    return;
  }

  const upstreams = [
    `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
  ];

  for (const url of upstreams) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstreamRes = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstreamRes.ok) continue;
      const contentType = upstreamRes.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/')) continue;

      const arr = await upstreamRes.arrayBuffer();
      const buffer = Buffer.from(arr);
      if (buffer.byteLength < 100) continue;

      if (tileCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = tileCache.keys().next().value;
        if (oldestKey) tileCache.delete(oldestKey);
      }
      tileCache.set(key, { contentType, buffer, storedAt: Date.now() });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buffer);
      return;
    } catch {
      // Try next upstream provider
    }
  }

  res.status(502).send('Map tile unavailable');
});

export default router;
