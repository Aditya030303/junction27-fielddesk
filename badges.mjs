import QRCode from "qrcode";
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
const logo = fileURLToPath(new URL("./public/logo-light.png", import.meta.url));
function drawBadge(pdf, id, index) {
  const x = 52 + (index % 2) * 246,
    y = 28 + (Math.floor(index / 2) % 5) * 157;
  pdf.save().translate(x, y);
  pdf.lineWidth(0.45).strokeColor("#888888").rect(0, 0, 243, 153).stroke();
  pdf.image(logo, 15, 8, { width: 171 });
  pdf.rect(16, 74, 22, 3).fill("#00BCB7");
  pdf
    .fillColor("#2C2B31")
    .font("Helvetica-Bold")
    .fontSize(14)
    .text("PARTICIPANT", 16, 88, { lineBreak: false });
  pdf
    .font("Courier")
    .fontSize(11)
    .text(id.slice(0, 4) + " " + id.slice(4), 16, 118, { lineBreak: false });
  pdf.translate(168, 84);
}

export function printCards(res, { codes, id: batch, format }) {
  const qrOnly = format === "qr";
  const perPage = qrOnly ? 35 : 10;
  const pdf = new PDFDocument({
    autoFirstPage: false,
    margin: 0,
    info: { Title: qrOnly ? "QR codes" : "Junction 27 | Participant cards" },
  });
  res
    .type("pdf")
    .attachment(
      (qrOnly ? "junction27-qr-" : "junction27-batch-") + batch + ".pdf",
    );
  pdf.pipe(res);
  codes.forEach((id, index) => {
    const slot = index % perPage;
    if (slot === 0) pdf.addPage({ size: "A4", margin: 0 });
    const unit = qrOnly ? 3.6 : 2.55;
    if (qrOnly) {
      const x = (((slot % 5) + 0.5) * pdf.page.width) / 5;
      const y = ((Math.floor(slot / 5) + 0.5) * pdf.page.height) / 7;
      const half = (21 * unit) / 2;
      pdf.save().translate(x - half, y - half);
    } else {
      drawBadge(pdf, id, slot);
    }
    const qr = QRCode.create(id, {
      version: 1,
      errorCorrectionLevel: "M",
    }).modules;

    pdf.fillColor("#000000");
    for (let r = 0; r < 21; r++)
      for (let c = 0; c < 21; c++)
        if (qr.get(r, c)) pdf.rect(c * unit, r * unit, unit, unit);
    pdf.fill().restore();
  });
  pdf.end();
}
