'use strict';
// Only real, verifiable official emergency numbers. Never invent addresses.
// Nigeria's national emergency number is 112; UK 999/112; Canada/US 911.
const EMERGENCY = {
  canada: { country: 'Canada', numbers: [
    { label: 'Emergency (police, fire, ambulance)', number: '911' },
    { label: 'Suicide prevention', number: '988' },
    { label: 'Health advice (Health811, varies by province)', number: '811' } ],
    resources: [{ label: 'Get Prepared (Government of Canada)', url: 'https://www.getprepared.gc.ca' }] },
  nigeria: { country: 'Nigeria', numbers: [
    { label: 'National emergency', number: '112' } ],
    resources: [{ label: 'National Emergency Management Agency (NEMA)', url: 'https://nema.gov.ng' }] },
  uk: { country: 'UK', numbers: [
    { label: 'Emergency (police, fire, ambulance)', number: '999' },
    { label: 'Emergency (EU standard)', number: '112' },
    { label: 'NHS non-emergency', number: '111' } ],
    resources: [{ label: 'GOV.UK — emergencies', url: 'https://www.gov.uk' }] },
  us: { country: 'US', numbers: [
    { label: 'Emergency (police, fire, ambulance)', number: '911' },
    { label: 'Suicide & Crisis Lifeline', number: '988' } ],
    resources: [{ label: 'Ready.gov (FEMA)', url: 'https://www.ready.gov' }] },
};
const CITIES = {
  Canada: ['Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa', 'Edmonton', 'Winnipeg', 'Quebec City'],
  Nigeria: ['Lagos', 'Abuja', 'Kano', 'Ibadan', 'Port Harcourt', 'Benin City', 'Enugu', 'Abakaliki'],
  UK: ['London', 'Manchester', 'Birmingham', 'Leeds', 'Glasgow', 'Liverpool', 'Bristol', 'Edinburgh'],
  US: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Miami', 'San Francisco', 'Atlanta'],
};
function keyOf(country) {
  const c = String(country || '').trim().toLowerCase();
  if (c === 'uk' || c === 'united kingdom' || c === 'great britain') return 'uk';
  if (c === 'us' || c === 'usa' || c === 'united states') return 'us';
  return c;
}
function emergencyFor(country) {
  const k = keyOf(country);
  return EMERGENCY[k] || { country: country || '', numbers: [{ label: 'International emergency', number: '112' }], resources: [] };
}
module.exports = { EMERGENCY, CITIES, emergencyFor, keyOf };
