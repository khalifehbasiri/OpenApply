// ISO 3166-1 alpha-2 codes; names come from the platform (Intl.DisplayNames).
const CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  );

const names = new Intl.DisplayNames(['en'], { type: 'region' });

export const COUNTRIES = CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name));

export const countryName = (code: string | undefined | null) => (code ? (names.of(code.toUpperCase()) ?? code) : '');

// Extra names forms and postings use for the same country.
const SYNONYMS: Record<string, string[]> = {
  US: ['usa', 'u.s.', 'u.s.a.', 'united states of america', 'america'],
  GB: ['uk', 'u.k.', 'great britain', 'england', 'scotland', 'wales', 'britain'],
  AE: ['uae'],
  KR: ['south korea', 'korea'],
  NL: ['holland'],
};

/** Country codes whose name or synonym appears as a phrase in the text. */
export function countriesIn(text: string): string[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z.\s]/g, ' ').replace(/\s+/g, ' ')} `;
  return COUNTRIES.filter(({ code, name }) =>
    [name.toLowerCase(), ...(SYNONYMS[code] ?? [])].some((n) => t.includes(` ${n} `) || t.includes(` ${n}.`)),
  ).map((c) => c.code);
}

/** Resolve a free-form country string (name, code or synonym) to a code. */
export function toCountryCode(text: string): string | undefined {
  const t = text.trim().toLowerCase();
  if (/^[a-z]{2}$/.test(t) && CODES.includes(t.toUpperCase())) return t.toUpperCase();
  return COUNTRIES.find((c) => c.name.toLowerCase() === t)?.code ?? countriesIn(t)[0];
}

export const CURRENCIES: string[] = Intl.supportedValuesOf('currency');
export const TIMEZONES: string[] = Intl.supportedValuesOf('timeZone');

// Default currency per country for salary sanity checks (most common job markets).
export const COUNTRY_CURRENCY: Record<string, string> = {
  US: 'USD', CA: 'CAD', GB: 'GBP', AU: 'AUD', NZ: 'NZD', IE: 'EUR', DE: 'EUR', FR: 'EUR', NL: 'EUR', ES: 'EUR', IT: 'EUR',
  PT: 'EUR', BE: 'EUR', AT: 'EUR', FI: 'EUR', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', IN: 'INR', JP: 'JPY',
  SG: 'SGD', HK: 'HKD', AE: 'AED', IL: 'ILS', BR: 'BRL', MX: 'MXN', ZA: 'ZAR', CN: 'CNY', KR: 'KRW',
};
