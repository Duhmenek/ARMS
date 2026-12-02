import fs from 'fs';
let s = fs.readFileSync('arms-app/server/index.js', 'utf8');
const oldStr = 'error: Complete all required fields: })';
const newStr = 'error: Complete all required fields: ';
s = s.split(oldStr).join(newStr);
fs.writeFileSync('arms-app/server/index.js', s);
console.log('Fixed');
