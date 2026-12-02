import fs from 'fs';
let s = fs.readFileSync('arms-app/server/index.js', 'utf8');
const oldStr = 'Complete all required fields: \n';
const newStr = 'Complete all required fields: \n';
s = s.split(oldStr).join(newStr);
fs.writeFileSync('arms-app/server/index.js', s);
console.log('Fixed');
