const fs = require('fs');
const content = fs.readFileSync('C:\\Users\\Administrator\\arms-app\\server\\index.js', 'utf8');

// Search for all INSERT INTO log_entries
let idx = content.indexOf('INSERT INTO log_entries');
let count = 0;
while (idx >= 0 && count < 5) {
  console.log('Found at:', idx);
  const after = content.substring(idx);
  const valIdx = after.indexOf('VALUES');
  if (valIdx >= 0) {
    const cols = after.substring(0, valIdx);
    const colStr = cols.substring(cols.indexOf('(')+1, cols.indexOf(')')).replace(/\n/g, '').replace(/"\s*\+\s*"/g, '');
    console.log('Columns:', colStr);
  }
  console.log('---');
  idx = content.indexOf('INSERT INTO log_entries', idx + 1);
  count++;
}