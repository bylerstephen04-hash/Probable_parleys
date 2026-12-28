// Scheduled starts are irregular, so only do the work if the saved data is at least 17 minutes old. Pushes and manual runs always go.
import fs from 'node:fs';
let age = Infinity;
try { age = (Date.now() - Date.parse(JSON.parse(fs.readFileSync('state/sports.json', 'utf8')).updated)) / 6e4; } catch {}
const due = process.env.EVENT !== 'schedule' || !(age < 17);
console.log(`Saved data is ${Math.round(age)} minutes old. ${due ? 'Updating.' : 'Not due yet.'}`);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
