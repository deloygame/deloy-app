export const COUNTRIES = [
  ['AZ', '🇦🇿', ['az', 'ru']],
  ['TR', '🇹🇷', ['tr']],
  ['RU', '🇷🇺', ['ru']],
  ['KZ', '🇰🇿', ['kk', 'ru']],
  ['UZ', '🇺🇿', ['uz', 'ru']],
  ['GE', '🇬🇪', ['ka']],
  ['BY', '🇧🇾', ['ru', 'be']],
  ['KG', '🇰🇬', ['ky', 'ru']],
  ['IN', '🇮🇳', ['hi', 'en']],
  ['BR', '🇧🇷', ['pt']],
  ['ID', '🇮🇩', ['id']],
  ['US', '🇺🇸', ['en', 'es']],
  ['MX', '🇲🇽', ['es']],
  ['PH', '🇵🇭', ['fil', 'en']],
  ['NG', '🇳🇬', ['en']],
  ['PK', '🇵🇰', ['ur', 'en']],
  ['BD', '🇧🇩', ['bn']],
  ['VN', '🇻🇳', ['vi']],
  ['GB', '🇬🇧', ['en']],
  ['DE', '🇩🇪', ['de']],
  ['FR', '🇫🇷', ['fr']],
  ['IT', '🇮🇹', ['it']],
  ['ES', '🇪🇸', ['es']],
  ['PL', '🇵🇱', ['pl']],
  ['NL', '🇳🇱', ['nl', 'en']],
  ['UA', '🇺🇦', ['uk']],
  ['RO', '🇷🇴', ['ro']],
  ['SE', '🇸🇪', ['sv']],
  ['CH', '🇨🇭', ['de', 'fr', 'it']],
  ['PT', '🇵🇹', ['pt']],
  ['SA', '🇸🇦', ['ar']],
  ['AE', '🇦🇪', ['ar', 'en']],
  ['EG', '🇪🇬', ['ar']],
  ['IQ', '🇮🇶', ['ar', 'ku']],
  ['MA', '🇲🇦', ['ar', 'fr']],
  ['DZ', '🇩🇿', ['ar', 'fr']],
  ['CO', '🇨🇴', ['es']],
  ['AR', '🇦🇷', ['es']],
  ['PE', '🇵🇪', ['es']],
  ['CL', '🇨🇱', ['es']],
  ['JP', '🇯🇵', ['ja']],
  ['KR', '🇰🇷', ['ko']],
  ['TH', '🇹🇭', ['th']],
  ['MY', '🇲🇾', ['ms', 'en']],
  ['TW', '🇹🇼', ['zh-TW']],
  ['AU', '🇦🇺', ['en']],
  ['CA', '🇨🇦', ['en', 'fr']],
  ['ZA', '🇿🇦', ['en']],
  ['IL', '🇮🇱', ['he', 'en']],
  ['SG', '🇸🇬', ['en', 'zh-CN']]
];

const COUNTRY_NAMES = {
  AZ: 'Azerbaijan', TR: 'Türkiye', RU: 'Russia', KZ: 'Kazakhstan', UZ: 'Uzbekistan',
  GE: 'Georgia', BY: 'Belarus', KG: 'Kyrgyzstan', IN: 'India', BR: 'Brazil',
  ID: 'Indonesia', US: 'United States', MX: 'Mexico', PH: 'Philippines', NG: 'Nigeria',
  PK: 'Pakistan', BD: 'Bangladesh', VN: 'Vietnam', GB: 'United Kingdom', DE: 'Germany',
  FR: 'France', IT: 'Italy', ES: 'Spain', PL: 'Poland', NL: 'Netherlands',
  UA: 'Ukraine', RO: 'Romania', SE: 'Sweden', CH: 'Switzerland', PT: 'Portugal',
  SA: 'Saudi Arabia', AE: 'United Arab Emirates', EG: 'Egypt', IQ: 'Iraq',
  MA: 'Morocco', DZ: 'Algeria', CO: 'Colombia', AR: 'Argentina', PE: 'Peru',
  CL: 'Chile', JP: 'Japan', KR: 'South Korea', TH: 'Thailand', MY: 'Malaysia',
  TW: 'Taiwan', AU: 'Australia', CA: 'Canada', ZA: 'South Africa', IL: 'Israel',
  SG: 'Singapore'
};

const COUNTRY_NAMES_RU = {
  AZ: 'Азербайджан', TR: 'Турция', RU: 'Россия', KZ: 'Казахстан', UZ: 'Узбекистан',
  GE: 'Грузия', BY: 'Беларусь', KG: 'Кыргызстан', IN: 'Индия', BR: 'Бразилия',
  ID: 'Индонезия', US: 'США', MX: 'Мексика', PH: 'Филиппины', NG: 'Нигерия',
  PK: 'Пакистан', BD: 'Бангладеш', VN: 'Вьетнам', GB: 'Великобритания', DE: 'Германия',
  FR: 'Франция', IT: 'Италия', ES: 'Испания', PL: 'Польша', NL: 'Нидерланды',
  UA: 'Украина', RO: 'Румыния', SE: 'Швеция', CH: 'Швейцария', PT: 'Португалия',
  SA: 'Саудовская Аравия', AE: 'ОАЭ', EG: 'Египет', IQ: 'Ирак',
  MA: 'Марокко', DZ: 'Алжир', CO: 'Колумбия', AR: 'Аргентина', PE: 'Перу',
  CL: 'Чили', JP: 'Япония', KR: 'Южная Корея', TH: 'Таиланд', MY: 'Малайзия',
  TW: 'Тайвань', AU: 'Австралия', CA: 'Канада', ZA: 'ЮАР', IL: 'Израиль',
  SG: 'Сингапур'
};

export function countryName(code, locale = 'en') {
  const entry = COUNTRIES.find(([id]) => id === code);
  if (!entry) return '';
  const language = String(locale || 'en').replace('_', '-').split('-')[0].toLowerCase();
  if (language === 'ru') return COUNTRY_NAMES_RU[code];
  try {
    const name = new Intl.DisplayNames([locale, language, 'en'], { type: 'region' }).of(code);
    return name && name.toUpperCase() !== code ? name : COUNTRY_NAMES[code];
  } catch {
    return COUNTRY_NAMES[code];
  }
}

export function countryRecord(code) {
  const entry = COUNTRIES.find(([id]) => id === code);
  return entry ? { code: entry[0], flag: entry[1], languages: entry[2] } : null;
}

export function countryLabel(code, locale = 'en') {
  const country = countryRecord(code);
  return country ? country.flag + ' ' + countryName(country.code, locale) : '';
}
