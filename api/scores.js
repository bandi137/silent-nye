// Közös ranglista: GET = legjobb 10, POST {start:true} = játék kezdete, POST {game,name,defused,frights} = eredmény beküldése,
// POST {best,name} = a böngészőben tárolt saját rekord beküldése (ezt a szerver csak nagyjából tudja ellenőrizni).
// A hibák kódként mennek vissza (name, used, invalid, busy, down), a szövegük az i18n.js-ben van.
// Az adatbázis (Redis vagy Upstash Redis) címét és kulcsát a Vercel környezeti változóiból veszi.
import { createHash, randomUUID } from 'node:crypto';
import { createClient } from 'redis';

const KEY = 'csendes:ranglista';   // rendezett halmaz: becenév -> legjobb pontszám
const KEEP = 200;                  // ennyi nevet őrzünk meg
const PTS = 10, PEN = 5; // ugyanazok, mint a játékban
const MAXF = 60;                   // a játék tíznél megáll; a régebbi, nyitva maradt oldalak többet is küldhetnek
const MAXBEST = 5000;              // ennél nagyobb pontszám csak friss játékból küldhető be

const env = end => process.env[Object.keys(process.env).find(k => k.endsWith(end)) || ''];

// reason: titkot nem tartalmazó jelzés a hibakereséshez
const fail = (msg, reason) => Object.assign(new Error(msg), { reason });

// Közvetlen kapcsolat a REDIS_URL címre; a kapcsolatot a kérések között megtartjuk
let client;
async function direct(cmds) {
  const url = env('REDIS_URL') || env('KV_URL');
  if (!url) throw fail('Nincs bekötve az adatbázis (hiányzó környezeti változók).', 'no-database');
  if (client && client.done && !client.c.isReady) client = null; // megszakadt: új kapcsolat
  if (!client) {
    const c = createClient({ url, RESP: 2, socket: { connectTimeout: 5000, reconnectStrategy: false } });
    c.on('error', e => console.error('redis:', e.message));
    const mine = client = { c, done: false };
    mine.ready = c.connect().then(() => { mine.done = true; }, e => { if (client === mine) client = null; throw e; });
  }
  const { c, ready } = client;
  await ready;
  return Promise.all(cmds.map(a => c.sendCommand(a.map(String))));
}

async function redis(...cmds) {
  const url = env('KV_REST_API_URL') || env('REDIS_REST_URL');
  const token = env('KV_REST_API_TOKEN') || env('REDIS_REST_TOKEN');
  if (!url || !token) return direct(cmds);
  const r = await fetch(url.replace(/\/$/, '') + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds)
  });
  if (!r.ok) throw fail('Adatbázishiba: ' + r.status, 'http-' + r.status);
  return (await r.json()).map(x => { if (x.error) throw fail(x.error, 'command'); return x.result; });
}

const TOP = ['ZRANGE', KEY, 0, 9, 'REV', 'WITHSCORES'];
const rows = list => { const a = list.flat(), o = []; for (let i = 0; i < a.length; i += 2) o.push({ name: String(a[i]), score: Number(a[i + 1]) }); return o; };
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
    if (req.method !== 'POST') return res.status(405).json({ error: 'invalid' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};

    // Óránként legfeljebb 200 kérés egy címről. Az IP-címnek csak a lenyomatát tároljuk, egy óráig.
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const who = 'csendes:ip:' + createHash('sha256').update('csendes' + ip).digest('hex').slice(0, 20);
    const [, n] = await redis(['SET', who, 0, 'EX', 3600, 'NX'], ['INCR', who]);
    if (n > 200) return res.status(429).json({ error: 'busy' });

    if (b.start) {
      const game = randomUUID();
      await redis(['SET', 'csendes:jatek:' + game, Date.now(), 'EX', 21600]);
      return res.status(200).json({ game });
    }

    const name = cleanName(b.name);
    if (!name) return res.status(400).json({ error: 'name' });
    let score;
    if (b.best !== undefined) {
      if (!int(b.best, 5, MAXBEST) || b.best % PEN) return res.status(400).json({ error: 'invalid' });
      score = b.best;
    } else {
      if (!int(b.defused, 1, 5000) || !int(b.frights, 0, MAXF) || !/^[0-9a-f-]{36}$/.test(b.game || '')) return res.status(400).json({ error: 'invalid' });
      score = b.defused * PTS - b.frights * PEN;
      // Egy játék csak egyszer küldhető be, és a találatoknak bele kell férniük az eltelt időbe.
      const [t0] = await redis(['GETDEL', 'csendes:jatek:' + b.game]);
      if (!t0) return res.status(400).json({ error: 'used' });
      if (b.defused > (Date.now() - Number(t0)) / 1000 * 2) return res.status(400).json({ error: 'invalid' });
    }

    const [, , rank, best, top] = await redis(
      ['ZADD', KEY, 'GT', score, name], ['ZREMRANGEBYRANK', KEY, 0, -KEEP - 1],
      ['ZREVRANK', KEY, name], ['ZSCORE', KEY, name], TOP);
    return res.status(200).json({ name, rank: rank === null ? null : rank + 1, best: best === null ? score : Number(best), top: rows(top) });
  } catch (e) {
    console.error(e);
    return res.status(503).json({ error: 'down', reason: e.reason || 'connection' });
  }
}
