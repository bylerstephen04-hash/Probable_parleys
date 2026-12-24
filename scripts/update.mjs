// Runs the update job and writes the results where the site reads them.
// state/ carries the last good data between runs (kept on the "data" branch); public/ is what gets published.
import fs from 'node:fs';
import { refresh } from '../lib/refresh.mjs';
const FILES = ['data', 'props', 'history', 'results'];
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const seed = { data: read('public/data.json'), props: read('public/props.json') };
fs.mkdirSync('state', { recursive: true });
const pending = {};
const store = { get: async k => read(`state/${k}.json`), setJSON: async (k, v) => { pending[k] = JSON.stringify(v); } };
let ok = true;
try { const r = await refresh({ store, seed, key: process.env.ODDS_API_KEY || undefined, closeHours: Number(process.env.PROPS_CLOSE_HOURS || 3) }); ok = typeof r === 'object'; }
catch (e) { ok = false; console.log('::warning::Update skipped: ' + e.message); }
for (const k in pending) fs.writeFileSync(`state/${k}.json`, pending[k]);
for (const k of FILES) if (fs.existsSync(`state/${k}.json`)) fs.copyFileSync(`state/${k}.json`, `public/${k}.json`);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `updated=${ok}\n`);
