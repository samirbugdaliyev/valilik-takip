// İstanbul Valiliği basın açıklamalarını tarar; "eğitime ara verildi" kararlarını yakalar.
export const VALILIK_LISTE = "https://www.istanbul.gov.tr/basin-aciklamalari";
export const valilikAdres = (yil, no) => `https://www.istanbul.gov.tr/basin-aciklamasi-${yil}-${no}`;
export const OKUL_ILCE = "Maltepe";

const ILCELER = ["Adalar", "Arnavutköy", "Ataşehir", "Avcılar", "Bağcılar", "Bahçelievler", "Bakırköy", "Başakşehir", "Bayrampaşa", "Beşiktaş", "Beykoz", "Beylikdüzü", "Beyoğlu", "Büyükçekmece", "Çatalca", "Çekmeköy", "Esenler", "Esenyurt", "Eyüpsultan", "Fatih", "Gaziosmanpaşa", "Güngören", "Kadıköy", "Kağıthane", "Kartal", "Küçükçekmece", "Maltepe", "Pendik", "Sancaktepe", "Sarıyer", "Silivri", "Sultanbeyli", "Sultangazi", "Şile", "Şişli", "Tuzla", "Ümraniye", "Üsküdar", "Zeytinburnu"];
const AYLAR = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
const VARLIK = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", Ccedil: "Ç", ccedil: "ç", Uuml: "Ü", uuml: "ü", Ouml: "Ö", ouml: "ö", Icirc: "Î", icirc: "î", Acirc: "Â", acirc: "â", ucirc: "û", Ucirc: "Û" };

export function metneCevir(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|h\d|br)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => VARLIK[n] ?? m)
    .replace(/[ \t\r]+/g, " ")
    .replace(/\s*\n\s*/g, "\n");
}

export function listeNumaralari(html) {
  const set = new Map();
  for (const m of html.matchAll(/basin-aciklamasi-(\d{4})-0*(\d+)/g)) set.set(`${m[1]}-${+m[2]}`, { yil: +m[1], no: +m[2] });
  return [...set.values()].sort((a, b) => b.yil - a.yil || b.no - a.no);
}

const kucuk = (s) => s.toLocaleLowerCase("tr");

// Döner: null (eğitimle ilgili karar değil) ya da karar özeti
export function kararAnaliz(html) {
  // Hız için: tüm sayfayı değil, yalnızca "ara veril / tatil edil" geçen bölgenin çevresini işle.
  const i = html.search(/ara veril|tatil edil/i);
  if (i < 0) return null;
  const bas = html.lastIndexOf("<p", i);
  const metin = metneCevir(html.slice(Math.max(0, Math.min(bas >= 0 ? bas : i, i) - 3000), i + 1500));
  const paragraflar = metin.split("\n").map((p) => p.trim()).filter((p) => p.length > 40);
  const p = paragraflar.find((x) => /ara veril|tatil edil/i.test(x) && /eğitim|öğretim|okul/i.test(x));
  if (!p) return null;
  const kk = kucuk(p);
  const ilceler = ILCELER.filter((i) => kk.includes(kucuk(i)));
  const genel = ilceler.length === 0;
  const okulIlcesi = genel || ilceler.includes(OKUL_ILCE);
  const anaokulu = /okul öncesi|anaokul|tüm okullar|bütün eğitim kurumlar|tüm eğitim kurumlar/i.test(p);
  const tarihler = [...kk.matchAll(new RegExp(`(\\d{1,2})\\s+(${AYLAR.join("|")})\\s+(\\d{4})`, "g"))].map((m) => `${m[3]}-${String(AYLAR.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  const yarimGun = /saat\s*\d{1,2}[.:]\d{2}.{0,20}(itibaren|sonra)|öğleden sonra/i.test(p);
  return { paragraf: p.length > 600 ? p.slice(0, 600) + "…" : p, ilceler, genel, okulIlcesi, anaokulu, tarihler, yarimGun };
}

const tarihYaz = (iso) => {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });
};

export function kararMetni(k, okulKarariUygular) {
  const kapsam = k.genel ? "İstanbul genelinde" : k.ilceler.length === 1 ? `${k.ilceler[0]} ilçesinde` : `${k.ilceler.join(", ")} ilçelerinde`;
  const gun = k.tarihler.length ? (k.tarihler.length > 1 && k.tarihler[0] !== k.tarihler[k.tarihler.length - 1] ? `${tarihYaz(k.tarihler[0])} ile ${tarihYaz(k.tarihler[k.tarihler.length - 1])} arasında` : tarihYaz(k.tarihler[0])) : "";
  const ozet = `${kapsam}${gun ? ` ${gun}${gun.endsWith("arasında") ? "" : " günü"}` : ""} okullarda eğitime ara verildi${k.yarimGun ? " (belirli bir saatten itibaren)" : ""}.`;
  const okul = !k.okulIlcesi
    ? "Bu karar Maltepe'yi kapsamıyor."
    : okulKarariUygular === true
      ? "Sevgi Anaokulu da bu kararı uygular: okulumuz kapalı."
      : "Sevgi Anaokulu'nun durumu okul tarafından ayrıca duyurulacak.";
  return { baslik: k.okulIlcesi ? "Valilik kararı: okullarda eğitime ara" : "Valilik kararı (Maltepe dışı)", ozet, okul };
}
