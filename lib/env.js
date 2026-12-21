// Loads .env.local, then .env, into process.env for local development.
// Values already set in the environment (for example on Vercel) always win.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function parse(text) {
  const values = {};
  text.split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) return;
    let value = match[2];
    const quoted = value.match(/^(['"])(.*)\1$/);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    values[match[1]] = value;
  });
  return values;
}

['.env.local', '.env'].forEach((name) => {
  const file = path.join(ROOT, name);
  if (!fs.existsSync(file)) return;
  const values = parse(fs.readFileSync(file, 'utf8'));
  Object.keys(values).forEach((key) => {
    if (process.env[key] === undefined) process.env[key] = values[key];
  });
});

// The site's time zone: publish dates and schedules are entered and shown in it.
const SITE_TIME_ZONE = process.env.SITE_TIME_ZONE || 'Asia/Karachi';
// Used for canonical URLs and structured data.
const SITE_URL = (process.env.SITE_URL || 'https://calculator-worlds.vercel.app').replace(/\/+$/, '');

module.exports = { SITE_TIME_ZONE, SITE_URL };
