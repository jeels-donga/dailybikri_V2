import type { RojgarSalaryRegisterRow } from './rojgarAutomation';

export interface RojgarSalarySlipPrintStore {
  name?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  logoUrl?: string;
}

export interface RojgarSalarySlipPrintLabels {
  title: string;
  name: string;
  employeeCode: string;
  role: string;
  wageRate: string;
  paidDays: string;
  attendance: string;
  earnings: string;
  deductions: string;
  grossSalary: string;
  allowance: string;
  bonus: string;
  pf: string;
  tds: string;
  esic: string;
  pt: string;
  loan: string;
  otherDeduction: string;
  advance: string;
  totalEarnings: string;
  totalDeductions: string;
  netPay: string;
  netPayInWords?: string;
  mobile?: string;
  gstin?: string;
  generatedOn: string;
  month: string;
  hour: string;
  day: string;
  presentAttendance: string;
  formula: string;
  statutoryNote: string;
  allowanceNote: string;
  employeeSignature: string;
  authorisedSignatory: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value: number | undefined | null): string {
  const num = Math.round((Number(value) || 0) * 100) / 100;
  const [intPart, decPart] = Math.abs(num).toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${num < 0 ? '-' : ''}${grouped}.${decPart}`;
}

function rupees(value: number | undefined | null): string {
  return `₹${formatMoney(value)}`;
}

function amountInWords(amount: number | undefined | null): string {
  const num = Math.abs(Number(amount) || 0);
  const whole = Math.floor(num);
  const paise = Math.round((num - whole) * 100);

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
  };

  const threeDigits = (n: number): string => {
    let out = '';
    let rem = n;
    if (rem >= 100) {
      out += `${ones[Math.floor(rem / 100)]} Hundred`;
      rem %= 100;
      if (rem > 0) out += ' ';
    }
    if (rem > 0) out += twoDigits(rem);
    return out;
  };

  const convertInt = (n: number): string => {
    if (n === 0) return 'Zero';
    let rem = n;
    const crore = Math.floor(rem / 10000000);
    rem %= 10000000;
    const lakh = Math.floor(rem / 100000);
    rem %= 100000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;

    const parts: string[] = [];
    if (crore > 0) parts.push(`${convertInt(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigits(lakh)} ${lakh === 1 ? 'Lakh' : 'Lakhs'}`);
    if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rem > 0) parts.push(threeDigits(rem));
    return parts.join(' ').trim();
  };

  const rupeesPart = `${convertInt(whole)} Rupees`;
  if (paise > 0) {
    return `${rupeesPart} and ${twoDigits(paise)} Paise Only`;
  }
  return `${rupeesPart} Only`;
}

function wageUnit(row: RojgarSalaryRegisterRow, labels: RojgarSalarySlipPrintLabels): string {
  if (row.wageType === 'MONTHLY') return labels.month;
  if (row.wageType === 'HOURLY') return labels.hour;
  return labels.day;
}

function earningsRow(label: string, value: number): string {
  return `<tr><td>${escapeHtml(label)}</td><td class="num">${rupees(value)}</td></tr>`;
}

const SLIP_CUT_LINE =
  '<div class="cut"><span class="cut-line"></span><span class="cut-icon">✂</span><span class="cut-line"></span></div>';

function buildSlip(
  row: RojgarSalaryRegisterRow & { monthLabel?: string },
  {
    monthLabel,
    storeName,
    store = {},
    labels,
  }: {
    monthLabel: string;
    storeName: string;
    store?: RojgarSalarySlipPrintStore;
    labels: RojgarSalarySlipPrintLabels;
  }
): string {
  const rowMonthLabel = row.monthLabel || monthLabel;
  const address = store.address || '';
  const phone = store.phone || '';
  const gstin = store.gstin || '';
  const logoUrl = store.logoUrl || '';
  const generatedOn = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const attendanceBits: string[] = [];
  if (row.presentDays) attendanceBits.push(`${row.presentDays} ${labels.presentAttendance}`);
  if (row.halfDays) attendanceBits.push(`${row.halfDays} H`);
  if (row.absentDays) attendanceBits.push(`${row.absentDays} A`);
  if (row.leaveDays) attendanceBits.push(`${row.leaveDays} L`);
  const attendanceDetail = attendanceBits.join(' • ');

  return `
  <div class="slip">
    <div class="head">
      <div class="brand">
        ${logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="Logo" />` : ''}
        <div class="brand-info">
          <h1>${escapeHtml(storeName || labels.title)}</h1>
          ${address ? `<div class="addr">${escapeHtml(address)}</div>` : ''}
          ${phone ? `<div class="addr">${escapeHtml(labels.mobile || 'Mobile')}: ${escapeHtml(phone)}</div>` : ''}
          ${gstin ? `<div class="addr">${escapeHtml(labels.gstin || 'GSTIN')}: ${escapeHtml(gstin)}</div>` : ''}
        </div>
      </div>
      <div class="title-block">
        <div class="slip-title">${escapeHtml(labels.title)} — ${escapeHtml(rowMonthLabel)}</div>
      </div>
      <div class="meta">
        <div>${escapeHtml(labels.generatedOn)}: ${escapeHtml(generatedOn)}</div>
      </div>
    </div>

    <table class="employee">
      <tr>
        <th>${escapeHtml(labels.name)}</th>
        <td><strong>${escapeHtml(row.name || '')}</strong></td>
        <th>${escapeHtml(labels.employeeCode)}</th>
        <td>${escapeHtml(row.employeeCode || '—')}</td>
      </tr>
      <tr>
        <th>${escapeHtml(labels.role)}</th>
        <td>${escapeHtml(row.roleTitle || '—')}</td>
        <th>${escapeHtml(labels.wageRate)}</th>
        <td>${rupees(row.wageRate)} / ${escapeHtml(wageUnit(row, labels))}</td>
      </tr>
      <tr>
        <th>${escapeHtml(labels.paidDays)}</th>
        <td>${Number(row.presentDays || 0)}</td>
        <th>${escapeHtml(labels.attendance)}</th>
        <td>${escapeHtml(attendanceDetail || '—')}</td>
      </tr>
    </table>

    <div class="cols">
      <table>
        <thead>
          <tr><th colspan="2">${escapeHtml(labels.earnings)}</th></tr>
        </thead>
        <tbody>
          ${earningsRow(labels.grossSalary, row.grossSalary)}
          ${earningsRow(labels.allowance, row.allowance)}
          ${earningsRow(labels.bonus, row.bonus)}
          <tr class="total">
            <td>${escapeHtml(labels.totalEarnings)}</td>
            <td class="num">${rupees(row.grossSalary + row.allowance + row.bonus)}</td>
          </tr>
        </tbody>
      </table>

      <table>
        <thead>
          <tr><th colspan="2">${escapeHtml(labels.deductions)}</th></tr>
        </thead>
        <tbody>
          ${earningsRow(labels.pf, row.pf)}
          ${earningsRow(labels.tds, row.tds)}
          ${earningsRow(labels.esic, row.esic)}
          ${earningsRow(labels.pt, row.pt)}
          ${earningsRow(labels.loan, row.loan)}
          ${earningsRow(labels.otherDeduction, row.manualDeduction)}
          ${earningsRow(labels.advance, row.advance)}
          <tr class="total">
            <td>${escapeHtml(labels.totalDeductions)}</td>
            <td class="num">${rupees(row.totalDeductions + row.advance)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="net">
      <span>${escapeHtml(labels.netPay)}</span>
      <strong>${rupees(row.netSalary)}</strong>
    </div>
    <div class="words">
      <strong>${escapeHtml(labels.netPayInWords || 'Net Pay in Words')}:</strong>
      ${escapeHtml(amountInWords(row.netSalary))}
    </div>

    <div class="notes">
      <div>${escapeHtml(labels.formula)}</div>
      <div>${escapeHtml(labels.statutoryNote)}</div>
      <div>${escapeHtml(labels.allowanceNote)}</div>
    </div>

    <div class="signs">
      <div><span>${escapeHtml(labels.employeeSignature)}</span></div>
      <div><span>${escapeHtml(labels.authorisedSignatory)}</span></div>
    </div>
  </div>`;
}

/**
 * Build a printable A4-portrait HTML document with one salary slip per worker.
 * Rows can carry their own `monthLabel`, which enables multiple months in one batch.
 */
export function buildRojgarSalarySlipHtml({
  rows = [],
  monthLabel = '',
  storeName = '',
  store = {},
  labels,
}: {
  rows?: Array<RojgarSalaryRegisterRow & { monthLabel?: string }>;
  monthLabel?: string;
  storeName?: string;
  store?: RojgarSalarySlipPrintStore;
  labels: RojgarSalarySlipPrintLabels;
}): string {
  const slips = rows.map((row) =>
    buildSlip(row, { monthLabel, storeName: store.name || storeName, store, labels })
  );
  // Two slips per page so a shop can print and cut them in half.
  const sheets: string[] = [];
  for (let i = 0; i < slips.length; i += 2) {
    sheets.push(`<div class="sheet">${slips.slice(i, i + 2).join(SLIP_CUT_LINE)}</div>`);
  }
  const titleMonth = monthLabel || rows[0]?.monthLabel || '';

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(labels.title)} - ${escapeHtml(titleMonth)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body { color: #111; font-family: Arial, Helvetica, sans-serif; font-size: 10px; }
    .slip { break-inside: avoid; page-break-inside: avoid; }
    .sheet { padding: 10mm; break-after: page; }
    .sheet:last-child { break-after: auto; }
    .cut { display: flex; align-items: center; gap: 8px; margin: 3mm 0; color: #666; font-size: 10px; }
    .cut-line { flex: 1; border-top: 1px dashed #999; }
    .cut-icon { line-height: 1; }
    .head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: start; gap: 12px; border-bottom: 1.5px solid #111; padding-bottom: 6px; margin-bottom: 8px; }
    .brand { display: flex; align-items: flex-start; gap: 10px; }
    .logo { width: 52px; height: 52px; object-fit: contain; border: 1px solid #ddd; background: #fff; padding: 2px; }
    h1 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: 0.3px; }
    .addr { margin-top: 2px; font-size: 9px; color: #333; }
    .title-block { text-align: center; align-self: center; }
    .slip-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; }
    .meta { text-align: right; font-size: 9px; color: #333; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #999; padding: 4px 5px; vertical-align: top; }
    th { background: #eeeeee; font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.2px; text-align: left; }
    table.employee th { width: 26%; }
    td.num, th.num { text-align: right; }
    .cols { display: flex; gap: 10px; margin-top: 8px; }
    .cols table { width: 50%; }
    .cols thead th { text-align: left; }
    .cols td:first-child { width: 65%; }
    tr.total td { background: #f5f5f5; font-weight: 700; }
    .net { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding: 8px 10px; border: 1.5px solid #111; background: #f0f0f0; }
    .net span { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
    .net strong { font-size: 15px; }
    .words { margin-top: 6px; padding: 5px 8px; border: 1px dashed #777; font-size: 9px; color: #222; }
    .notes { margin-top: 8px; color: #444; font-size: 8.5px; line-height: 1.45; }
    .signs { display: flex; justify-content: space-between; gap: 24px; margin-top: 20px; }
    .signs div { flex: 1; border-top: 1px solid #111; padding-top: 4px; text-align: center; font-size: 8.5px; color: #333; }
  </style>
</head>
<body>
  ${sheets.join('')}
</body>
</html>`;
}
