import { Platform } from 'react-native';
import * as Print from 'expo-print';
import type { RojgarWorker, StoreSettings } from '../types';
import { computeRojgarDeductions, computeShiftHours, formatRojgarIsoDate } from './rojgarAutomation';
import { formatFileSize, type ExistingWorkerDocument } from './employeeDocuments';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(val: unknown): string {
  const n = Number(val) || 0;
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDate(val: unknown): string {
  if (!val) return '-';
  const iso = formatRojgarIsoDate(val as string | number | Date);
  if (!iso) return String(val);
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

const DOC_KIND_LABELS: Record<string, string> = {
  AADHAAR: 'Aadhaar Card',
  PAN: 'PAN Card',
  BANK_PASSBOOK: 'Bank Passbook / Cheque',
  PHOTO_ID: 'Photo ID',
  JOINING_FORM: 'Signed Joining Form',
  OTHER: 'Other Document',
};

function renderFieldRow(label: string, value: unknown): string {
  const display =
    value === undefined || value === null || String(value).trim() === '' ? '-' : String(value);
  return `
    <div class="field">
      <div class="field-label">${esc(label)}</div>
      <div class="field-value">${esc(display)}</div>
    </div>
  `;
}

export function buildEmployeeFormHtml(
  worker: Partial<RojgarWorker>,
  settings?: Partial<StoreSettings> | null,
  documents: ExistingWorkerDocument[] = [],
  resolvedPhotoUrl?: string
): string {
  const storeName = settings?.storeName || 'My Store';
  const storeAddr = String(settings?.address || '').trim();
  const storeContact = [
    settings?.phone ? `Ph: ${settings.phone}` : '',
    settings?.email ? settings.email : '',
    settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  const wageType = worker.wageType || 'DAILY';
  const shiftHours = computeShiftHours(
    worker.shiftInTime || '09:00',
    worker.shiftOutTime || '18:00',
    0
  );
  const deductions = computeRojgarDeductions({
    wageType,
    wageRate: Number(worker.wageRate) || 0,
    monthlyWorkingDays: Number(worker.monthlyWorkingDays) || 30,
    shiftHours,
    ptEnabled: Boolean(worker.ptEnabled),
    ptAmount: Number(worker.ptAmount) || 0,
    pfEnabled: Boolean(worker.pfEnabled),
    pfPercent: Number(worker.pfPercent ?? 12),
    pfWageCeiling: Number(worker.pfWageCeiling ?? 15000),
    tdsEnabled: Boolean(worker.tdsEnabled),
    tdsPercent: Number(worker.tdsPercent) || 0,
    esicEnabled: Boolean(worker.esicEnabled),
    esicPercent: Number(worker.esicPercent ?? 0.75),
    esicWageCeiling: Number(worker.esicWageCeiling ?? 21000),
    loanEnabled: Boolean(worker.loanEnabled),
    loanInstallment: Number(worker.loanInstallment) || 0,
  });

  const photoSrc = resolvedPhotoUrl || worker.photoUrl || '';
  const hasPhoto = /^(https?:\/\/|data:image\/)/i.test(photoSrc);
  const todayStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const deductionRows = [
    worker.pfEnabled
      ? `<tr><td>Provident Fund (PF @ ${esc(worker.pfPercent ?? 12)}%)</td><td class="num">${fmtMoney(deductions.pf)}</td></tr>`
      : '',
    worker.esicEnabled
      ? `<tr><td>ESIC (@ ${esc(worker.esicPercent ?? 0.75)}%)</td><td class="num">${fmtMoney(deductions.esic)}</td></tr>`
      : '',
    worker.ptEnabled
      ? `<tr><td>Professional Tax (PT)</td><td class="num">${fmtMoney(deductions.pt)}</td></tr>`
      : '',
    worker.tdsEnabled
      ? `<tr><td>TDS (@ ${esc(worker.tdsPercent ?? 0)}%)</td><td class="num">${fmtMoney(deductions.tds)}</td></tr>`
      : '',
    worker.loanEnabled
      ? `<tr><td>Loan / EMI Installment</td><td class="num">${fmtMoney(deductions.loan)}</td></tr>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const docsRows = documents.length
    ? documents
        .map(
          (doc, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${esc(DOC_KIND_LABELS[doc.kind] || doc.kind || 'Other')}</td>
            <td>${esc(doc.name || doc.fileName || '-')}</td>
            <td>${esc(doc.fileName || '-')}</td>
            <td class="num">${esc(formatFileSize(doc.size))}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="5" class="muted">No uploaded documents attached on file.</td></tr>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Employee Form - ${esc(worker.name || 'Employee')}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #111827; font-size: 11px; line-height: 1.38; margin: 0; padding: 14px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e293b; padding-bottom: 10px; margin-bottom: 12px; gap: 12px; }
    .store-block { flex: 1; }
    .store-name { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0 0 2px 0; }
    .store-meta { font-size: 10px; color: #475569; margin: 2px 0; }
    .doc-badge { display: inline-block; margin-top: 6px; padding: 3px 8px; background: #0f172a; color: #ffffff; font-size: 10px; font-weight: 700; letter-spacing: 0.6px; border-radius: 3px; }
    .sub-meta { font-size: 10px; color: #334155; margin-top: 5px; font-weight: 600; }
    .photo-box { width: 92px; height: 118px; border: 1.5px solid #94a3b8; border-radius: 4px; overflow: hidden; display: flex; align-items: center; justify-content: center; background: #f8fafc; flex-shrink: 0; }
    .photo-box img { width: 100%; height: 100%; object-fit: cover; }
    .photo-placeholder { text-align: center; font-size: 9px; color: #64748b; padding: 6px; }
    .section { margin-bottom: 10px; break-inside: avoid; }
    .section-title { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; background: #f1f5f9; border-left: 3px solid #0f172a; padding: 4px 8px; margin-bottom: 6px; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 10px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; }
    .field { border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
    .field-label { font-size: 8.5px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .field-value { font-size: 10.5px; color: #0f172a; font-weight: 600; margin-top: 1px; word-break: break-word; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; color: #334155; font-size: 9.5px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: #64748b; text-align: center; font-style: italic; }
    .summary-row td { font-weight: 800; background: #f8fafc; }
    .declaration { margin-top: 8px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 4px; background: #f8fafc; font-size: 9.5px; color: #334155; }
    .signatures { display: flex; justify-content: space-between; margin-top: 26px; gap: 24px; }
    .sig-box { flex: 1; border-top: 1px solid #334155; padding-top: 4px; font-size: 9.5px; font-weight: 700; color: #334155; text-align: center; }
    .footer { margin-top: 14px; font-size: 9px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 5px; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div class="store-block">
      <div class="store-name">${esc(storeName)}</div>
      ${storeAddr ? `<div class="store-meta">${esc(storeAddr)}</div>` : ''}
      ${storeContact ? `<div class="store-meta">${esc(storeContact)}</div>` : ''}
      <div class="doc-badge">EMPLOYEE JOINING &amp; PROFILE FORM</div>
      <div class="sub-meta">
        Code: ${esc(worker.employeeCode || '-')} &nbsp;&bull;&nbsp;
        Status: ${esc(worker.status || 'ACTIVE')} &nbsp;&bull;&nbsp;
        Printed: ${esc(todayStr)}
      </div>
    </div>
    <div class="photo-box">
      ${
        hasPhoto
          ? `<img src="${esc(photoSrc)}" alt="Photo" />`
          : `<div class="photo-placeholder">Passport Photo<br/>35mm &times; 45mm</div>`
      }
    </div>
  </div>

  <div class="section">
    <div class="section-title">1. Personal &amp; Contact Details</div>
    <div class="grid">
      ${renderFieldRow('Employee Code', worker.employeeCode)}
      ${renderFieldRow('Full Name', worker.name)}
      ${renderFieldRow('Mobile Phone', worker.phone)}
      ${renderFieldRow('Gender', worker.gender)}
      ${renderFieldRow('Date of Birth', fmtDate(worker.birthDate))}
      ${renderFieldRow('Anniversary Date', fmtDate(worker.anniversaryDate))}
      ${renderFieldRow('Blood Group', worker.bloodGroup)}
      ${renderFieldRow('Record Status', worker.status || 'ACTIVE')}
      ${renderFieldRow('Staff Type', worker.isConsultant ? 'Consultant / Freelancer' : 'Regular Staff')}
    </div>
    <div style="margin-top:6px;">
      ${renderFieldRow('Residential Address', worker.address)}
    </div>
  </div>

  <div class="section">
    <div class="section-title">2. Employment &amp; Shift Details</div>
    <div class="grid">
      ${renderFieldRow('Role / Designation', worker.roleTitle)}
      ${renderFieldRow('Department', worker.department)}
      ${renderFieldRow('Joining Date', fmtDate(worker.joiningDate))}
      ${renderFieldRow('Shift Name', worker.shiftName || 'General')}
      ${renderFieldRow('Shift Timing', `${worker.shiftInTime || '09:00'} to ${worker.shiftOutTime || '18:00'}`)}
      ${renderFieldRow('Shift Hours', `${shiftHours} hrs/day`)}
      ${renderFieldRow('Allowed Late / Early', `${worker.allowedLateMinutes ?? 0}m / ${worker.allowedEarlyMinutes ?? 0}m`)}
      ${renderFieldRow('Attendance Rule', worker.noAttendanceCheck ? 'No Attendance Check (Exempt)' : 'Standard Daily Tracking')}
    </div>
  </div>

  <div class="section">
    <div class="section-title">3. Statutory &amp; Bank Details</div>
    <div class="grid">
      ${renderFieldRow('Aadhaar Number', worker.aadhaarNo)}
      ${renderFieldRow('PAN Number', worker.panNo)}
      ${renderFieldRow('UAN Number', worker.uanNo)}
      ${renderFieldRow('PF Number', worker.pfNo)}
      ${renderFieldRow('PF Joining Date', fmtDate(worker.pfJoiningDate))}
      ${renderFieldRow('ESIC Number', worker.esicNo)}
      ${renderFieldRow('Bank Account Holder', worker.bankAccountHolder || worker.name)}
      ${renderFieldRow('Bank Name', worker.bankName)}
      ${renderFieldRow('Account Number', worker.bankAccountNumber)}
      ${renderFieldRow('IFSC Code', worker.bankIfsc)}
      ${renderFieldRow('Branch Name', worker.bankBranch)}
      ${renderFieldRow('Salary Payment Mode', worker.salaryPaymentMode || 'Cash')}
    </div>
  </div>

  <div class="section">
    <div class="section-title">4. Wage &amp; Monthly Deduction Breakdown</div>
    <div class="grid" style="margin-bottom:6px;">
      ${renderFieldRow('Wage Type', wageType)}
      ${renderFieldRow('Wage Rate', fmtMoney(worker.wageRate))}
      ${renderFieldRow('Monthly Working Days', worker.monthlyWorkingDays ?? 30)}
      ${renderFieldRow('Salary Account', worker.salaryAccountName || worker.salaryPaymentMode || 'Cash')}
      ${renderFieldRow('Opening Balance', fmtMoney(worker.openingBalance))}
      ${renderFieldRow('Estimated Monthly Gross', fmtMoney(deductions.monthlyGross))}
    </div>
    <table>
      <thead>
        <tr>
          <th>Deduction Component</th>
          <th class="num">Monthly Amount</th>
        </tr>
      </thead>
      <tbody>
        ${deductionRows || '<tr><td colspan="2" class="muted">No monthly deductions enabled.</td></tr>'}
        <tr class="summary-row">
          <td>Total Monthly Deductions</td>
          <td class="num">${fmtMoney(deductions.totalDeductions)}</td>
        </tr>
        <tr class="summary-row">
          <td>Estimated Monthly Net Take-Home</td>
          <td class="num">${fmtMoney(deductions.netMonthly)}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <div class="section">
    <div class="section-title">5. Documents on File (${documents.length})</div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Document Type</th>
          <th>Title</th>
          <th>File Name</th>
          <th class="num">Size</th>
        </tr>
      </thead>
      <tbody>
        ${docsRows}
      </tbody>
    </table>
  </div>

  <div class="declaration">
    <strong>Declaration:</strong> I hereby declare that the information and documents furnished above are true, complete, and correct to the best of my knowledge and belief. I agree to abide by the rules, shift schedules, and payroll terms of ${esc(storeName)}.
  </div>

  <div class="signatures">
    <div class="sig-box">Employee Signature &amp; Date<br/>(${esc(worker.name || 'Employee')})</div>
    <div class="sig-box">Employer / Authorized Signatory &amp; Stamp<br/>(${esc(storeName)})</div>
  </div>

  <div class="footer">
    <span>${worker.notes ? `Notes: ${esc(worker.notes)}` : 'Employee Profile Record'}</span>
    <span>Generated via Ezo Billing &amp; Stock &bull; ${esc(todayStr)}</span>
  </div>
</body>
</html>`;
}

export async function printOrShareEmployeeForm(html: string): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
    const popup = window.open('', '_blank', 'width=900,height=1050');
    if (popup) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      popup.focus();
      setTimeout(() => {
        try {
          popup.print();
        } catch {
          // ignore popup print errors
        }
      }, 250);
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => {
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
          }, 1000);
        }
      }, 250);
      return;
    }
  }
  await Print.printAsync({ html });
}
