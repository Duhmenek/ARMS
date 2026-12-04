const fs = require('fs');
const content = fs.readFileSync('C:\\Users\\Administrator\\arms-app\\server\\index.js', 'utf8');

// Get second INSERT section - find the VALUES line
const idx = 47151;
const section = content.substring(idx, idx + 1500);

// Find VALUES more carefully
const lines = section.split('\n');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('VALUES(')) {
    console.log('VALUES found at line', i);
    console.log(lines[i]);
    // Also check next lines if it continues
    let fullVals = lines[i];
    let j = i + 1;
    while (j < lines.length && !lines[j].includes(')')) {
      fullVals += lines[j];
      j++;
    }
    fullVals += lines[j] || '';
    console.log('Full VALUES:', fullVals);
    console.log('Placeholder count:', (fullVals.match(/\?/g) || []).length);
    break;
  }
}