function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value) {
  const num = Math.round((Number(value) || 0) * 100) / 100;
  const [intPart, decPart] = Math.abs(num).toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${num < 0 ? '-' : ''}${grouped}.${decPart}`;
}

function wageUnit(row, labels) {
  if (row.wageType === 'MONTHLY') return labels.month;
  if (row.wageType === 'HOURLY') return labels.hour;
  return labels.day;
}

/**
 * Build a printable A4-landscape HTML document for the monthly salary register.
 */
export function buildRojgarSalaryRegisterHtml({
  rows = [],
  summary = {},
  monthLabel = '',
  storeName = '',
  labels = {}
}) {
  const bodyRows = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(row.employeeCode || '—')}</td>
          <td>
            <strong>${escapeHtml(row.name || '')}</strong>
            <span class="muted">${escapeHtml(row.roleTitle || '')}</span>
          </td>
          <td>${escapeHtml(row.monthLabel || monthLabel || '—')}</td>
          <td class="num">${formatMoney(row.wageRate)} / ${escapeHtml(wageUnit(row, labels))}</td>
          <td class="center">${Number(row.presentDays || 0)}</td>
          <td class="num">${formatMoney(row.grossSalary)}</td>
          <td class="num">${formatMoney(row.pf)}</td>
          <td class="num">${formatMoney(row.tds)}</td>
          <td class="num">${formatMoney(row.esic)}</td>
          <td class="num">${formatMoney(row.pt)}</td>
          <td class="num">${formatMoney(row.allowance)}</td>
          <td class="num">${formatMoney(row.deduction)}</td>
          <td class="num">${formatMoney(row.advance)}</td>
          <td class="num">${formatMoney(row.bonus)}</td>
          <td class="num strong">${formatMoney(row.netSalary)}</td>
          <td class="sign"></td>
        </tr>`
    )
    .join('');

  const totalRow = `
    <tr class="totals">
      <td colspan="3">${escapeHtml(labels.total)} (${Number(summary.workerCount || 0)})</td>
      <td></td>
      <td class="center">${Number(summary.totalPresentDays || 0)}</td>
      <td class="num">${formatMoney(summary.totalGross)}</td>
      <td class="num">${formatMoney(summary.totalPf)}</td>
      <td class="num">${formatMoney(summary.totalTds)}</td>
      <td class="num">${formatMoney(summary.totalEsic)}</td>
      <td class="num">${formatMoney(summary.totalPt)}</td>
      <td class="num">${formatMoney(summary.totalAllowance)}</td>
      <td class="num">${formatMoney(summary.totalDeduction)}</td>
      <td class="num">${formatMoney(summary.totalAdvance)}</td>
      <td class="num">${formatMoney(summary.totalBonus)}</td>
      <td class="num strong">${formatMoney(summary.totalNet)}</td>
      <td class="sign"></td>
    </tr>`;

  const generatedOn = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(labels.title || 'Salary Register')} - ${escapeHtml(monthLabel)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111; font-family: Arial, Helvetica, sans-serif; font-size: 9px; }
    .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 1.5px solid #111; padding-bottom: 6px; margin-bottom: 8px; }
    h1 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: 0.3px; }
    .sub { margin-top: 2px; font-size: 11px; font-weight: 600; }
    .meta { text-align: right; font-size: 9px; color: #333; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #999; padding: 3px 4px; vertical-align: top; }
    th { background: #eeeeee; font-size: 8px; text-transform: uppercase; letter-spacing: 0.2px; }
    td.num, th.num { text-align: right; }
    td.center, th.center { text-align: center; }
    td.strong { font-weight: 700; }
    .muted { display: block; color: #666; font-size: 7.5px; margin-top: 1px; }
    .sign { width: 64px; min-width: 64px; height: 26px; }
    tr.totals td { background: #f5f5f5; font-weight: 700; }
    .note { margin-top: 5px; color: #444; font-size: 8.5px; }
    .note + .note { margin-top: 2px; }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${escapeHtml(storeName || labels.title || 'Salary Register')}</h1>
      <div class="sub">${escapeHtml(labels.title || 'Salary Register')} — ${escapeHtml(monthLabel)}</div>
    </div>
    <div class="meta">${escapeHtml(labels.generatedOn)}: ${escapeHtml(generatedOn)}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th>${escapeHtml(labels.employeeCode)}</th>
        <th>${escapeHtml(labels.name)}</th>
        <th>${escapeHtml(labels.month)}</th>
        <th class="num">${escapeHtml(labels.salary)}</th>
        <th class="center">${escapeHtml(labels.presentAttendance)}</th>
        <th class="num">${escapeHtml(labels.grossSalary)}</th>
        <th class="num">${escapeHtml(labels.pf)}</th>
        <th class="num">${escapeHtml(labels.tds)}</th>
        <th class="num">${escapeHtml(labels.esic)}</th>
        <th class="num">${escapeHtml(labels.pt)}</th>
        <th class="num">${escapeHtml(labels.allowance)}</th>
        <th class="num">${escapeHtml(labels.deduction)}</th>
        <th class="num">${escapeHtml(labels.advance)}</th>
        <th class="num">${escapeHtml(labels.bonus)}</th>
        <th class="num">${escapeHtml(labels.netSalary)}</th>
        <th>${escapeHtml(labels.sign)}</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
      ${totalRow}
    </tbody>
  </table>

  <div class="note">${escapeHtml(labels.formula)}</div>
  <div class="note">${escapeHtml(labels.statutoryNote)}</div>
  ${labels.allowanceNote ? `<div class="note">${escapeHtml(labels.allowanceNote)}</div>` : ''}
</body>
</html>`;
}

/**
 * Print the salary register through an isolated hidden iframe.
 */
export function printRojgarSalaryRegister(options) {
  const html = buildRojgarSalaryRegisterHtml(options);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  let cleaned = false;
  const cleanup = (delayMs = 60000) => {
    setTimeout(() => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, delayMs);
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup(0);
    const w = window.open('', '_blank', 'width=1000,height=700');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 250);
    }
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow.addEventListener('afterprint', () => cleanup(500), { once: true });
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      cleanup(60000);
    }
  }, 180);
}
