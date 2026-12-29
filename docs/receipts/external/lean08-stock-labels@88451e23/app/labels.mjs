// Screen text for the stock-receiving screen, in Vietnamese and English.
// Follows Silk platform.i18n-locale-invariants@0.1.0 (see receipt.json):
//  R01 Vietnamese is the source and is required; an English catalog with an
//      unknown key or different {params} is refused when it is declared.
//  R02 A missing translation falls back to Vietnamese, then to the key itself.
//  R03/R04 An unknown or missing locale means Vietnamese.
// Labels are looked up by key; code must never branch on displayed text.

export const DEFAULT_LOCALE = 'vi';

const vi = {
  'receipt.title': 'Nhập kho',
  'receipt.item': 'Mặt hàng',
  'receipt.lot': 'Số lô',
  'receipt.expiry': 'Hạn sử dụng',
  'receipt.quantity': 'Số lượng',
  'receipt.save': 'Lưu',
  'receipt.error.quantityMin': 'Số lượng phải lớn hơn {min}',
};

const en = {
  'receipt.title': 'Stock receipt',
  'receipt.item': 'Item',
  'receipt.lot': 'Lot',
  'receipt.expiry': 'Expiry date',
  'receipt.quantity': 'Quantity',
  'receipt.save': 'Save',
  'receipt.error.quantityMin': 'Quantity must be greater than {min}',
};

const PARAM_RE = /\{(\w+)\}/g;

function paramsOf(text) {
  return [...new Set([...text.matchAll(PARAM_RE)].map((m) => m[1]))].sort();
}

/**
 * Declare a catalog. Vietnamese is the source and is required (R01).
 * Each translation must use only known keys and exactly the same params.
 * Throws on any violation, so a bad catalog fails at load, not on screen.
 */
export function defineMessages({ vi: source, ...translations }) {
  if (!source || typeof source !== 'object' || Object.keys(source).length === 0) {
    throw new Error('defineMessages: Vietnamese (vi) catalog is required');
  }
  for (const [locale, catalog] of Object.entries(translations)) {
    for (const [key, text] of Object.entries(catalog)) {
      if (!Object.hasOwn(source, key)) {
        throw new Error(`defineMessages: ${locale} has unknown key "${key}"`);
      }
      const want = paramsOf(source[key]).join(',');
      const got = paramsOf(text).join(',');
      if (want !== got) {
        throw new Error(
          `defineMessages: ${locale} key "${key}" has params {${got}}, expected {${want}}`,
        );
      }
    }
  }
  return Object.freeze({
    vi: Object.freeze({ ...source }),
    ...Object.fromEntries(
      Object.entries(translations).map(([l, c]) => [l, Object.freeze({ ...c })]),
    ),
  });
}

export const messages = defineMessages({ vi, en });

export const KEYS = Object.freeze(Object.keys(vi));

function interpolate(text, params) {
  if (!params) return text;
  return text.replace(PARAM_RE, (whole, name) =>
    Object.hasOwn(params, name) && params[name] != null ? String(params[name]) : whole,
  );
}

/**
 * Translate a key.
 * Unknown or missing locale → Vietnamese (R03). Missing translation →
 * Vietnamese, then the key itself, so the screen is never blank (R02).
 */
export function makeT(catalogs) {
  const source = catalogs[DEFAULT_LOCALE];
  return function translate(locale, key, params) {
    const catalog = Object.hasOwn(catalogs, locale) ? catalogs[locale] : source;
    const text = Object.hasOwn(catalog, key)
      ? catalog[key]
      : Object.hasOwn(source, key)
        ? source[key]
        : key;
    return interpolate(text, params);
  };
}

export const t = makeT(messages);
