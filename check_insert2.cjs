const fs = require('fs');
const content = fs.readFileSync('C:\\Users\\Administrator\\arms-app\\server\\index.js', 'utf8');

// Get second INSERT
const idx = 47151;
const section = content.substring(idx, idx + 1000);

// Find the column list
const colStart = section.indexOf('(');
const colEnd = section.indexOf(')', colStart);
const cols = section.substring(colStart + 1, colEnd).replace(/\n/g, '').replace(/"\s*\+\s*"/g, '');
console.log('Columns:', cols);
console.log('Column count:', cols.split(',').length);

// Find VALUES
const valIdx = section.indexOf('VALUES');
const valEnd = section.indexOf(')', valIdx);
const vals = section.substring(valIdx, valEnd + 1);
console.log('\nVALUES:', vals);
console.log('Placeholder count:', (vals.match(/\?/g) || []).length);