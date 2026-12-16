export interface BusinessSelectOption {
  value: string;
  label: string;
  raw?: boolean;
}

export const BUSINESS_TYPE_OPTIONS: BusinessSelectOption[] = [
  { value: 'Retail', label: 'Retail' },
  { value: 'Wholesale', label: 'Wholesale' },
  { value: 'Distributor', label: 'Distributor' },
  { value: 'Manufacturer', label: 'Manufacturer' },
  { value: 'Service Provider', label: 'Service Provider' },
  { value: 'Trader', label: 'Trader' },
  { value: 'Importer / Exporter', label: 'Importer / Exporter' },
  { value: 'Other', label: 'Other' },
];

export const BUSINESS_CATEGORY_OPTIONS: BusinessSelectOption[] = [
  { value: 'Grocery / Kirana', label: 'Grocery / Kirana' },
  { value: 'Textile', label: 'Textile' },
  { value: 'Garment', label: 'Garment' },
  { value: 'Electronics', label: 'Electronics' },
  { value: 'AC & Refrigeration', label: 'AC & Refrigeration' },
  { value: 'Mobile Shop', label: 'Mobile Shop' },
  { value: 'Computer & CCTV', label: 'Computer & CCTV' },
  { value: 'Hardware & Plywood', label: 'Hardware & Plywood' },
  { value: 'Building Material', label: 'Building Material' },
  { value: 'Furniture', label: 'Furniture' },
  { value: 'Ceramic', label: 'Ceramic' },
  { value: 'Auto Parts', label: 'Auto Parts' },
  { value: 'Diamond & Jewelry', label: 'Diamond & Jewelry' },
  { value: 'Cosmetic', label: 'Cosmetic' },
  { value: 'Stationary', label: 'Stationary' },
  { value: 'Footwear', label: 'Footwear' },
  { value: 'Pharmacy / Medical', label: 'Pharmacy / Medical' },
  { value: 'Restaurant / Cafe', label: 'Restaurant / Cafe' },
  { value: 'Bakery & Sweets', label: 'Bakery & Sweets' },
  { value: 'Agriculture', label: 'Agriculture' },
  { value: 'Chemical', label: 'Chemical' },
  { value: 'Packaging', label: 'Packaging' },
  { value: 'Printing & Designing', label: 'Printing & Designing' },
  { value: 'IT Company', label: 'IT Company' },
  { value: 'Marketing Agency', label: 'Marketing Agency' },
  { value: 'E-commerce', label: 'E-commerce' },
  { value: 'Rental Services', label: 'Rental Services' },
  { value: 'Travel Agency', label: 'Travel Agency' },
  { value: 'Scrap', label: 'Scrap' },
  { value: 'Fire Safety', label: 'Fire Safety' },
  { value: 'General Store', label: 'General Store' },
  { value: 'Other', label: 'Other' },
];

export function resolveBusinessOptions(
  options: BusinessSelectOption[],
  currentValue?: string | null
): BusinessSelectOption[] {
  const clean = String(currentValue || '').trim();
  if (!clean || options.some((opt) => opt.value === clean)) {
    return options;
  }
  return [...options, { value: clean, label: clean, raw: true }];
}
