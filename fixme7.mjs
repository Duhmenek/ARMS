import fs from 'fs';
let s = fs.readFileSync('arms-app/server/index.js', 'utf8');
// The issue is error: Complete all required fields: is missing backticks and template literal
// Find the pattern: error: Complete all required fields: \n
// Replace with: error: \Complete all required fields: \\
s = s.replace(/error: Complete all required fields: \n/g, 'error: \Complete all required fields: \\\n');
fs.writeFileSync('arms-app/server/index.js', s);
console.log('Fixed');
