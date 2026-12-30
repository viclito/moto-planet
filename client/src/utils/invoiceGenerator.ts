import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ServiceJobDto, ShopSettingsDto } from '../net/motoNet';

export interface InvoicePhoto {
  id: string;
  name: string;
  dataUrl: string;
}

export interface InvoiceShopInfo {
  shopName: string;
  shopNameTamil: string;
  proprietorName: string;
  location: string;
  phone: string;
  currency: string;
  gstEnabled: boolean;
  gstPercent: number;
}

const ORANGE = '#FF7A1A';
const ORANGE_BURNT = '#B34700';
const CARBON = '#141414';
const CARBON_SOFT = '#262626';
const INK = '#141414';
const INK_MUTED = '#666662';
const CANVAS = '#F6F6F5';
const BORDER = '#E4E4E0';
const GREEN = '#15803D';
const GREEN_BG = '#E8F8EE';
const AMBER = '#8A5A00';
const AMBER_BG = '#FFF8E6';

export function buildShopInfo(settings: ShopSettingsDto | null, fallbackCurrency: string): InvoiceShopInfo {
  return {
    shopName: settings?.shopName?.trim() || 'Moto Planet — Work & Service',
    shopNameTamil: settings?.shopNameTamil?.trim() || 'மோட்டோ பிளானட்',
    proprietorName: settings?.proprietorName?.trim() ? `Prop. ${settings.proprietorName.trim()}` : 'Prop. J. Vigin',
    location: settings?.location?.trim() || 'Keezh Pammam, Marthandam, Tamil Nadu',
    phone: settings?.phoneWhatsapp?.trim() || '+91 63820 73358',
    currency: settings?.currencySymbol?.trim() || fallbackCurrency || '₹',
    gstEnabled: Boolean(settings?.gstEnabled),
    gstPercent: Number(settings?.gstPercent ?? 0),
  };
}

function fmtPdfMoney(val: number): string {
  return `Rs. ${Math.round(val).toLocaleString('en-IN')}`;
}

function fmtUiMoney(currency: string, val: number): string {
  return `${currency}${Math.round(val).toLocaleString('en-IN')}`;
}

function fmtDateTime(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function safeFileSlug(val: string | null | undefined): string {
  return (val ?? 'bill').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase() || 'BILL';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

let cachedLogoDataUrl: string | null = null;

async function getLogoPngDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const img = await loadImage('/mp-logo-mark.svg');
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    cachedLogoDataUrl = canvas.toDataURL('image/png');
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  if (!words.length || !words[0]) return [];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

export async function generateInvoicePdfBlob(
  job: ServiceJobDto,
  settings: ShopSettingsDto | null,
  fallbackCurrency: string,
  photos: InvoicePhoto[] = []
): Promise<{ blob: Blob; filename: string }> {
  const shop = buildShopInfo(settings, fallbackCurrency);
  const [{ jsPDF }, logoUrl] = await Promise.all([import('jspdf'), getLogoPngDataUrl()]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;

  const partsSum = job.items
    .filter((i) => i.itemType === 'PART')
    .reduce((acc, i) => acc + Number(i.lineTotal), 0);
  const laborSum = job.items
    .filter((i) => i.itemType === 'LABOR')
    .reduce((acc, i) => acc + Number(i.lineTotal), 0);
  const discountAmount = Number(job.discountAmount ?? 0);
  const gstAmount = Number(job.gstAmount ?? 0);
  const totalBill = Number(job.totalAmount ?? 0);
  const hasEstimate = job.estimatedCost != null && Number(job.estimatedCost) > 0;
  const payLabel = job.paymentStatus === 'PAID'
    ? `PAID${job.paymentMethod ? ` (${job.paymentMethod})` : ''}`
    : job.paymentStatus;

  // --- Header Band (Carbon Black + Orange Accent Stripe) ---
  doc.setFillColor(20, 20, 20);
  doc.rect(0, 0, pageW, 40, 'F');
  doc.setFillColor(255, 122, 26);
  doc.rect(0, 40, pageW, 2.2, 'F');

  let textX = margin;
  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', margin, 8, 22, 22);
    textX = margin + 27;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(shop.shopName, textX, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(215, 215, 210);
  doc.text(`${shop.proprietorName}  |  ${shop.phone}`, textX, 22.5);
  doc.text(shop.location, textX, 28);

  // Right side: INVOICE & status badge
  doc.setTextColor(255, 122, 26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('SERVICE INVOICE', pageW - margin, 14, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13.5);
  doc.text(`#${job.jobCode}`, pageW - margin, 21, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(205, 205, 200);
  doc.text(fmtDateTime(job.deliveredAt ?? job.updatedAt ?? job.receivedAt), pageW - margin, 26.8, { align: 'right' });

  // Payment badge pill inside header
  const badgeColor: [number, number, number] =
    job.paymentStatus === 'PAID'
      ? [22, 163, 74]
      : job.paymentStatus === 'PARTIAL'
        ? [217, 119, 6]
        : [100, 100, 96];
  doc.setFillColor(...badgeColor);
  const badgeW = Math.max(24, doc.getTextWidth(payLabel) + 10);
  doc.roundedRect(pageW - margin - badgeW, 30.2, badgeW, 6.4, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(payLabel, pageW - margin - badgeW / 2, 34.5, { align: 'center' });

  // --- 2-Column Info Cards (Customer & Vehicle) ---
  let y = 50;
  const colGap = 6;
  const colW = (contentW - colGap) / 2;

  doc.setFillColor(246, 246, 245);
  doc.setDrawColor(228, 228, 224);
  doc.roundedRect(margin, y, colW, 28, 3, 3, 'FD');
  doc.roundedRect(margin + colW + colGap, y, colW, 28, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(179, 71, 0);
  doc.text('BILLED TO', margin + 5, y + 6.5);

  doc.setTextColor(20, 20, 20);
  doc.setFontSize(11.5);
  doc.text(job.customerName || 'Walk-in Customer', margin + 5, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(80, 80, 76);
  doc.text(job.customerPhone ? `Phone: ${job.customerPhone}` : 'Phone: -', margin + 5, y + 19);
  doc.text(`Job Status: ${job.status.replace(/_/g, ' ')}`, margin + 5, y + 24);

  const rx = margin + colW + colGap + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(179, 71, 0);
  doc.text('VEHICLE DETAILS', rx, y + 6.5);

  doc.setTextColor(20, 20, 20);
  doc.setFontSize(11.5);
  doc.text(job.vehicleLabel || 'Motorcycle', rx, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(80, 80, 76);
  doc.text(`Reg. No: ${job.plateNumber || job.jobCode}`, rx, y + 19);
  doc.text(`Mechanic: ${job.assignedMechanicName || shop.proprietorName}`, rx, y + 24);

  y += 34;

  // --- Work Requested Box ---
  const notesStr = (job.description?.trim() ? job.description : job.title) || 'General Service';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const noteLines = doc.splitTextToSize(notesStr, contentW - 10) as string[];
  const notesH = Math.max(14, 9 + noteLines.length * 4.5);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(228, 228, 224);
  doc.roundedRect(margin, y, contentW, notesH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(102, 102, 98);
  doc.text('WORK REQUESTED / NOTES', margin + 5, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 30, 28);
  doc.text(noteLines, margin + 5, y + 10.5);

  y += notesH + 7;

  // --- Itemized Table ---
  const colX = {
    idx: margin + 3,
    desc: margin + 12,
    type: margin + 104,
    qty: margin + 126,
    rate: margin + 150,
    amt: margin + contentW - 3,
  };

  function drawTableHeader(topY: number) {
    doc.setFillColor(20, 20, 20);
    doc.roundedRect(margin, topY, contentW, 8.5, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('#', colX.idx, topY + 5.7);
    doc.text('DESCRIPTION', colX.desc, topY + 5.7);
    doc.text('TYPE', colX.type, topY + 5.7);
    doc.text('QTY', colX.qty, topY + 5.7, { align: 'right' });
    doc.text('RATE', colX.rate, topY + 5.7, { align: 'right' });
    doc.text('AMOUNT', colX.amt, topY + 5.7, { align: 'right' });
    return topY + 8.5;
  }

  y = drawTableHeader(y);

  if (job.items.length === 0) {
    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(234, 234, 232);
    doc.rect(margin, y, contentW, 12, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(120, 120, 114);
    doc.text('No itemized charges added yet.', pageW / 2, y + 7.5, { align: 'center' });
    y += 12;
  } else {
    job.items.forEach((item, index) => {
      const descLines = doc.splitTextToSize(item.label || 'Item', 88) as string[];
      const rowH = Math.max(9.2, descLines.length * 4.4 + 4);
      if (y + rowH > pageH - 58) {
        doc.addPage();
        y = drawTableHeader(16);
      }
      if (index % 2 === 1) {
        doc.setFillColor(249, 249, 248);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.setDrawColor(234, 234, 232);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(102, 102, 98);
      doc.text(String(index + 1), colX.idx, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(20, 20, 20);
      doc.text(descLines, colX.desc, y + 5.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(item.itemType === 'LABOR' ? 138 : 179, item.itemType === 'LABOR' ? 90 : 71, 0);
      doc.text(item.itemType === 'LABOR' ? 'LABOR' : 'PART', colX.type, y + 5.8);

      doc.setFontSize(8.8);
      doc.setTextColor(40, 40, 38);
      doc.text(String(item.quantity), colX.qty, y + 5.8, { align: 'right' });
      doc.text(fmtPdfMoney(Number(item.unitPrice)), colX.rate, y + 5.8, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(20, 20, 20);
      doc.text(fmtPdfMoney(Number(item.lineTotal)), colX.amt, y + 5.8, { align: 'right' });
      y += rowH;
    });
  }

  y += 7;
  if (y > pageH - 68) {
    doc.addPage();
    y = 20;
  }

  // --- Summary Totals Box (Right) + Tracking Note (Left) ---
  const boxW = 78;
  const boxX = margin + contentW - boxW;
  let ty = y + 4;

  // Left: Expected Estimate / Tracking / Notes
  if (job.trackingUrl) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(179, 71, 0);
    doc.text('LIVE TRACKING LINK', margin, ty + 2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(60, 60, 56);
    const linkLines = doc.splitTextToSize(job.trackingUrl, contentW - boxW - 10) as string[];
    doc.text(linkLines, margin, ty + 7);
    ty += linkLines.length * 4 + 8;
  }

  if (hasEstimate) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(102, 102, 98);
    doc.text('INITIAL ESTIMATE', margin, ty + 2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(179, 71, 0);
    doc.text(fmtPdfMoney(Number(job.estimatedCost)), margin, ty + 7.2);
  }

  // Right: Breakdown lines
  let ryTotal = y;
  doc.setFillColor(246, 246, 245);
  doc.setDrawColor(228, 228, 224);
  const linesCount = 2 + (discountAmount > 0 ? 1 : 0) + (gstAmount > 0 ? 1 : 0);
  const breakdownH = linesCount * 7 + 17;
  doc.roundedRect(boxX, ryTotal, boxW, breakdownH, 3, 3, 'FD');
  ryTotal += 6.5;

  const drawSumRow = (lbl: string, val: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(90, 90, 86);
    doc.text(lbl, boxX + 5, ryTotal);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    doc.text(val, boxX + boxW - 5, ryTotal, { align: 'right' });
    ryTotal += 7;
  };

  drawSumRow('Parts Subtotal', fmtPdfMoney(partsSum));
  drawSumRow('Labor Subtotal', fmtPdfMoney(laborSum));
  if (discountAmount > 0) {
    drawSumRow('Discount', `-${fmtPdfMoney(discountAmount)}`);
  }
  if (gstAmount > 0) {
    const gstLabel = shop.gstPercent > 0 ? `GST (${shop.gstPercent}%)` : 'GST';
    drawSumRow(gstLabel, fmtPdfMoney(gstAmount));
  }

  // Carbon Grand Total Strip
  const totalStripY = y + breakdownH - 12;
  doc.setFillColor(20, 20, 20);
  doc.roundedRect(boxX, totalStripY, boxW, 12, 2.5, 2.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 122, 26);
  doc.text('GRAND TOTAL', boxX + 5, totalStripY + 7.5);
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(fmtPdfMoney(totalBill), boxX + boxW - 5, totalStripY + 7.6, { align: 'right' });

  // --- Optional Service Proof Photos Page ---
  if (photos.length > 0) {
    doc.addPage();
    doc.setFillColor(20, 20, 20);
    doc.rect(0, 0, pageW, 20, 'F');
    doc.setFillColor(255, 122, 26);
    doc.rect(0, 20, pageW, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(`SERVICE PHOTOS — #${job.jobCode}`, margin, 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(200, 200, 195);
    doc.text(`${job.vehicleLabel ?? 'Bike'} · ${job.plateNumber ?? job.jobCode}`, pageW - margin, 12.5, { align: 'right' });

    const photoGap = 8;
    const cellW = (contentW - photoGap) / 2;
    const cellH = 68;
    let px = margin;
    let py = 30;

    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      if (py + cellH + 10 > pageH - 20) {
        doc.addPage();
        py = 18;
      }
      doc.setFillColor(246, 246, 245);
      doc.setDrawColor(228, 228, 224);
      doc.roundedRect(px, py, cellW, cellH + 7, 2.5, 2.5, 'FD');

      try {
        const format = photo.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        doc.addImage(photo.dataUrl, format, px + 2, py + 2, cellW - 4, cellH - 2, undefined, 'FAST');
      } catch {
        // skip unreadable image gracefully
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(90, 90, 86);
      const caption = photo.name.length > 34 ? `${photo.name.slice(0, 32)}...` : photo.name;
      doc.text(`Photo ${i + 1}: ${caption}`, px + 3, py + cellH + 4.5);

      if (i % 2 === 0) {
        px = margin + cellW + photoGap;
      } else {
        px = margin;
        py += cellH + 14;
      }
    }
  }

  // --- Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 224);
    doc.line(margin, pageH - 16, pageW - margin, pageH - 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(20, 20, 20);
    doc.text(`Thank you for choosing ${shop.shopName}!`, margin, pageH - 10.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(120, 120, 114);
    doc.text(`${shop.phone}  |  Page ${p} of ${totalPages}`, pageW - margin, pageH - 10.5, { align: 'right' });
  }

  const blob = doc.output('blob');
  const filename = `MotoPlanet-Invoice-${safeFileSlug(job.plateNumber || job.jobCode)}-${safeFileSlug(job.jobCode)}.pdf`;
  return { blob, filename };
}

export async function generateInvoiceImageBlob(
  job: ServiceJobDto,
  settings: ShopSettingsDto | null,
  fallbackCurrency: string
): Promise<{ blob: Blob; filename: string }> {
  const shop = buildShopInfo(settings, fallbackCurrency);
  const logoUrl = await getLogoPngDataUrl();
  const width = 1080;
  const pad = 60;
  const innerW = width - pad * 2;

  const partsSum = job.items
    .filter((i) => i.itemType === 'PART')
    .reduce((acc, i) => acc + Number(i.lineTotal), 0);
  const laborSum = job.items
    .filter((i) => i.itemType === 'LABOR')
    .reduce((acc, i) => acc + Number(i.lineTotal), 0);
  const discountAmount = Number(job.discountAmount ?? 0);
  const gstAmount = Number(job.gstAmount ?? 0);
  const totalBill = Number(job.totalAmount ?? 0);
  const hasEstimate = job.estimatedCost != null && Number(job.estimatedCost) > 0;
  const notesStr = (job.description?.trim() ? job.description : job.title) || 'General Service';

  // Measure pass using a temp canvas
  const mCanvas = document.createElement('canvas');
  const mCtx = mCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas unavailable');

  mCtx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const noteLines = wrapCanvasText(mCtx, notesStr, innerW - 56);
  const rowHeights = job.items.map((item) => {
    mCtx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    const lines = wrapCanvasText(mCtx, item.label || 'Item', 500);
    return Math.max(82, lines.length * 32 + 40);
  });

  const headerH = 252;
  const infoH = 216;
  const notesH = Math.max(96, 62 + noteLines.length * 34);
  const tableHeaderH = 62;
  const itemsH = job.items.length === 0 ? 110 : rowHeights.reduce((a, b) => a + b, 0);
  const summaryLines = 2 + (discountAmount > 0 ? 1 : 0) + (gstAmount > 0 ? 1 : 0) + (hasEstimate ? 1 : 0);
  const summaryH = summaryLines * 48 + 118;
  const trackingH = job.trackingUrl ? 90 : 0;
  const footerH = 120;

  const height = headerH + 40 + infoH + 28 + notesH + 34 + tableHeaderH + itemsH + 34 + summaryH + trackingH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Background
  ctx.fillStyle = CANVAS;
  ctx.fillRect(0, 0, width, height);

  // Header
  ctx.fillStyle = CARBON;
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, headerH, width, 10);

  let hx = pad;
  if (logoUrl) {
    try {
      const logoImg = await loadImage(logoUrl);
      ctx.drawImage(logoImg, pad, 56, 128, 128);
      hx = pad + 156;
    } catch {
      // skip logo if failed
    }
  }

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(shop.shopName, hx, 62);

  ctx.fillStyle = '#D4D4CE';
  ctx.font = '600 23px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${shop.proprietorName}  ·  ${shop.phone}`, hx, 114);
  ctx.fillText(shop.location, hx, 150);

  // Right invoice tag + status
  ctx.textAlign = 'right';
  ctx.fillStyle = ORANGE;
  ctx.font = '800 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('INVOICE', width - pad, 198);

  const payLabel = job.paymentStatus === 'PAID'
    ? `PAID${job.paymentMethod ? ` · ${job.paymentMethod}` : ''}`
    : job.paymentStatus;
  ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const badgeW = Math.max(132, ctx.measureText(payLabel).width + 38);
  const bx = width - pad - badgeW;
  drawRoundedRect(ctx, bx, 186, badgeW, 40, 20);
  ctx.fillStyle = job.paymentStatus === 'PAID' ? GREEN_BG : job.paymentStatus === 'PARTIAL' ? AMBER_BG : CARBON_SOFT;
  ctx.fill();
  ctx.fillStyle = job.paymentStatus === 'PAID' ? GREEN : job.paymentStatus === 'PARTIAL' ? AMBER : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(payLabel, bx + badgeW / 2, 196);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#A8A8A0';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(`#${job.jobCode}  ·  ${fmtDateTime(job.deliveredAt ?? job.updatedAt ?? job.receivedAt)}`, hx, 196);

  // Customer + Vehicle Card
  let y = headerH + 40;
  drawRoundedRect(ctx, pad, y, innerW, infoH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Vertical divider
  const midX = width / 2;
  ctx.beginPath();
  ctx.moveTo(midX, y + 28);
  ctx.lineTo(midX, y + infoH - 28);
  ctx.stroke();

  ctx.fillStyle = ORANGE_BURNT;
  ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('BILLED TO', pad + 34, y + 32);
  ctx.fillStyle = INK;
  ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText((job.customerName || 'Customer').slice(0, 22), pad + 34, y + 66);
  ctx.fillStyle = INK_MUTED;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(job.customerPhone || '-', pad + 34, y + 114);
  ctx.font = '700 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Status: ${job.status.replace(/_/g, ' ')}`, pad + 34, y + 156);

  ctx.fillStyle = ORANGE_BURNT;
  ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('VEHICLE', midX + 34, y + 32);
  ctx.fillStyle = INK;
  ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText((job.vehicleLabel || 'Motorcycle').slice(0, 22), midX + 34, y + 66);
  ctx.fillStyle = INK;
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText(job.plateNumber || job.jobCode, midX + 34, y + 114);
  ctx.fillStyle = INK_MUTED;
  ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Mechanic: ${(job.assignedMechanicName || shop.proprietorName).slice(0, 22)}`, midX + 34, y + 156);

  // Notes Card
  y += infoH + 28;
  drawRoundedRect(ctx, pad, y, innerW, notesH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.stroke();
  ctx.fillStyle = INK_MUTED;
  ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('WORK REQUESTED', pad + 28, y + 22);
  ctx.fillStyle = INK;
  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  noteLines.forEach((ln, idx) => ctx.fillText(ln, pad + 28, y + 52 + idx * 34));

  // Itemized Table Card
  y += notesH + 34;
  drawRoundedRect(ctx, pad, y, innerW, tableHeaderH + itemsH, 24);
  ctx.save();
  ctx.clip();

  ctx.fillStyle = CARBON;
  ctx.fillRect(pad, y, innerW, tableHeaderH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ITEM / SERVICE', pad + 28, y + 22);
  ctx.textAlign = 'right';
  ctx.fillText('QTY', width - pad - 210, y + 22);
  ctx.fillText('AMOUNT', width - pad - 28, y + 22);
  ctx.textAlign = 'left';

  let ry = y + tableHeaderH;
  if (job.items.length === 0) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(pad, ry, innerW, 110);
    ctx.fillStyle = INK_MUTED;
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No itemized charges added yet.', width / 2, ry + 44);
    ctx.textAlign = 'left';
    ry += 110;
  } else {
    job.items.forEach((item, idx) => {
      const rh = rowHeights[idx];
      ctx.fillStyle = idx % 2 === 1 ? '#FAFAF8' : '#FFFFFF';
      ctx.fillRect(pad, ry, innerW, rh);

      ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
      const lines = wrapCanvasText(ctx, item.label || 'Item', 500);
      ctx.fillStyle = INK;
      lines.forEach((ln, li) => ctx.fillText(ln, pad + 28, ry + 18 + li * 32));

      ctx.fillStyle = item.itemType === 'LABOR' ? AMBER : ORANGE_BURNT;
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillText(
        `${item.itemType} · ${fmtUiMoney(shop.currency, Number(item.unitPrice))} ea`,
        pad + 28,
        ry + 22 + lines.length * 32
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = INK_MUTED;
      ctx.font = '700 25px "JetBrains Mono", monospace';
      ctx.fillText(`×${item.quantity}`, width - pad - 210, ry + 26);

      ctx.fillStyle = INK;
      ctx.font = '800 27px "JetBrains Mono", monospace';
      ctx.fillText(fmtUiMoney(shop.currency, Number(item.lineTotal)), width - pad - 28, ry + 25);
      ctx.textAlign = 'left';

      if (idx < job.items.length - 1) {
        ctx.strokeStyle = BORDER;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pad, ry + rh);
        ctx.lineTo(width - pad, ry + rh);
        ctx.stroke();
      }
      ry += rh;
    });
  }
  ctx.restore();

  drawRoundedRect(ctx, pad, y, innerW, tableHeaderH + itemsH, 24);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Summary Card
  y = ry + 34;
  drawRoundedRect(ctx, pad, y, innerW, summaryH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.stroke();

  let sy = y + 26;
  const drawSummaryRow = (label: string, value: string, color = INK) => {
    ctx.fillStyle = INK_MUTED;
    ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(label, pad + 32, sy);
    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.font = '800 26px "JetBrains Mono", monospace';
    ctx.fillText(value, width - pad - 32, sy);
    ctx.textAlign = 'left';
    sy += 48;
  };

  drawSummaryRow('Parts Subtotal', fmtUiMoney(shop.currency, partsSum));
  drawSummaryRow('Labor Subtotal', fmtUiMoney(shop.currency, laborSum));
  if (discountAmount > 0) {
    drawSummaryRow('Discount', `-${fmtUiMoney(shop.currency, discountAmount)}`, GREEN);
  }
  if (gstAmount > 0) {
    drawSummaryRow(shop.gstPercent > 0 ? `GST (${shop.gstPercent}%)` : 'GST', fmtUiMoney(shop.currency, gstAmount));
  }
  if (hasEstimate) {
    drawSummaryRow('Initial Estimate', fmtUiMoney(shop.currency, Number(job.estimatedCost)), ORANGE_BURNT);
  }

  // Grand Total Dark Strip
  drawRoundedRect(ctx, pad + 20, y + summaryH - 86, innerW - 40, 68, 18);
  ctx.fillStyle = CARBON;
  ctx.fill();
  ctx.fillStyle = ORANGE;
  ctx.font = '800 23px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('GRAND TOTAL', pad + 48, y + summaryH - 63);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 36px "JetBrains Mono", monospace';
  ctx.fillText(fmtUiMoney(shop.currency, totalBill), width - pad - 48, y + summaryH - 70);
  ctx.textAlign = 'left';

  y += summaryH;

  if (job.trackingUrl) {
    ctx.textAlign = 'center';
    ctx.fillStyle = ORANGE_BURNT;
    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('LIVE TRACKING LINK', width / 2, y + 26);
    ctx.fillStyle = INK_MUTED;
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillText(job.trackingUrl, width / 2, y + 54);
    ctx.textAlign = 'left';
    y += trackingH;
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Thank you for choosing ${shop.shopName}!`, width / 2, y + 36);
  ctx.fillStyle = INK_MUTED;
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${shop.location}  ·  ${shop.phone}`, width / 2, y + 72);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png', 1);
  });
  const filename = `MotoPlanet-Bill-${safeFileSlug(job.plateNumber || job.jobCode)}-${safeFileSlug(job.jobCode)}.png`;
  return { blob, filename };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not encode file data.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file data.'));
    reader.readAsDataURL(blob);
  });
}

async function writeFileToCache(blob: Blob, filename: string): Promise<string> {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const data = await blobToBase64(blob);
  const result = await Filesystem.writeFile({
    path: `invoices/${safeName}`,
    data,
    directory: Directory.Cache,
    recursive: true,
  });
  return result.uri;
}

export async function saveOrDownloadBlob(blob: Blob, filename: string): Promise<'saved' | 'shared' | 'downloaded' | 'cancelled'> {
  if (Capacitor.isNativePlatform()) {
    const uri = await writeFileToCache(blob, filename);
    try {
      await Share.share({
        title: filename,
        files: [uri],
        dialogTitle: 'Save or Share Invoice',
      });
      return 'shared';
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel')) return 'cancelled';
      throw err;
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function dataUrlToFile(dataUrl: string, name: string): File | null {
  try {
    const [meta, base64] = dataUrl.split(',');
    const mimeMatch = /data:(.*?);/.exec(meta);
    const mime = mimeMatch?.[1] || 'image/jpeg';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  } catch {
    return null;
  }
}

export function canShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

export async function shareOrDownloadFiles(
  files: File[],
  title: string,
  text: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (Capacitor.isNativePlatform()) {
    const uris: string[] = [];
    for (const file of files) {
      uris.push(await writeFileToCache(file, file.name));
    }
    try {
      await Share.share({
        title,
        text,
        files: uris,
        dialogTitle: title,
      });
      return 'shared';
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel')) return 'cancelled';
      throw err;
    }
  }
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files, title, text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  for (const file of files) {
    downloadBlob(file, file.name);
  }
  return 'downloaded';
}
