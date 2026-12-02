const fs = require('fs');
const content = fs.readFileSync('server/index.js', 'utf8');

// Find and replace the mapLogEntry return block
const lines = content.split('\n');
let inReturn = false;
let returnStart = -1;
let returnEnd = -1;
let braceCount = 0;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (line.trim().startsWith('return {') && i > 30 && i < 60) {
    returnStart = i;
    inReturn = true;
    braceCount = (line.match(/{/g) || []).length - (line.match(/}/g) || []).length;
    continue;
  }
  if (inReturn && returnStart !== -1) {
    braceCount += (line.match(/{/g) || []).length - (line.match(/}/g) || []).length;
    if (braceCount <= 0) {
      returnEnd = i;
      break;
    }
  }
}

console.log('Return block:', returnStart, returnEnd);
if (returnStart !== -1 && returnEnd !== -1) {
  for (let i = returnStart; i <= returnEnd; i++) {
    console.log(i + ': ' + lines[i]);
  }
}
