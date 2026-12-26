import { readFile, writeFile } from 'node:fs/promises';

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required to generate wrangler.jsonc`);
  return value;
};

const template = JSON.parse(await readFile('wrangler.production.jsonc.example', 'utf8'));
template.d1_databases[0].database_id = required('CLOUDFLARE_D1_DATABASE_ID');
template.vars.VAPID_SUBJECT = required('VAPID_SUBJECT');
template.vars.ACCESS_TEAM_DOMAIN = required('ACCESS_TEAM_DOMAIN').replace(/\/$/, '');
template.vars.ACCESS_AUD = required('ACCESS_AUD');
await writeFile('wrangler.jsonc', `${JSON.stringify(template, null, 2)}\n`, 'utf8');
console.log('Generated ignored wrangler.jsonc from deployment environment variables.');
