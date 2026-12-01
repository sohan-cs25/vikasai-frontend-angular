/**
 * ISO 3166-1 alpha-2 country codes, for "Default country for phone numbers"
 * (06-admin FE-ADM-4). Names come from the browser (`Intl.DisplayNames`), in English.
 */
export const COUNTRY_CODES: readonly string[] = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ ' +
  'BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM ' +
  'DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS ' +
  'GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN ' +
  'KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ ' +
  'MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM ' +
  'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV ' +
  'SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI ' +
  'VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

const names = new Intl.DisplayNames(['en'], { type: 'region' });

/** "India (IN)"; the code alone if the browser has no name for it. */
export function countryLabel(code: string): string {
  const name = names.of(code);
  return name && name !== code ? `${name} (${code})` : code;
}

/**
 * IANA time zones to suggest for the business time zone (FE-ADM-4): the browser's list,
 * plus UTC and India's current name, which some browsers list under older names.
 */
export function timeZones(): readonly string[] {
  const zones = new Set(Intl.supportedValuesOf('timeZone'));
  zones.add('Asia/Kolkata');
  zones.add('UTC');
  return [...zones].sort();
}

/** Whether the browser accepts the name as a time zone (the backend checks it too). */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: name });
    return name.trim() !== '';
  } catch {
    return false;
  }
}
