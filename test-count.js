import fs from 'node:fs';
const content = fs.readFileSync('./server/index.js', 'utf8');

// Find Inbound section first
const inboundIdx = content.indexOf('if (transactionType === "Inbound")');
const outboundIdx = content.indexOf('} else {', inboundIdx);
const afterOutboundHeader = content.indexOf('// Outbound', inboundIdx);

// Find the INSERT statement for Outbound
const outboundInsertStart = content.indexOf('db.prepare("INSERT INTO log_entries"', afterOutboundHeader);
const outboundInsertEnd = content.indexOf('req.user.id);', outboundInsertStart) + 'req.user.id);'.length;

const section = content.slice(outboundInsertStart, outboundInsertEnd);
console.log('Section found, length:', section.length);

// Count columns
const colonIdx = section.indexOf('VALUES');
const beforeValues = section.slice(0, colonIdx);
const afterValues = section.slice(colonIdx);

// Extract column names - they're between ) and VALUES
const parenStart = beforeValues.lastIndexOf('(');
const colsStr = beforeValues.slice(parenStart + 1);
const columns = colsStr.split(',').map(c => c.trim()).filter(c => c);
console.log('Columns:', columns.length);
console.log('Column names:');
columns.forEach((c, i) => console.log(`${i+1}: ${c}`));

// Count question marks in VALUES
const qs = (afterValues.match(/\?/g) || []).length;
console.log('\nQuestion marks:', qs);

// Count arguments in .run()
const runStart = section.indexOf('.run(');
const runEnd = section.indexOf(');', runStart) + 2;
const runStr = section.slice(runStart + 5, runEnd);
const lines = runStr.split('\n').map(l => l.trim()).filter(l => l.length > 0);

// Parse arguments - each line is one arg unless it's a closing ) or continuation
const args = [];
for (const line of lines) {
  if (line === ')' || line === ');') break;
  if (line.startsWith('//') || line.startsWith('String(') || line === ',') continue;
  // Remove trailing comma
  const arg = line.replace(/,\s*$/, '').trim();
  if (arg && !arg.includes('//')) {
    args.push(arg);
  }
}
console.log('Arguments:', args.length);
args.forEach((a, i) => console.log(`${i+1}: ${a}`));