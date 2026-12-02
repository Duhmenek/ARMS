const fs = require('fs');
let s = fs.readFileSync('server/index.js', 'utf8');
const oldStr = 'Complete all required fields: \\\\';
const newStr = 'Complete all required fields: \';
s = s.split(oldStr).join(newStr);
fs.writeFileSync('server/index.js', s);
console.log('Fixed');
