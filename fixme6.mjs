import fs from 'fs';
let s = fs.readFileSync('arms-app/server/index.js', 'utf8');
// Use a regex to fix both occurrences
s = s.replace(/Complete all required fields: \n/g, 'Complete all required fields: \\n');
fs.writeFileSync('arms-app/server/index.js', s);
console.log('Fixed');
