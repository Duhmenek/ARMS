import { db } from './server/db.js';

console.log('Checking dropdown_options for material_number...');
const materialNumberOptions = db.prepare('SELECT category, value, paired_value FROM dropdown_options WHERE category=? ORDER BY value').all('material_number');
console.log(`Count: ${materialNumberOptions.length}`);
console.log('First 5:', materialNumberOptions.slice(0, 5));

console.log('\nChecking dropdown_options for material_description...');
const materialDescOptions = db.prepare('SELECT category, value, paired_value FROM dropdown_options WHERE category=? ORDER BY value').all('material_description');
console.log(`Count: ${materialDescOptions.length}`);
console.log('First 5:', materialDescOptions.slice(0, 5));

db.close();