import QRCode from "qrcode";
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
const logo = fileURLToPath(new URL("./public/logo-light.png", import.meta.url));
const humanId = (id) => id.slice(0, 4) + " " + id.slice(4);
const batchDate = (created) =>
  created
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(created)
    : "";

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
    .text(humanId(id), 16, 118, { lineBreak: false });
  pdf
    .font("Helvetica-Bold")
    .fontSize(8)
    .fillColor("#5A5A63")
    .text("Junction 2027", 16, 136, { lineBreak: false });
  pdf.translate(168, 84);
}

export function printCards(res, { codes, id: batch, format, created }) {
  const qrOnly = format === "qr";
  const perPage = qrOnly ? 35 : 10;
  const shortBatch = String(batch || "").slice(0, 8);
  const pdf = new PDFDocument({
    autoFirstPage: false,
    margin: 0,
    info: {
      Title: qrOnly
        ? "Junction 2027 | QR codes"
        : "Junction 2027 | Participant cards",
    },
  });
  res
    .type("pdf")
    .attachment(
      (qrOnly ? "junction2027-qr-" : "junction2027-batch-") + batch + ".pdf",
    );
  pdf.pipe(res);
  codes.forEach((id, index) => {
    const slot = index % perPage;
    if (slot === 0) {
      pdf.addPage({ size: "A4", margin: 0 });
      if (qrOnly) {
        const date = batchDate(created);
        pdf
          .fillColor("#2C2B31")
          .font("Helvetica-Bold")
          .fontSize(10)
          .text(
            "Junction 2027  ·  Batch " +
              shortBatch +
              (date ? "  ·  " + date : ""),
            0,
            9,
            { width: pdf.page.width, align: "center", lineBreak: false },
          );
      }
    }
    const unit = qrOnly ? 3.6 : 2.55;
    if (qrOnly) {
      // 5x7 grid below the batch header, with dashed cut guides per cell
      // and the human-readable card ID printed under each QR code.
      const header = 26;
      const cellW = pdf.page.width / 5;
      const cellH = (pdf.page.height - header) / 7;
      const cellX = (slot % 5) * cellW;
      const cellY = header + Math.floor(slot / 5) * cellH;
      pdf
        .save()
        .lineWidth(0.4)
        .strokeColor("#BBBBBB")
        .dash(3, { space: 3 })
        .rect(cellX + 2, cellY + 2, cellW - 4, cellH - 4)
        .stroke()
        .restore();
      const qrSize = 21 * unit;
      const x = cellX + (cellW - qrSize) / 2;
      const y = cellY + (cellH - qrSize - 16) / 2;
      pdf
        .fillColor("#2C2B31")
        .font("Courier-Bold")
        .fontSize(10)
        .text(humanId(id), cellX, y + qrSize + 4, {
          width: cellW,
          align: "center",
          lineBreak: false,
        });
      pdf.save().translate(x, y);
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
