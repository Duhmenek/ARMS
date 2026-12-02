const fs = require('fs');
const content = fs.readFileSync('server/index.js', 'utf8');

const lines = content.split('\n');
let startIdx = -1;
let endIdx = -1;
let braceCount = 0;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (line.includes("['Select Transaction',transactionType]")) {
    startIdx = i;
  }
  if (startIdx !== -1 && endIdx === -1) {
    if (line.includes('try { res.status(201).json(create())')) {
      endIdx = i + 2;
      break;
    }
  }
}

console.log('Found block:', startIdx, endIdx);
if (startIdx !== -1 && endIdx !== -1) {
  for (let i = startIdx; i < endIdx; i++) {
    console.log(i + ': ' + lines[i]);
  }
}
