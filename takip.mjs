// İstanbul Valiliği basın açıklamalarını tarar; "okullarda eğitime ara verildi" kararlarını
// Sevgi Anaokulu sitesine iletir. Şifre/anahtar taşımaz: GitHub'ın OIDC kimlik belgesiyle doğrulanır.
import https from "node:https";
import tls from "node:tls";
import crypto from "node:crypto";
import fs from "node:fs";
import { VALILIK_LISTE, valilikAdres, listeNumaralari, kararAnaliz, kararMetni } from "./valilik.mjs";

const SITE = process.env.SITE || "https://sevgianaokulu.com.tr";
const DURUM_DOSYASI = "gorulen.json";
const UA = { "user-agent": "SevgiAnaokulu-DuyuruTakip/1.0 (+https://sevgianaokulu.com.tr)", accept: "text/html" };

// Valilik sunucusu ara sertifikayı göndermiyor; tarayıcıların yaptığı gibi sertifikadaki
// "CA Issuers" adresinden indirip zinciri tamamlıyoruz. Doğrulama kapatılmaz.
let ara = null;
async function araSertifika(host) {
  if (ara) return ara;
  const uri = await new Promise((coz, red) => {
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
      const c = s.getPeerCertificate(); s.end();
      const u = c?.infoAccess?.["CA Issuers - URI"]?.[0];
      u ? coz(u) : red(new Error("CA Issuers adresi yok"));
    });
    s.setTimeout(8000, () => { s.destroy(); red(new Error("TLS zaman aşımı")); });
    s.on("error", red);
  });
  const ham = Buffer.from(await (await fetch(uri)).arrayBuffer());
  const x = new crypto.X509Certificate(ham.toString("latin1").includes("BEGIN CERTIFICATE") ? ham.toString() : ham);
  if (!x.ca) throw new Error("İndirilen sertifika CA değil");
  return (ara = x.toString());
}
function metin(url, ca) {
  return new Promise((coz, red) => {
    const i = https.get(url, { headers: UA, ca, timeout: 15000 }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return coz(metin(new URL(r.headers.location, url).href, ca)); }
      if (r.statusCode !== 200) { r.resume(); return red(new Error(`${url} → ${r.statusCode}`)); }
      const p = []; r.on("data", (d) => p.push(d)); r.on("end", () => coz(Buffer.concat(p).toString("utf8"))); r.on("error", red);
    });
    i.on("timeout", () => i.destroy(new Error("zaman aşımı"))); i.on("error", red);
  });
}
async function getir(url) {
  try { return await metin(url); }
  catch (e) {
    if (!/UNABLE_TO_VERIFY_LEAF_SIGNATURE|first certificate|UNABLE_TO_GET_ISSUER_CERT/i.test(String(e?.code || e?.message))) throw e;
    return metin(url, [...tls.rootCertificates, await araSertifika(new URL(url).hostname)]);
  }
}

async function oidcBelgesi() {
  const u = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, t = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!u || !t) throw new Error("OIDC izni yok (workflow'da id-token: write gerekli)");
  const r = await fetch(`${u}&audience=sevgianaokulu`, { headers: { authorization: `bearer ${t}` } });
  return (await r.json()).value;
}

const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const gorulen = new Set(fs.existsSync(DURUM_DOSYASI) ? JSON.parse(fs.readFileSync(DURUM_DOSYASI, "utf8")) : []);
const liste = listeNumaralari(await getir(VALILIK_LISTE)).slice(0, 8);
if (!liste.length) { console.log("Liste boş — sayfa yapısı değişmiş olabilir"); process.exit(1); }
let degisti = false;
for (const x of liste) {
  const id = `${x.yil}-${x.no}`;
  if (gorulen.has(id)) continue;
  const k = kararAnaliz(await getir(valilikAdres(x.yil, x.no)));
  let bitti = true;
  if (k) {
    const son = k.tarihler.length ? k.tarihler[k.tarihler.length - 1] : null;
    if (son && son < bugun) console.log(id, "eski karar, atlandı");
    else {
      const m = kararMetni(k, null);
      const govde = { id, ...m, paragraf: k.paragraf, kaynak: valilikAdres(x.yil, x.no), okulIlcesi: k.okulIlcesi, tarihler: k.tarihler };
      const r = await fetch(`${SITE}/api/valilik`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await oidcBelgesi()}` }, body: JSON.stringify(govde) });
      console.log(id, "gönderildi", r.status, await r.text());
      if (!r.ok) bitti = false; // site cevap vermediyse sonraki çalışmada tekrar denensin
    }
  } else console.log(id, "okul kararı değil");
  if (bitti) { gorulen.add(id); degisti = true; }
}
if (degisti) fs.writeFileSync(DURUM_DOSYASI, JSON.stringify([...gorulen].slice(-80), null, 1) + "\n");
console.log("Tamam. İncelenen:", liste.map((x) => `${x.yil}-${x.no}`).join(", "));
