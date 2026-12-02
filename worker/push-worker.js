// ════════════════════════════════════════════════════════════════
//  Onze Agenda — Push Worker (Cloudflare)
//  Naam van de worker: onze-agenda-push
//  Cron trigger:       */5 * * * *
//  Secret:             FIREBASE_SA  (volledige inhoud van het service-account JSON-bestand)
//
//  Elke 5 minuten: leest afspraken uit Firebase Realtime Database en
//  stuurt via Firebase Cloud Messaging een pushmelding als het tijd is.
//  Elke 6 uur: VVV-Venlo wedstrijden bijwerken in de agenda.
// ════════════════════════════════════════════════════════════════

const DB_URL = "https://agenda-roblizet-default-rtdb.europe-west1.firebasedatabase.app";
const PROJECT_ID = "agenda-roblizet";
const TZ = "Europe/Amsterdam";
const ALLOWED_ORIGIN = "https://roblizet.github.io";
const LATE_WINDOW_MS = 30 * 60000;   // te late melding nog max 30 min na het moment versturen
const SENT_KEEP_MS = 14 * 86400000;  // verstuurd-markeringen 14 dagen bewaren
const DAY_HOUR = "08:00";            // tijdstip voor verjaardagen / afspraken zonder tijd

// ── TIJD (Europe/Amsterdam) ─────────────────────────────────────
const dtf = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit"
});
function tzParts(epoch) {
  const o = {};
  for (const p of dtf.formatToParts(new Date(epoch))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
}
function tzOffset(epoch) {
  const p = tzParts(epoch);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(epoch / 1000) * 1000;
}
// "2026-12-24" + "14:30" (Amsterdamse tijd) → epoch ms
export function localToEpoch(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffset(guess);
  const off2 = tzOffset(t);
  if (guess - off2 !== t) t = guess - off2;
  return t;
}
const pad = n => String(n).padStart(2, "0");
const validDate = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const validTime = s => typeof s === "string" && /^\d{2}:\d{2}$/.test(s);

function reminderText(rem, time) {
  if (!time) return rem >= 1440 ? "Morgen" : "Vandaag";
  if (rem <= 0) return `Nu · ${time}`;
  if (rem < 60) return `Over ${rem} minuten · ${time}`;
  if (rem === 60) return `Over 1 uur · ${time}`;
  if (rem < 1440) return `Over ${Math.round(rem / 60)} uur · ${time}`;
  if (rem === 1440) return `Morgen om ${time}`;
  return `Over ${Math.round(rem / 1440)} dagen · ${time}`;
}

// ── Welke meldingen horen nu verstuurd te worden ────────────────
export function dueReminders(shared, sent, now) {
  const out = [];
  const add = (key, at, msg) => {
    if (at > now || now - at > LATE_WINDOW_MS) return;
    if (sent && sent[key]) return;
    out.push({ key, ...msg });
  };
  const safeKey = s => String(s).replace(/[.#$\[\]\/:]/g, "");

  for (const [cat, icon] of [["appointments", "📅"], ["memories", "📝"]]) {
    for (const [id, it] of Object.entries((shared && shared[cat]) || {})) {
      if (!it || it.reminder === undefined || it.reminder === null || it.reminder === "") continue;
      const rem = Number(it.reminder);
      if (!Number.isFinite(rem) || rem < 0 || !validDate(it.date)) continue;
      const time = validTime(it.time) ? it.time : "";
      let at;
      if (time) at = localToEpoch(it.date, time) - rem * 60000;
      else {
        const base = localToEpoch(it.date, DAY_HOUR);
        at = rem >= 1440 ? base - 86400000 : base;
      }
      const title = it.title || it.desc || (cat === "memories" ? "Herinnering" : "Afspraak");
      const extra = cat === "appointments" ? (it.location || "") : (it.title && it.desc && it.desc !== it.title ? it.desc : "");
      let body = reminderText(rem, time);
      if (extra) body += `\n${extra}`;
      add(safeKey(`${cat}_${id}_${it.date}_${time || "x"}_${rem}`), at, {
        title: `${icon} ${title}`, body, who: it.who || "samen", tag: `${cat}_${id}`
      });
    }
  }

  // Verjaardagen: elk jaar om 08:00 op de dag zelf, naar iedereen
  const year = tzParts(now).y;
  for (const [id, b] of Object.entries((shared && shared.birthdays) || {})) {
    if (!b || !validDate(b.date)) continue;
    const md = b.date.slice(5);
    if (md === "02-29" && !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))) continue;
    const at = localToEpoch(`${year}-${md}`, DAY_HOUR);
    const name = b.name || b.title || "iemand";
    add(safeKey(`bday_${id}_${year}`), at, {
      title: `🎂 ${name}`, body: `Vandaag is ${name} jarig! 🎉`, who: "samen", tag: `bday_${id}`
    });
  }
  return out;
}

// ── Homescreen-widget: komende items (Amsterdamse tijd) ─────────
export function widgetItems(shared, now, days = 30, max = 40) {
  const p = tzParts(now);
  const today = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  const dates = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    dates.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`);
  }
  const inRange = new Set(dates);
  const last = dates[dates.length - 1];
  const items = [];
  const str = v => (typeof v === "string" ? v : v == null ? "" : String(v)).trim();

  for (const [cat, type] of [["appointments", "appointment"], ["memories", "memory"]]) {
    for (const it of Object.values((shared && shared[cat]) || {})) {
      if (!it || !validDate(it.date) || !inRange.has(it.date)) continue;
      const title = str(it.title) || str(it.desc) || (type === "memory" ? "Herinnering" : "Afspraak");
      const sub = type === "appointment" ? str(it.location) : (str(it.title) && str(it.desc) !== str(it.title) ? str(it.desc) : "");
      items.push({ type, date: it.date, time: validTime(it.time) ? it.time : "", title, sub, who: str(it.who).toLowerCase() || "samen", src: str(it.source) });
    }
  }
  for (const b of Object.values((shared && shared.birthdays) || {})) {
    if (!b || !validDate(b.date)) continue;
    const md = b.date.slice(5);
    for (const y of [p.y, p.y + 1]) {
      const ds = `${y}-${md}`;
      if (!inRange.has(ds)) continue;
      const by = Number(b.date.slice(0, 4));
      const age = by > 1900 && by < y ? y - by : null;
      items.push({ type: "birthday", date: ds, time: "", title: str(b.name) || str(b.title) || "Verjaardag",
        sub: age ? `wordt ${age}` : "", who: "samen" });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || "") || a.title.localeCompare(b.title));
  return { today, until: last, now: `${pad(p.h)}:${pad(p.mi)}`, items: items.slice(0, max) };
}

function recipients(tokens, who) {
  const list = Object.entries(tokens || {}).filter(([, t]) => t && t.token);
  if (!who || who === "samen") return list;
  return list.filter(([, t]) => !t.who || t.who === who || t.who === "samen");
}

// ── Google OAuth (service account → access token) ───────────────
let cachedToken = null;
const b64url = buf => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64urlStr = str => b64url(new TextEncoder().encode(str));

export async function getAccessToken(env, fetchFn = fetch) {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.token;
  if (!env.FIREBASE_SA) throw new Error("Secret FIREBASE_SA ontbreekt");
  const sa = typeof env.FIREBASE_SA === "string" ? JSON.parse(env.FIREBASE_SA) : env.FIREBASE_SA;
  const pem = sa.private_key.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const iat = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64urlStr(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600
  }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const jwt = `${head}.${claim}.${b64url(sig)}`;
  const r = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${jwt}`
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("OAuth mislukt: " + JSON.stringify(j));
  cachedToken = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

// ── Firebase helpers ────────────────────────────────────────────
async function dbGet(path, at, fetchFn) {
  const r = await fetchFn(`${DB_URL}/${path}.json?access_token=${encodeURIComponent(at)}`);
  if (!r.ok) throw new Error(`DB lezen ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}
async function dbPatch(path, obj, at, fetchFn) {
  if (!Object.keys(obj).length) return;
  const r = await fetchFn(`${DB_URL}/${path}.json?access_token=${encodeURIComponent(at)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj)
  });
  if (!r.ok) throw new Error(`DB schrijven ${path}: ${r.status} ${await r.text()}`);
}

async function sendFcm(token, msg, at, fetchFn) {
  const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${at}` },
    body: JSON.stringify({
      message: {
        token,
        data: { title: msg.title, body: msg.body, tag: msg.tag || "", url: "/Afspraken/" },
        webpush: { headers: { Urgency: "high", TTL: "3600" } }
      }
    })
  });
  if (r.ok) return { ok: true };
  const text = await r.text();
  const dead = r.status === 404 || /UNREGISTERED|registration token/i.test(text);
  return { ok: false, dead, status: r.status, error: text.slice(0, 300) };
}

// ── Hoofdroutine (cron) ─────────────────────────────────────────
export async function runCheck(env, fetchFn = fetch, now = Date.now()) {
  const at = await getAccessToken(env, fetchFn);
  const [shared, push] = await Promise.all([
    dbGet("agenda/shared", at, fetchFn),
    dbGet("agenda/push", at, fetchFn)
  ]);
  const tokens = (push && push.tokens) || {};
  const sent = (push && push.sent) || {};
  const due = dueReminders(shared || {}, sent, now);

  const sentPatch = {}, tokenPatch = {};
  let delivered = 0;
  for (const msg of due) {
    for (const [tk, t] of recipients(tokens, msg.who)) {
      if (tokenPatch[tk] === null) continue;
      const res = await sendFcm(t.token, msg, at, fetchFn);
      if (res.ok) delivered++;
      else if (res.dead) tokenPatch[tk] = null;
      else console.log("FCM fout", res.status, res.error);
    }
    sentPatch[msg.key] = now;
  }
  for (const [k, v] of Object.entries(sent)) {
    if (typeof v !== "number" || now - v > SENT_KEEP_MS) sentPatch[k] = null;
  }
  await dbPatch("agenda/push/sent", sentPatch, at, fetchFn);
  await dbPatch("agenda/push/tokens", tokenPatch, at, fetchFn);
  return { due: due.length, delivered, removedTokens: Object.keys(tokenPatch).length };
}


// ── VVV-Venlo wedstrijden (FotMob ICS-feed) ─────────────────────
//  Elke 6 uur: wedstrijden ophalen en als afspraken (source "vvv")
//  in agenda/shared/appointments/vvv_<matchId> zetten.
//  Wat jullie zelf verwijderen, komt niet terug (agenda/vvv/hidden, gezet door de app).
const VVV_ICS = "https://pub.fotmob.com/prod/pub/api/v2/calendar/team/9839.ics";
const VVV_EVERY_MS = 6 * 3600000;

function icsUnescape(v) {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}
export function parseVvvIcs(text, now = Date.now()) {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const out = [];
  for (const block of unfolded.split("BEGIN:VEVENT").slice(1)) {
    const ev = block.split("BEGIN:VALARM")[0];
    const get = name => {
      const m = ev.match(new RegExp(`^${name}(?:;[^:\\n]*)?:(.*)$`, "m"));
      return m ? icsUnescape(m[1]) : "";
    };
    const uid = get("UID"), start = get("DTSTART"), summary = get("SUMMARY");
    const id = (uid.match(/^(\d+)/) || [])[1];
    const m = start.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
    if (!id || !m || !summary) continue;
    let date, time = "";
    if (m[4] === undefined) date = `${m[1]}-${m[2]}-${m[3]}`;
    else {
      const epoch = m[7] ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
                         : localToEpoch(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`);
      const p = tzParts(epoch);
      date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
      time = `${pad(p.h)}:${pad(p.mi)}`;
    }
    let title = summary.replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim();
    const loc = get("LOCATION").split(",").map(x => x.trim()).filter(Boolean);
    const venue = (loc[0] || "").replace(/\s*[–-]\s*$/, "");
    const city = loc.length >= 3 ? loc[loc.length - 2] : "";
    const location = [venue, city].filter(Boolean).join(", ");
    const comp = (get("DESCRIPTION").split("\n")[1] || "").trim();
    out.push({
      key: `vvv_${id}`, matchId: id, date, time,
      title: `⚽ ${title}`,
      location: [location, comp].filter(Boolean).join(" · "),
      matchUrl: get("URL") || `https://www.fotmob.com/match/${id}`
    });
  }
  return out;
}

export async function syncVvv(env, fetchFn = fetch, now = Date.now(), force = false) {
  const at = await getAccessToken(env, fetchFn);
  const meta = (await dbGet("agenda/vvv", at, fetchFn)) || {};
  if (!force && meta.lastSync && now - meta.lastSync < VVV_EVERY_MS) return { skipped: true };
  const r = await fetchFn(VVV_ICS, { headers: { "User-Agent": "OnzeAgenda/1.0", Accept: "text/calendar" } });
  if (!r.ok) throw new Error(`VVV feed: ${r.status}`);
  const matches = parseVvvIcs(await r.text(), now);
  if (!matches.length) throw new Error("VVV feed: geen wedstrijden gevonden");
  const appts = (await dbGet("agenda/shared/appointments", at, fetchFn)) || {};
  const hidden = meta.hidden || {};
  const patch = {};
  let added = 0, updated = 0;
  for (const mt of matches) {
    const cur = appts[mt.key];
    if (!cur) {
      if (hidden[mt.matchId]) continue;              // zelf verwijderd → niet terugzetten
      patch[mt.key] = {
        id: mt.key, date: mt.date, time: mt.time, desc: mt.title, title: mt.title,
        who: "samen", location: mt.location, reminder: null, source: "vvv",
        matchId: mt.matchId, matchUrl: mt.matchUrl, createdAt: new Date(now).toISOString()
      };
      added++;
    } else {
      const upd = {};
      if (cur.date !== mt.date) upd.date = mt.date;
      if ((cur.time || "") !== mt.time) upd.time = mt.time;
      if (cur.title !== mt.title) { upd.title = mt.title; upd.desc = mt.title; }
      if (cur.source !== "vvv") upd.source = "vvv";
      if (Object.keys(upd).length) {
        for (const [f, v] of Object.entries(upd)) patch[`${mt.key}/${f}`] = v;
        updated++;
      }
    }
  }
  await dbPatch("agenda/shared/appointments", patch, at, fetchFn);
  await dbPatch("agenda/vvv", { lastSync: now, lastCount: matches.length }, at, fetchFn);
  return { matches: matches.length, added, updated };
}

// ── HTTP: /test (testmelding) en / (status) ─────────────────────
const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json", ...cors }
});

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCheck(env).then(r => console.log("check", JSON.stringify(r))).catch(e => console.log("fout", e.message)));
    ctx.waitUntil(syncVvv(env).then(r => { if (!r.skipped) console.log("vvv", JSON.stringify(r)); }).catch(e => console.log("vvv fout", e.message)));
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    try {
      if (url.pathname === "/test" && req.method === "POST") {
        const { token } = await req.json();
        if (!token) return json({ ok: false, error: "token ontbreekt" }, 400);
        const at = await getAccessToken(env);
        const tokens = (await dbGet("agenda/push/tokens", at, fetch)) || {};
        if (!Object.values(tokens).some(t => t && t.token === token)) return json({ ok: false, error: "toestel niet geregistreerd" }, 403);
        const res = await sendFcm(token, { title: "🔔 Testmelding", body: "Pushmeldingen werken op dit toestel!", tag: "test" }, at, fetch);
        return json(res, res.ok ? 200 : 502);
      }
      if (url.pathname === "/widget" && req.method === "GET") {
        const k = url.searchParams.get("k") || "";
        if (!/^[A-Za-z0-9_-]{20,64}$/.test(k)) return json({ ok: false, error: "ongeldige code" }, 403);
        const at = await getAccessToken(env);
        const key = await dbGet(`agenda/widget/keys/${k}`, at, fetch);
        if (!key) return json({ ok: false, error: "widget niet gekoppeld" }, 403);
        const shared = (await dbGet("agenda/shared", at, fetch)) || {};
        const out = widgetItems(shared, Date.now());
        return new Response(JSON.stringify({ ok: true, ...out }), {
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        });
      }
      if (url.pathname === "/vvv" && req.method === "GET") {
        const at = await getAccessToken(env);
        const meta = (await dbGet("agenda/vvv", at, fetch)) || {};
        return json({ ok: true, lastSync: meta.lastSync ? new Date(meta.lastSync).toISOString() : null, count: meta.lastCount || 0 });
      }
      if (url.pathname === "/") {
        return json({ ok: true, service: "onze-agenda-push", configured: !!env.FIREBASE_SA });
      }
      return json({ ok: false, error: "niet gevonden" }, 404);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  }
};
