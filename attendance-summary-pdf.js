import { readFile } from "node:fs/promises";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", dateStyle: "long", timeStyle: "short" });
const number = new Intl.NumberFormat("en-GB");
const count = value => Number.isSafeInteger(value) && value >= 0 ? number.format(value) : "0";
const esc = value => String(value).replace(/[^\x20-\x7e]/g, " ").replace(/[\\()]/g, "\\$&");
const t = (x,y,value,font="F1",size=11,color="0.18 0.21 0.27") => `${color} rg BT /${font} ${size} Tf ${x} ${y} Td (${esc(value)}) Tj ET`;
const line = (y) => `0.89 0.89 0.87 RG 0.7 w 50 ${y} m 545 ${y} l S`;
const block = (x,y,w,h,color) => `${color} rg ${x} ${y} ${w} ${h} re f`;
const when = value => Number.isNaN(new Date(value).getTime()) ? "Unavailable" : date.format(new Date(value));
export const reportText = (r) => [
  "Prayer Army International | Attendance summary",
  "Service scheduled start: " + when(r.starts_at) + " (Ghana time)",
  "Register officially closed: " + when(r.closed_at) + " (Ghana time)",
  "",
  "Confirmed roster marks",
  "Present (on time): " + count(r.present),
  "Late: " + count(r.late),
  "Confirmed present, including late: " + count(r.present + r.late),
  "Unnamed guests entered by staff: " + count(r.guest_count),
  "",
  "Self-reported entrance tablet arrivals (not verified roster marks)",
  "Arrivals: " + count(r.arrivals) + " | People reported: " + count(r.headcount),
  "Adult men: " + count(r.adult_men) + " | Adult women: " + count(r.adult_women) +
    " | Children: " + count(r.children) + " | Not specified: " + count(r.unspecified),
  "",
  "The sources may overlap; do not add them together. No individual attendance details are included.",
].join("\n");

export async function attendanceSummaryPdf(r) {
  // Only the unchanged round mark bundled from the authoritative public site. No remote fetches or operator-supplied paths.
  const logo = await readFile(new URL("./assets/images/prayer-army-report-logo.jpg", import.meta.url));
  const rows = [
    [552,"Present (on time)",r.present],[530,"Late",r.late],[508,"Confirmed present, including late",r.present+r.late],
    [486,"Unnamed guests entered by staff",r.guest_count],
    [392,"Arrivals",r.arrivals],[370,"People reported",r.headcount],
    [348,"Adult men",r.adult_men],[326,"Adult women",r.adult_women],
    [304,"Children",r.children],[282,"Not specified",r.unspecified],
  ].flatMap(([y,label,value]) => [line(y-9),t(55,y,label),t(475,y,count(value),"F2")]);
  const content = Buffer.from([
    block(0,0,595,842,"0.99 0.98 0.97"), block(0,644,595,198,"0.063 0.141 0.227"),
    "q 71 0 0 71 53 740 cm /Logo Do Q",
    t(154,780,"PRAYER ARMY INTERNATIONAL","F2",15,"1 1 1"),
    t(154,758,"Upper West Region, Ghana","F1",10,"0.93 0.87 0.74"),
    block(44,723,507,1,"0.31 0.39 0.48"),
    t(44,688,"Service attendance summary","F2",27,"1 1 1"),
    t(44,663,"CHURCH MANAGEMENT","F2",9,"0.84 0.72 0.45"),
    t(50,609,"SCHEDULED START","F2",9),t(50,591,when(r.starts_at) + " (Ghana time)"),
    t(307,609,"OFFICIAL CLOSE","F2",9),t(307,591,when(r.closed_at) + " (Ghana time)"),
    block(50,457,495,18,"0.96 0.94 0.89"),
    t(55,463,"Counts above: confirmed roster marks and staff-entered unnamed guests.","F2",9),
    t(50,427,"Self-reported entrance tablet arrivals","F2",17),
    t(50,407,"Not verified roster marks. The same people may appear in both sources.","F1",10),
    ...rows,
    t(50,231,"Do not add the reported gate total to confirmed attendance.","F2",10),
    t(50,211,"No names, ages or contact details appear in the attendance figures.","F1",10),
    block(44,125,507,43,"0.95 0.94 0.91"),
    t(55,152,"Prepared by: Prayer Army International | Church Management","F2",9),
    t(55,136,"Email sender: info@prayerarmyinternational.com","F1",9),
    t(297,136,"Recipient: prayerarmyinternational@gmail.com","F1",9),
    line(111),t(44,88,"prayerarmyinternational.com","F2",10),
    t(44,69,"Contact: prayerarmyinternational@gmail.com","F1",9),
    t(463,69,"Ghana time | 1 / 1","F1",8),
  ].join("\n"));
  const stream = (data, extra="") => Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${extra} >>\nstream\n`), data, Buffer.from("\nendstream"),
  ]);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Logo 6 0 R >> >> /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    stream(logo, "/Type /XObject /Subtype /Image /Width 413 /Height 413 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"),
    stream(content),
  ];
  const pieces = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n","latin1")], offsets = [0];
  let cursor = pieces[0].length;
  objects.forEach((object, i) => {
    offsets.push(cursor);
    const piece = Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),Buffer.from(object),Buffer.from("\nendobj\n")]);
    pieces.push(piece);
    cursor += piece.length;
  });
  pieces.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => `${String(offset).padStart(10,"0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`));
  return Buffer.concat(pieces);
}
