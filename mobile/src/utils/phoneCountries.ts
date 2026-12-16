/**
 * Country calling codes, subscriber digit-length rules, and phone parsing/validation helpers.
 * Mirrors shared/phoneCountries.js for the Expo/React Native app.
 */

export interface PhoneCountry {
  iso: string;
  name: string;
  dialCode: string;
  minLength: number;
  maxLength: number;
  example: string;
}

export interface ParsedPhoneValue {
  country: PhoneCountry;
  nationalNumber: string;
}

export interface PhoneInputChangeResult {
  nextCountry: PhoneCountry;
  nextDigits: string;
  nextValue: string;
}

export interface PhoneValidationResult {
  valid: boolean;
  reason: 'required' | 'length' | null;
  country: PhoneCountry;
  nationalNumber: string;
}

export const DEFAULT_PHONE_COUNTRY_ISO = 'IN';

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso: 'IN', name: 'India', dialCode: '91', minLength: 10, maxLength: 10, example: '9876543210' },
  { iso: 'US', name: 'United States', dialCode: '1', minLength: 10, maxLength: 10, example: '4155552671' },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '971', minLength: 9, maxLength: 9, example: '501234567' },
  { iso: 'GB', name: 'United Kingdom', dialCode: '44', minLength: 9, maxLength: 10, example: '7911123456' },
  { iso: 'SA', name: 'Saudi Arabia', dialCode: '966', minLength: 9, maxLength: 9, example: '512345678' },
  { iso: 'SG', name: 'Singapore', dialCode: '65', minLength: 8, maxLength: 8, example: '81234567' },
  { iso: 'AU', name: 'Australia', dialCode: '61', minLength: 9, maxLength: 9, example: '412345678' },
  { iso: 'CA', name: 'Canada', dialCode: '1', minLength: 10, maxLength: 10, example: '4165550199' },
  { iso: 'NP', name: 'Nepal', dialCode: '977', minLength: 8, maxLength: 10, example: '9801234567' },
  { iso: 'BD', name: 'Bangladesh', dialCode: '880', minLength: 10, maxLength: 10, example: '1712345678' },
  { iso: 'LK', name: 'Sri Lanka', dialCode: '94', minLength: 9, maxLength: 9, example: '712345678' },
  { iso: 'PK', name: 'Pakistan', dialCode: '92', minLength: 10, maxLength: 10, example: '3001234567' },
  { iso: 'MY', name: 'Malaysia', dialCode: '60', minLength: 9, maxLength: 10, example: '123456789' },
  { iso: 'QA', name: 'Qatar', dialCode: '974', minLength: 8, maxLength: 8, example: '33123456' },
  { iso: 'KW', name: 'Kuwait', dialCode: '965', minLength: 8, maxLength: 8, example: '50012345' },
  { iso: 'OM', name: 'Oman', dialCode: '968', minLength: 8, maxLength: 8, example: '92123456' },
  { iso: 'BH', name: 'Bahrain', dialCode: '973', minLength: 8, maxLength: 8, example: '36123456' },
  { iso: 'DE', name: 'Germany', dialCode: '49', minLength: 10, maxLength: 11, example: '15123456789' },
  { iso: 'FR', name: 'France', dialCode: '33', minLength: 9, maxLength: 9, example: '612345678' },
  { iso: 'IT', name: 'Italy', dialCode: '39', minLength: 9, maxLength: 10, example: '3123456789' },
  { iso: 'ES', name: 'Spain', dialCode: '34', minLength: 9, maxLength: 9, example: '612345678' },
  { iso: 'NL', name: 'Netherlands', dialCode: '31', minLength: 9, maxLength: 9, example: '612345678' },
  { iso: 'CH', name: 'Switzerland', dialCode: '41', minLength: 9, maxLength: 9, example: '781234567' },
  { iso: 'SE', name: 'Sweden', dialCode: '46', minLength: 9, maxLength: 10, example: '701234567' },
  { iso: 'NO', name: 'Norway', dialCode: '47', minLength: 8, maxLength: 8, example: '41234567' },
  { iso: 'DK', name: 'Denmark', dialCode: '45', minLength: 8, maxLength: 8, example: '20123456' },
  { iso: 'IE', name: 'Ireland', dialCode: '353', minLength: 9, maxLength: 9, example: '851234567' },
  { iso: 'PT', name: 'Portugal', dialCode: '351', minLength: 9, maxLength: 9, example: '912345678' },
  { iso: 'PL', name: 'Poland', dialCode: '48', minLength: 9, maxLength: 9, example: '501234567' },
  { iso: 'JP', name: 'Japan', dialCode: '81', minLength: 10, maxLength: 10, example: '9012345678' },
  { iso: 'KR', name: 'South Korea', dialCode: '82', minLength: 9, maxLength: 10, example: '1012345678' },
  { iso: 'CN', name: 'China', dialCode: '86', minLength: 11, maxLength: 11, example: '13123456789' },
  { iso: 'HK', name: 'Hong Kong', dialCode: '852', minLength: 8, maxLength: 8, example: '51234567' },
  { iso: 'TW', name: 'Taiwan', dialCode: '886', minLength: 9, maxLength: 9, example: '912345678' },
  { iso: 'ID', name: 'Indonesia', dialCode: '62', minLength: 9, maxLength: 12, example: '81234567890' },
  { iso: 'TH', name: 'Thailand', dialCode: '66', minLength: 9, maxLength: 9, example: '812345678' },
  { iso: 'VN', name: 'Vietnam', dialCode: '84', minLength: 9, maxLength: 10, example: '912345678' },
  { iso: 'PH', name: 'Philippines', dialCode: '63', minLength: 10, maxLength: 10, example: '9171234567' },
  { iso: 'NZ', name: 'New Zealand', dialCode: '64', minLength: 8, maxLength: 10, example: '211234567' },
  { iso: 'ZA', name: 'South Africa', dialCode: '27', minLength: 9, maxLength: 9, example: '711234567' },
  { iso: 'NG', name: 'Nigeria', dialCode: '234', minLength: 10, maxLength: 10, example: '8021234567' },
  { iso: 'KE', name: 'Kenya', dialCode: '254', minLength: 9, maxLength: 9, example: '712345678' },
  { iso: 'EG', name: 'Egypt', dialCode: '20', minLength: 10, maxLength: 10, example: '1001234567' },
  { iso: 'BR', name: 'Brazil', dialCode: '55', minLength: 10, maxLength: 11, example: '11912345678' },
  { iso: 'MX', name: 'Mexico', dialCode: '52', minLength: 10, maxLength: 10, example: '5512345678' },
  { iso: 'RU', name: 'Russia', dialCode: '7', minLength: 10, maxLength: 10, example: '9123456789' },
  { iso: 'TR', name: 'Turkey', dialCode: '90', minLength: 10, maxLength: 10, example: '5012345678' },
  { iso: 'IL', name: 'Israel', dialCode: '972', minLength: 9, maxLength: 9, example: '501234567' },
];

const COUNTRY_BY_ISO = new Map<string, PhoneCountry>(
  PHONE_COUNTRIES.map((country) => [country.iso, country])
);
const COUNTRIES_BY_DIAL_DESC = [...PHONE_COUNTRIES].sort(
  (a, b) => b.dialCode.length - a.dialCode.length
);

export function getPhoneCountryByIso(iso?: string): PhoneCountry {
  const key = String(iso || '').trim().toUpperCase();
  return (
    COUNTRY_BY_ISO.get(key) ||
    COUNTRY_BY_ISO.get(DEFAULT_PHONE_COUNTRY_ISO) ||
    PHONE_COUNTRIES[0]
  );
}

/**
 * Parse a stored phone value (e.g. "+919876543210" or legacy "9876543210") into
 * the matched country metadata and national subscriber digits.
 */
export function parsePhoneValue(
  rawValue?: string | null,
  preferredIso = DEFAULT_PHONE_COUNTRY_ISO
): ParsedPhoneValue {
  const preferred = getPhoneCountryByIso(preferredIso);
  const raw = String(rawValue || '').trim();
  if (!raw) {
    return { country: preferred, nationalNumber: '' };
  }

  if (raw.startsWith('+')) {
    const allDigits = raw.replace(/\D/g, '');
    if (allDigits.startsWith(preferred.dialCode)) {
      return {
        country: preferred,
        nationalNumber: allDigits.slice(preferred.dialCode.length),
      };
    }
    const matched = COUNTRIES_BY_DIAL_DESC.find((country) =>
      allDigits.startsWith(country.dialCode)
    );
    if (matched) {
      return {
        country: matched,
        nationalNumber: allDigits.slice(matched.dialCode.length),
      };
    }
    return { country: preferred, nationalNumber: allDigits };
  }

  return {
    country: preferred,
    nationalNumber: raw.replace(/\D/g, ''),
  };
}

export function formatPhoneValue(
  countryOrIso?: PhoneCountry | string,
  nationalDigits?: string | null
): string {
  const country =
    typeof countryOrIso === 'string'
      ? getPhoneCountryByIso(countryOrIso)
      : countryOrIso || getPhoneCountryByIso(DEFAULT_PHONE_COUNTRY_ISO);
  const digits = String(nationalDigits || '').replace(/\D/g, '');
  if (!digits) return '';
  return `+${country.dialCode}${digits}`;
}

export function applyPhoneInputChange(
  rawText?: string | null,
  currentCountryIso = DEFAULT_PHONE_COUNTRY_ISO
): PhoneInputChangeResult {
  const text = String(rawText || '').trim();
  const currentCountry = getPhoneCountryByIso(currentCountryIso);

  if (text.startsWith('+')) {
    const parsed = parsePhoneValue(text, currentCountry.iso);
    const nextDigits = parsed.nationalNumber.slice(0, parsed.country.maxLength);
    return {
      nextCountry: parsed.country,
      nextDigits,
      nextValue: formatPhoneValue(parsed.country, nextDigits),
    };
  }

  const nextDigits = text.replace(/\D/g, '').slice(0, currentCountry.maxLength);
  return {
    nextCountry: currentCountry,
    nextDigits,
    nextValue: formatPhoneValue(currentCountry, nextDigits),
  };
}

export function validatePhoneNumber(
  rawValue?: string | null,
  { iso, required = false }: { iso?: string; required?: boolean } = {}
): PhoneValidationResult {
  const { country, nationalNumber } = parsePhoneValue(
    rawValue,
    iso || DEFAULT_PHONE_COUNTRY_ISO
  );
  if (!nationalNumber) {
    return {
      valid: !required,
      reason: required ? 'required' : null,
      country,
      nationalNumber: '',
    };
  }

  if (nationalNumber.length < country.minLength || nationalNumber.length > country.maxLength) {
    return {
      valid: false,
      reason: 'length',
      country,
      nationalNumber,
    };
  }

  return {
    valid: true,
    reason: null,
    country,
    nationalNumber,
  };
}
