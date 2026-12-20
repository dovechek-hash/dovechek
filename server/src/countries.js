'use strict';
// DOVECHEK country list — all 195 countries (193 UN members + Palestine +
// Vatican City). Canada, Nigeria, UK and US pinned first, rest alphabetical.
// Stored names stay exactly "UK" and "US" for existing reports/filters.
// Keep in sync with public/js/countries.js (same list, ES-module copy).
const PINNED_COUNTRIES = ["Canada", "Nigeria", "UK", "US"];
const COUNTRY_NAMES = [
  "Canada", "Nigeria", "UK", "US", "Afghanistan", "Albania", "Algeria", "Andorra", "Angola",
  "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain",
  "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia",
  "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi",
  "Cabo Verde", "Cambodia", "Cameroon", "Central African Republic", "Chad", "Chile", "China", "Colombia",
  "Comoros", "Congo", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czechia", "DR Congo", "Denmark",
  "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea",
  "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France", "Gabon", "Gambia", "Georgia",
  "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau", "Guyana", "Haiti",
  "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy",
  "Ivory Coast", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kuwait", "Kyrgyzstan",
  "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg",
  "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania",
  "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco",
  "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger",
  "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama",
  "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia",
  "Rwanda", "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa",
  "San Marino", "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone",
  "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea",
  "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "Tajikistan",
  "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Turkey",
  "Turkmenistan", "Tuvalu", "Uganda", "Ukraine", "United Arab Emirates", "Uruguay", "Uzbekistan", "Vanuatu",
  "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe"
];
const ALIASES = {
  'united kingdom': 'UK', 'great britain': 'UK', 'britain': 'UK', 'england': 'UK',
  'united states': 'US', 'united states of america': 'US', 'usa': 'US', 'america': 'US',
  'democratic republic of the congo': 'DR Congo', 'drc': 'DR Congo',
  'republic of the congo': 'Congo', 'cote d\'ivoire': 'Ivory Coast',
  'korea': 'South Korea', 'republic of korea': 'South Korea',
  'russian federation': 'Russia', 'iran (islamic republic of)': 'Iran',
  'syrian arab republic': 'Syria', 'lao pdr': 'Laos', 'viet nam': 'Vietnam',
  'tanzania, united republic of': 'Tanzania', 'moldova, republic of': 'Moldova',
  'bolivia, plurinational state of': 'Bolivia', 'venezuela, bolivarian republic of': 'Venezuela',
  'brunei darussalam': 'Brunei', 'czech republic': 'Czechia',
  'swaziland': 'Eswatini', 'macedonia': 'North Macedonia',
  'cape verde': 'Cabo Verde', 'east timor': 'Timor-Leste',
  'the gambia': 'Gambia', 'the bahamas': 'Bahamas', 'holland': 'Netherlands',
  'uae': 'United Arab Emirates', 'vatican': 'Vatican City', 'holy see': 'Vatican City',
};
// Returns the canonical country name, '' for empty input, or null if the
// value is not a recognised country.
function normalizeCountry(value) {
  const raw = String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  const hit = COUNTRY_NAMES.find(c => c.toLowerCase() === lower);
  return hit || null;
}
// City is free-text: trim, collapse spaces, cap length. Returns null if too long.
function normalizeCity(value) {
  const city = String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
  return city.length > 80 ? null : city;
}
module.exports = { PINNED_COUNTRIES, COUNTRY_NAMES, normalizeCountry, normalizeCity };
