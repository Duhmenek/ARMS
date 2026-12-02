import fs from 'fs';
let s = fs.readFileSync('arms-app/server/index.js', 'utf8');
// The issue is error: Complete all required fields: is followed by literal \n (escaped newline)
s = s.replace(/Complete all required fields: \\\\n/g, 'Complete all required fields: \\n');
fs.writeFileSync('arms-app/server/index.js', s);
console.log('Fixed');
