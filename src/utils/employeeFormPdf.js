import axios from 'axios';
import {
  computeRojgarDeductions,
  computeShiftHours,
  formatRojgarIsoDate
} from '../../shared/rojgarAutomation';

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 12;

const WAGE_LABELS = {
  DAILY: 'Daily wage (Roj)',
  MONTHLY: 'Monthly salary (Pagar)',
  HOURLY: 'Hourly wage'
};

function formatDate(value) {
  const iso = formatRojgarIsoDate(value);
  if (!iso) return '';
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

function formatMoney(value) {
  return `Rs. ${(Number(value) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function display(value, fallback = '—') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function titleCase(value) {
  return display(value)
    .toLowerCase()
    .replace(/\b[a-z]/g, (char) => char.toUpperCase());
}

function resolveImageFormat(dataUrl) {
  if (/^data:image\/png/i.test(dataUrl)) return 'PNG';
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP';
  return 'JPEG';
}

// Logos normally come as flat white-background images. Knock out the white
// pixels so the logo sits directly on the header tint instead of showing a
// white box.
async function clearWhiteBackground(dataUrl) {
  if (typeof document === 'undefined' || !dataUrl) return dataUrl;
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = reject;
      element.src = dataUrl;
    });
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) return dataUrl;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const imageData = context.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    let cleared = false;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] > 240 && pixels[index + 1] > 240 && pixels[index + 2] > 240) {
        pixels[index + 3] = 0;
        cleared = true;
      }
    }
    if (!cleared) return dataUrl;
    context.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return dataUrl;
  }
}

const REMOTE_IMAGE_TIMEOUT_MS = 5000;
const REMOTE_IMAGE_RETRY_DELAY_MS = 300;

function isRetryableImageError(err) {
  if (!err) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  const code = String(err.code || '').toUpperCase();
  return ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN'].includes(code);
}

async function resolveImageDataUrl(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  if (value.startsWith('data:image/')) return value;
  if (!/^https?:\/\//i.test(value)) return '';
  try {
    let response = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        response = await axios.get(value, {
          responseType: 'blob',
          timeout: REMOTE_IMAGE_TIMEOUT_MS,
          validateStatus: () => true
        });
      } catch (err) {
        if (attempt < 2 && isRetryableImageError(err)) {
          await new Promise((resolve) => setTimeout(resolve, REMOTE_IMAGE_RETRY_DELAY_MS));
          continue;
        }
        return '';
      }
      const status = Number(response?.status) || 0;
      if ((status === 408 || status === 429 || status >= 500) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, REMOTE_IMAGE_RETRY_DELAY_MS));
        continue;
      }
      break;
    }
    if (!response || response.status < 200 || response.status >= 300) return '';
    const blob = response.data;
    if (!blob || !String(blob.type || '').startsWith('image/')) return '';
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

function drawHeader(doc, worker, settings, photoDataUrl, logoDataUrl) {
  const LOGO_SIZE = 14;
  const LOGO_TOP = 8.5;
  const TEXT_TOP = 10;
  // Right block: employee photo in passport proportion (7:9), drawn without a
  // frame.
  const photoWidth = 22;
  const photoHeight = photoWidth * (9 / 7);
  const photoX = PAGE_WIDTH - MARGIN - photoWidth;
  const photoY = 6;

  const textStart = logoDataUrl ? MARGIN + LOGO_SIZE + 2.5 : MARGIN;
  const textEnd = photoX - 6;
  const brandWidth = Math.max(textEnd - textStart, 40);
  const brandX = textStart + brandWidth / 2;

  const storeName = String(settings?.storeName || 'Employee Record').slice(0, 60);
  const address = String(settings?.address || '').trim();
  const phone = String(settings?.phone || '').trim();
  const gstin = String(settings?.gstin || '').trim();
  const workerName = String(worker?.name || '').trim();

  // Measure first so the header is exactly as tall as its content and leaves
  // no empty band above the employee details.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  const nameLines = doc.splitTextToSize(storeName, brandWidth).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  const addressLines = address ? doc.splitTextToSize(address, brandWidth).slice(0, 3) : [];

  let brandY = TEXT_TOP;
  brandY += nameLines.length * 3.8 + 0.6;
  if (addressLines.length) brandY += addressLines.length * 3 + 0.4;
  if (phone) brandY += 3;
  if (gstin) brandY += 3;

  const titleY = brandY + 2.2;
  const workerNameY = brandY + 6;
  const logoBottom = logoDataUrl ? LOGO_TOP + LOGO_SIZE : 0;
  const contentBottom = Math.max(logoBottom, photoY + photoHeight, workerNameY + 1.5);
  const headerBottom = contentBottom + 4;

  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, PAGE_WIDTH, headerBottom, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(0, headerBottom, PAGE_WIDTH, headerBottom);

  // Logo is drawn frameless, directly on the header tint.
  if (logoDataUrl) {
    try {
      doc.addImage(
        logoDataUrl,
        resolveImageFormat(logoDataUrl),
        MARGIN,
        LOGO_TOP,
        LOGO_SIZE,
        LOGO_SIZE,
        undefined,
        'FAST'
      );
    } catch {
      // Logo is optional; continue without it.
    }
  }

  // Everything sits in one compact, centre-aligned block beside the logo.
  doc.setTextColor(2, 33, 89);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(nameLines, brandX, TEXT_TOP, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(71, 85, 105);

  let y = TEXT_TOP + nameLines.length * 3.8 + 0.6;
  if (addressLines.length) {
    doc.text(addressLines, brandX, y, { align: 'center' });
    y += addressLines.length * 3 + 0.4;
  }
  if (phone) {
    doc.text(`Mobile: ${phone}`, brandX, y, { align: 'center' });
    y += 3;
  }
  if (gstin) {
    doc.text(`GSTIN: ${gstin}`, brandX, y, { align: 'center' });
    y += 3;
  }

  // Form title and employee name follow the company profile under GSTIN.
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('EMPLOYEE JOINING FORM', brandX, titleY, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(workerName, brandX, workerNameY, { align: 'center' });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);

  if (photoDataUrl) {
    try {
      const boxWidth = photoWidth;
      const boxHeight = photoHeight;
      let drawWidth = boxWidth;
      let drawHeight = boxHeight;
      try {
        const props = doc.getImageProperties(photoDataUrl);
        const ratio = props.width && props.height ? props.width / props.height : 0;
        if (ratio) {
          drawWidth = boxWidth;
          drawHeight = drawWidth / ratio;
          if (drawHeight > boxHeight) {
            drawHeight = boxHeight;
            drawWidth = drawHeight * ratio;
          }
        }
      } catch {
        // Fall back to filling the frame.
      }
      doc.addImage(
        photoDataUrl,
        resolveImageFormat(photoDataUrl),
        photoX + (photoWidth - drawWidth) / 2,
        photoY + (photoHeight - drawHeight) / 2,
        drawWidth,
        drawHeight,
        undefined,
        'FAST'
      );
    } catch {
      // Photo is optional; continue without it.
    }
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('PHOTO', photoX + photoWidth / 2, photoY + photoHeight / 2, { align: 'center' });
  }

  doc.setTextColor(15, 23, 42);
  doc.setLineWidth(0.2);
  return headerBottom;
}

function drawSectionTitle(doc, title, y) {
  doc.setFillColor(241, 245, 249);
  doc.rect(MARGIN, y, PAGE_WIDTH - MARGIN * 2, 6, 'F');
  doc.setTextColor(2, 33, 89);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(title.toUpperCase(), MARGIN + 2.5, y + 4.2);
  doc.setTextColor(15, 23, 42);
  return y + 9.5;
}

function ensureSpace(doc, y, needed) {
  if (y + needed <= PAGE_HEIGHT - 18) return y;
  doc.addPage();
  return 15;
}

const LABEL_VALUE_GAP = 3.5;
const VALUE_LINE_HEIGHT = 3.9;

function fieldHeight(lineCount) {
  return LABEL_VALUE_GAP + lineCount * VALUE_LINE_HEIGHT;
}

function drawField(doc, { label, value, x, y, width }) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(String(label).toUpperCase(), x, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.3);
  doc.setTextColor(15, 23, 42);
  const lines = doc.splitTextToSize(display(value), width);
  doc.text(lines, x, y + LABEL_VALUE_GAP);
  return fieldHeight(lines.length);
}

function gridLayout(doc, pairs, { columns = 4, rowGap = 1.3 } = {}) {
  const availableWidth = PAGE_WIDTH - MARGIN * 2;
  // Tighter gutters once the grid gets dense, so four columns still have room.
  const columnGap = columns >= 4 ? 5 : 6;
  const columnWidth = (availableWidth - columnGap * (columns - 1)) / columns;
  const rows = [];
  let height = 0;

  // Measure with the same font used when drawing so wrapping matches exactly.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.3);
  for (let index = 0; index < pairs.length; index += columns) {
    const row = pairs.slice(index, index + columns);
    let rowHeight = 0;
    row.forEach((pair) => {
      const valueLines = doc.splitTextToSize(display(pair.value), columnWidth);
      rowHeight = Math.max(rowHeight, fieldHeight(valueLines.length));
    });
    rows.push({ row, rowHeight });
    height += rowHeight + rowGap;
  }

  return { rows, columnWidth, columnGap, rowGap, height };
}

function drawFieldGrid(doc, pairs, startY, options = {}) {
  const { rows, columnWidth, columnGap, rowGap } = gridLayout(doc, pairs, options);
  let y = startY;

  rows.forEach(({ row, rowHeight }) => {
    y = ensureSpace(doc, y, rowHeight + rowGap);
    row.forEach((pair, columnIndex) => {
      drawField(doc, {
        label: pair.label,
        value: pair.value,
        x: MARGIN + columnIndex * (columnWidth + columnGap),
        y,
        width: columnWidth
      });
    });
    y += rowHeight + rowGap;
  });

  return y;
}

function drawFullWidthField(doc, label, value, y) {
  const width = PAGE_WIDTH - MARGIN * 2;
  const lines = doc.splitTextToSize(display(value), width);
  y = ensureSpace(doc, y, fieldHeight(lines.length) + 4);
  return y + drawField(doc, { label, value, x: MARGIN, y, width });
}

function drawSection(doc, title, pairs, y, options = {}) {
  const { includeEmpty = false, ...gridOptions } = options;
  // Blank fields are skipped by default: a label with no data only leaves
  // wasted space. Identity sections can opt in to print every row so the form
  // keeps its full field list even when some details are not filled yet.
  const filledPairs = includeEmpty
    ? pairs
    : pairs.filter((pair) => {
        const value = String(pair.value ?? '').trim();
        return value && value !== '—';
      });
  if (filledPairs.length === 0) return y;

  const SECTION_TITLE_HEIGHT = 9.5;
  const layout = gridLayout(doc, filledPairs, gridOptions);
  // Keep the title with at least its first row, then let the remaining rows
  // flow onto the next page. Reserving the full section height here used to
  // push a whole block to page 2 and leave a large blank gap on page 1.
  const needed = SECTION_TITLE_HEIGHT + (layout.rows[0]?.rowHeight || 0) + layout.rowGap;
  y = ensureSpace(doc, y, needed);
  y = drawSectionTitle(doc, title, y);
  return drawFieldGrid(doc, filledPairs, y, gridOptions);
}

function drawFooter(doc) {
  const pageCount = doc.getNumberOfPages();
  const generatedOn = formatDate(new Date());
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, PAGE_HEIGHT - 13, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated on ${generatedOn}`, MARGIN, PAGE_HEIGHT - 8.5);
    doc.text(`Page ${page} of ${pageCount}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 8.5, {
      align: 'right'
    });
  }
}

export async function generateEmployeeFormPdf(worker, settings = {}, documents = []) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setLineHeightFactor(1.15);

  const [photoDataUrl, logoSrc] = await Promise.all([
    resolveImageDataUrl(worker?.photoUrl),
    resolveImageDataUrl(settings?.logoUrl)
  ]);
  const logoDataUrl = logoSrc ? await clearWhiteBackground(logoSrc) : '';
  const headerBottom = drawHeader(doc, worker, settings, photoDataUrl, logoDataUrl);

  const shiftHours = computeShiftHours(worker?.shiftInTime, worker?.shiftOutTime);
  const deductions = computeRojgarDeductions({
    wageType: worker?.wageType,
    wageRate: worker?.wageRate,
    monthlyWorkingDays: worker?.monthlyWorkingDays,
    shiftHours,
    ptEnabled: worker?.ptEnabled,
    ptAmount: worker?.ptAmount,
    pfEnabled: worker?.pfEnabled,
    pfPercent: worker?.pfPercent,
    pfWageCeiling: worker?.pfWageCeiling,
    tdsEnabled: worker?.tdsEnabled,
    tdsPercent: worker?.tdsPercent,
    esicEnabled: worker?.esicEnabled,
    esicPercent: worker?.esicPercent,
    esicWageCeiling: worker?.esicWageCeiling,
    loanEnabled: worker?.loanEnabled,
    loanInstallment: worker?.loanInstallment
  });

  let y = headerBottom + 5;

  y = drawSection(doc, 'Employee Details', [
    { label: 'Employee Code', value: worker?.employeeCode || '' },
    { label: 'Full Name', value: worker?.name },
    { label: 'Designation', value: worker?.roleTitle || 'Helper' },
    { label: 'Department', value: worker?.department },
    { label: 'Gender', value: titleCase(worker?.gender) },
    { label: 'Blood Group', value: worker?.bloodGroup },
    { label: 'Date of Birth', value: formatDate(worker?.birthDate) },
    { label: 'Date of Joining', value: formatDate(worker?.joiningDate) },
    { label: 'Anniversary', value: formatDate(worker?.anniversaryDate) },
    { label: 'Employment Type', value: worker?.isConsultant ? 'Consultant' : 'Employee' },
    { label: 'Status', value: worker?.status === 'INACTIVE' ? 'Inactive' : 'Active' }
  ], y, { includeEmpty: true });

  y = drawSection(doc, 'Contact Details', [
    { label: 'Phone Number', value: worker?.phone },
    { label: 'Salary Payment Mode', value: worker?.salaryPaymentMode || 'Cash' },
    { label: 'Salary Paying Bank', value: worker?.salaryAccountName }
  ], y);
  // Address stays on the form even when it is not filled yet so the printed
  // joining form always keeps its Contact Details block complete.
  y = drawFullWidthField(doc, 'Address', worker?.address, y) + 2;

  y = drawSection(doc, 'Statutory Details', [
    { label: 'PAN Number', value: worker?.panNo },
    { label: 'Aadhaar Number', value: worker?.aadhaarNo },
    { label: 'PF Joining Date', value: formatDate(worker?.pfJoiningDate) },
    { label: 'UAN Number', value: worker?.uanNo },
    { label: 'PF Number', value: worker?.pfNo },
    { label: 'ESIC Number', value: worker?.esicNo }
  ], y, { includeEmpty: true });

  y = drawSection(doc, 'Bank Details', [
    { label: 'Bank Name', value: worker?.bankName },
    { label: 'Account Holder', value: worker?.bankAccountHolder },
    { label: 'Account Number', value: worker?.bankAccountNumber },
    { label: 'IFSC Code', value: worker?.bankIfsc },
    { label: 'Branch', value: worker?.bankBranch }
  ], y, { includeEmpty: true });

  y = drawSection(doc, 'Shift & Attendance', [
    { label: 'Shift', value: worker?.shiftName || 'General' },
    { label: 'Shift In Time', value: worker?.shiftInTime || '09:00' },
    { label: 'Shift Out Time', value: worker?.shiftOutTime || '18:00' },
    { label: 'Shift Hours', value: `${shiftHours} hour(s)` },
    { label: 'Attendance Check', value: worker?.noAttendanceCheck ? 'Exempt (Not required)' : 'Required' },
    { label: 'Allowed Late', value: `${Number(worker?.allowedLateMinutes) || 0} minute(s)` },
    { label: 'Allowed Early', value: `${Number(worker?.allowedEarlyMinutes) || 0} minute(s)` }
  ], y);

  y = drawSection(doc, 'Wage & Monthly Deductions', [
    { label: 'Wage Type', value: WAGE_LABELS[worker?.wageType] || WAGE_LABELS.DAILY },
    {
      label: 'Wage Rate',
      value:
        worker?.wageType === 'HOURLY'
          ? `${formatMoney(worker?.wageRate)} / hour`
          : worker?.wageType === 'MONTHLY'
            ? `${formatMoney(worker?.wageRate)} / month`
            : `${formatMoney(worker?.wageRate)} / day`
    },
    { label: 'Working Days / Month', value: `${Number(worker?.monthlyWorkingDays) || 30} day(s)` },
    { label: 'Monthly Gross Wage', value: formatMoney(deductions.monthlyGross) },
    { label: 'Professional Tax (PT)', value: worker?.ptEnabled ? formatMoney(deductions.pt) : 'Not applicable' },
    { label: 'Provident Fund (PF)', value: worker?.pfEnabled ? `${formatMoney(deductions.pf)} (${Number(worker?.pfPercent) || 0}%)` : 'Not applicable' },
    { label: 'ESIC', value: worker?.esicEnabled ? `${formatMoney(deductions.esic)} (${Number(worker?.esicPercent) || 0}%)` : 'Not applicable' },
    { label: 'TDS', value: worker?.tdsEnabled ? `${formatMoney(deductions.tds)} (${Number(worker?.tdsPercent) || 0}%)` : 'Not applicable' },
    { label: 'Loan Deduction', value: worker?.loanEnabled ? formatMoney(deductions.loan) : 'Not applicable' },
    { label: 'Total Deductions', value: formatMoney(deductions.totalDeductions) },
    { label: 'Net Monthly Wage', value: formatMoney(deductions.netMonthly) }
  ], y, { includeEmpty: true });

  const docPairs = (Array.isArray(documents) ? documents : []).map((document) => ({
    label: display(document?.kind, 'OTHER'),
    value: document?.name || document?.fileName || 'Attached document'
  }));
  y = ensureSpace(doc, y, 20);
  y = drawSectionTitle(doc, 'Documents on File', y);
  if (docPairs.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No identity, bank or supporting documents attached.', MARGIN, y + 1);
    doc.setTextColor(15, 23, 42);
    y += 8;
  } else {
    y = drawFieldGrid(doc, docPairs, y);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const declaration = doc.splitTextToSize(
    'I confirm that the information provided above is true and complete to the best of my knowledge. I agree to follow the store policies, shift timings and attendance rules applicable to my role.',
    PAGE_WIDTH - MARGIN * 2
  );

  // Reserve only what the block actually needs so it stays on the current page
  // whenever it fits, instead of leaving a blank band above the footer.
  const SIGNATURE_GAP = 12;
  const declarationBlockHeight = 10 + declaration.length * 3.8 + SIGNATURE_GAP + 5;
  y = ensureSpace(doc, y, declarationBlockHeight);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(MARGIN, y, PAGE_WIDTH - MARGIN, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('DECLARATION', MARGIN, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(declaration, MARGIN, y + 10);
  doc.setTextColor(15, 23, 42);

  const signatureY = y + 10 + declaration.length * 3.8 + SIGNATURE_GAP;
  doc.setDrawColor(100, 116, 139);
  doc.line(MARGIN, signatureY, MARGIN + 60, signatureY);
  doc.line(PAGE_WIDTH - MARGIN - 60, signatureY, PAGE_WIDTH - MARGIN, signatureY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Employee Signature', MARGIN, signatureY + 4);
  doc.text('Authorised Signatory', PAGE_WIDTH - MARGIN - 60, signatureY + 4);

  drawFooter(doc);
  return doc;
}
