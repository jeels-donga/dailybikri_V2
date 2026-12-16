import { formatDateDDMMYYYY } from './whatsapp';

export const GST_STATE_MAP: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli', '27': 'Maharashtra', '28': 'Andhra Pradesh',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala',
  '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh'
};

export function getPlaceOfSupply(gstin?: string): string {
  if (gstin && gstin.trim().length >= 2) {
    const code = gstin.trim().substring(0, 2);
    if (GST_STATE_MAP[code]) return GST_STATE_MAP[code];
  }
  return 'Gujarat';
}

export function numberToIndianWords(num?: number | string): string {
  const n = Math.round(Number(num) || 0);
  if (n === 0) return 'Rupees Zero Only';

  const a = [
    '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ',
    'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ',
    'Seventeen ', 'Eighteen ', 'Nineteen '
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function inWords(val: number): string {
    const numStr = ('000000000' + val).slice(-9);
    const match = numStr.match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!match) return '';
    let str = '';
    str += Number(match[1]) !== 0 ? (a[Number(match[1])] || b[Number(match[1][0])] + ' ' + a[Number(match[1][1])]) + 'Crore ' : '';
    str += Number(match[2]) !== 0 ? (a[Number(match[2])] || b[Number(match[2][0])] + ' ' + a[Number(match[2][1])]) + 'Lakh ' : '';
    str += Number(match[3]) !== 0 ? (a[Number(match[3])] || b[Number(match[3][0])] + ' ' + a[Number(match[3][1])]) + 'Thousand ' : '';
    str += Number(match[4]) !== 0 ? (a[Number(match[4])] || b[Number(match[4][0])] + ' ' + a[Number(match[4][1])]) + 'Hundred ' : '';
    str += Number(match[5]) !== 0 ? (str !== '' ? 'and ' : '') + (a[Number(match[5])] || b[Number(match[5][0])] + ' ' + a[Number(match[5][1])]) : '';
    return str.trim();
  }

  return `Rupees ${inWords(n)} Only`;
}

export function formatIndianCurrency(val?: number | string, decimals = 2): string {
  const num = Number(val) || 0;
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatFullPrintedOn(d?: string | number | Date): string {
  const date = new Date(d || Date.now());
  const dateStr = formatDateDDMMYYYY(date);
  const timeStr = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return `${dateStr} ${timeStr}`;
}

export function formatLocalDateTimeInput(dateVal?: string | number | Date): string {
  const d = dateVal ? new Date(dateVal) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateInput(dateVal?: string | number | Date): string {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

export function formatDisplayDate(val?: string | number | Date): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getTodayStr(): string {
  return new Date().toISOString().split('T')[0];
}

const COLOR_NAME_TO_HEX: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#EF4444',
  green: '#10B981',
  blue: '#3B82F6',
  yellow: '#FACC15',
  orange: '#F97316',
  purple: '#A855F7',
  pink: '#EC4899',
  brown: '#78350F',
  gray: '#6B7280',
  grey: '#6B7280',
  navy: '#1E3A8A',
  teal: '#14B8A6',
  maroon: '#800000',
  olive: '#84CC16',
  cyan: '#06B6D4',
  magenta: '#D946EF',
  silver: '#D1D5DB',
  gold: '#EAB308',
  beige: '#F5F5DC',
  coral: '#FB7185',
  indigo: '#6366F1',
};

export function resolveColorHex(str?: string): string {
  if (!str) return '#000000';
  const clean = str.trim().toLowerCase();
  if (clean.startsWith('#')) return clean;
  if (COLOR_NAME_TO_HEX[clean]) return COLOR_NAME_TO_HEX[clean];
  return '#71717a';
}

export function paginate<T>(items: T[] = [], currentPage = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const totalItems = list.length;
  const size = Math.max(1, Number(pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(totalItems / size));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const start = (safePage - 1) * size;
  return {
    slice: list.slice(start, start + size),
    totalItems,
    totalPages,
    safePage,
  };
}
