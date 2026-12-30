// Közös ranglista: GET = legjobb 10, POST {start:true} = játék kezdete, POST {game,name,defused,frights} = eredmény beküldése.
// Az adatbázis (Upstash Redis) címét és kulcsát a Vercel környezeti változóiból veszi.
import { createHash, randomUUID } from 'node:crypto';

const KEY = 'csendes:ranglista';   // rendezett halmaz: becenév -> legjobb pontszám
const KEEP = 200;                  // ennyi nevet őrzünk meg
const PTS = 10, PEN = 5, MAXF = 10; // ugyanazok, mint a játékban

const env = end => process.env[Object.keys(process.env).find(k => k.endsWith(end)) || ''];

async function redis(...cmds) {
  const url = env('KV_REST_API_URL') || env('REDIS_REST_URL');
  const token = env('KV_REST_API_TOKEN') || env('REDIS_REST_TOKEN');
  if (!url || !token) throw new Error('Nincs bekötve az adatbázis (hiányzó környezeti változók).');
  const r = await fetch(url.replace(/\/$/, '') + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('Adatbázishiba: ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}

const TOP = ['ZRANGE', KEY, 0, 9, 'REV', 'WITHSCORES'];
const rows = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push({ name: String(a[i]), score: Number(a[i + 1]) }); return o; };
const cleanName = s => typeof s === 'string' ? s.normalize('NFC').replace(/[^\p{L}\p{N} ._\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim() : '';
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const [top] = await redis(TOP);
      res.setHeader('Cache-Control', 'public, s-maxage=10');
      return res.status(200).json({ top: rows(top) });
    }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Nem támogatott kérés.' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};

    // Óránként legfeljebb 200 kérés egy címről. Az IP-címnek csak a lenyomatát tároljuk, egy óráig.
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const who = 'csendes:ip:' + createHash('sha256').update('csendes' + ip).digest('hex').slice(0, 20);
    const [, n] = await redis(['SET', who, 0, 'EX', 3600, 'NX'], ['INCR', who]);
    if (n > 200) return res.status(429).json({ error: 'Túl sok kérés, próbáld később.' });

    if (b.start) {
      const game = randomUUID();
      await redis(['SET', 'csendes:jatek:' + game, Date.now(), 'EX', 21600]);
      return res.status(200).json({ game });
    }

    const name = cleanName(b.name);
    if (!name) return res.status(400).json({ error: 'Adj meg egy becenevet (betű, szám, szóköz).' });
    if (!int(b.defused, 0, 5000) || !int(b.frights, 0, MAXF) || !/^[0-9a-f-]{36}$/.test(b.game || '')) return res.status(400).json({ error: 'Érvénytelen eredmény.' });
    const score = b.defused * PTS - b.frights * PEN;
    if (score <= 0) return res.status(400).json({ error: 'Pozitív pontszámmal lehet felkerülni.' });

    // Egy játék csak egyszer küldhető be, és a találatoknak bele kell férniük az eltelt időbe.
    const [t0] = await redis(['GETDEL', 'csendes:jatek:' + b.game]);
    if (!t0) return res.status(400).json({ error: 'Ezt a játékot már beküldted, vagy lejárt.' });
    if (b.defused > (Date.now() - Number(t0)) / 1000 * 2) return res.status(400).json({ error: 'Érvénytelen eredmény.' });

    const [, , rank, best, top] = await redis(
      ['ZADD', KEY, 'GT', score, name], ['ZREMRANGEBYRANK', KEY, 0, -KEEP - 1],
      ['ZREVRANK', KEY, name], ['ZSCORE', KEY, name], TOP);
    return res.status(200).json({ name, rank: rank === null ? null : rank + 1, best: best === null ? score : Number(best), top: rows(top) });
  } catch (e) {
    console.error(e);
    return res.status(503).json({ error: 'A ranglista most nem érhető el.' });
  }
}
