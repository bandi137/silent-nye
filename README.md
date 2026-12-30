# silent-nye – Csendes szilvesztert!

A playful browser game protesting New Year's Eve fireworks: stop the ogre before he scares your pet.

Böngészős játék a szilveszteri durrogtatás ellen, közös ranglistával.

| Fájl | Mire való |
|---|---|
| `index.html` | maga a játék |
| `api/scores.js` | a közös ranglista kiszolgálója (Vercel Function) |
| `og.png` | előnézeti kép, ha valaki megosztja a linket |
| `package.json` | a Vercelnek szóló beállítás |

## Telepítés

### 1. Vercel
1. Lépj be a vercel.com oldalon a GitHub-fiókoddal, ingyenes (Hobby) csomaggal.
2. **Add New → Project**, majd a `silent-nye` tárolónál **Import**.
3. A beállításokon ne változtass (a Framework Preset maradjon **Other**), és kattints a **Deploy** gombra.

A játék ekkor már megy, csak a ranglista nem látszik.

### 2. Adatbázis
1. A projekten belül nyisd meg a **Storage** fület, és válaszd az **Upstash → Redis** lehetőséget, ingyenes (Free) csomaggal.
2. Régiónak európait válassz (például Frankfurt).
3. Kösd a projekthez (**Connect Project**), legalább a **Production** környezethez.
4. **Deployments** fül → a legfelső sor `…` menüje → **Redeploy**. Enélkül a játék nem látja az adatbázist.

Kulcsot sehova nem kell bemásolni, a Vercel magától beállítja (`KV_REST_API_URL`, `KV_REST_API_TOKEN`).

### 3. Ellenőrzés
- Nyisd meg a `https://A-TE-CIMED.vercel.app/api/scores` címet. Ha ezt látod: `{"top":[]}`, minden rendben.
- Ha „A ranglista most nem érhető el” üzenet jön, az adatbázis nincs a projekthez kötve, vagy kimaradt a Redeploy.

## Ha más lett a cím
Ha nem a `silent-nye.vercel.app` címet kaptad, az `index.html` elején az `og:image` sorban írd át a tiédre. Csak a megosztáskor látszó előnézeti képet érinti.

## Név törlése a ranglistáról
Az Upstash felületén, a **Data Browser** alatt nyisd meg a `csendes:ranglista` kulcsot, és töröld a nevet. A teljes kulcs törlésével a ranglista nulláról indul.

## Beágyazás WordPressbe
„Egyéni HTML” blokkba:

```html
<iframe src="https://A-TE-CIMED.vercel.app/" title="Csendes szilvesztert" style="width:100%;height:80vh;border:0;border-radius:12px" allow="autoplay"></iframe>
```

## Mit tárol?
- **Közös ranglista:** becenév és az azon a néven elért legjobb pontszám. A 200 legjobb név marad meg, a legjobb 10 látszik.
- **Visszaélés ellen:** az IP-cím lenyomata egy óráig, és egy véletlen játékazonosító legfeljebb hat óráig.
- **A játékos böngészőjében:** a saját rekord és a legutóbb beírt becenév.
