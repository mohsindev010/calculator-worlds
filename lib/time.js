// Dates in the site's time zone (SITE_TIME_ZONE).
const { SITE_TIME_ZONE } = require('./env');

function zonedParts(date, timeZone = SITE_TIME_ZONE) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
  return parts;
}

// Date -> 'YYYY-MM-DDTHH:MM' in the site's time zone (the value of a datetime-local input).
function toLocalInput(date) {
  if (!date) return '';
  const p = zonedParts(new Date(date));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// 'YYYY-MM-DDTHH:MM' in the site's time zone -> Date. Returns null for an empty or invalid value.
function fromLocalInput(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let guess = wall;
  for (let i = 0; i < 3; i += 1) {
    const p = zonedParts(new Date(guess));
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += wall - shown;
  }
  const result = new Date(guess);
  return Number.isNaN(result.getTime()) ? null : result;
}

const formatDate = (date) => (date ? new Date(date).toLocaleDateString('en-US', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: SITE_TIME_ZONE,
}) : '');

const formatDateTime = (date) => (date ? new Date(date).toLocaleString('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: SITE_TIME_ZONE,
}) : '');

module.exports = { SITE_TIME_ZONE, toLocalInput, fromLocalInput, formatDate, formatDateTime };
