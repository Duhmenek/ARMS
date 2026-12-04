const db = require('better-sqlite3')('data/arms.db');

console.log('Tables:', db.prepare('SELECT name FROM sqlite_master WHERE type="table" AND name IN ("log_entries", "records", "storage_locations", "users")').all());

console.log('\nlog_entries columns:', db.prepare('PRAGMA table_info(log_entries)').all().map(c=>c.name).join(', '));

console.log('\nrecords columns:', db.prepare('PRAGMA table_info(records)').all().map(c=>c.name).join(', '));

console.log('\nOutbound storage_locations:');
const outboundLocs = db.prepare('SELECT id, zone, shelf, folder, track_type FROM storage_locations WHERE track_type="Outbound" LIMIT 3').all();
console.log(outboundLocs);

console.log('\nUsers:');
const users = db.prepare('SELECT id, name, email FROM users LIMIT 3').all();
console.log(users);

// Test Outbound INSERT
const userId = users[0]?.id;
const locationId = outboundLocs[0]?.id;

if (userId && locationId) {
  const uuid = require('crypto').randomUUID;
  const id = uuid();
  const uniqueCode = 'OUT2701W1-01';
  const transactionType = 'Outbound';
  
  try {
    const stmt = db.prepare(`
      INSERT INTO log_entries
      (id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,
      outbound_to,trucker,driver,helper,si_number,seal_number,outbound_number,type_of_movement,starting_time,time_finished,cargo_type,
      checked_by,verified_by,received_by,item_rows,
      inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,
      delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    
    const result = stmt.run(
      id, uniqueCode, locationId, transactionType,
      'MAT-001', 'Test Material', '2027-01-15', 'PO-123', 'DR-456', 'PRO-789', 'VAM-001', 'PLATE-001',
      'OPERATOR-001',
      'DEST-001', 'TRUCKER-001', 'DRIVER-001', 'HELPER-001', 'SI-001', 'SEAL-001', 'OUT-001', 'OUTBOUND',
      '08:00', '17:00', 'PALLETIZED',
      'CHECKER-001', 'VERIFIER-001', 'RECEIVER-001', '[]',
      null, null, null, null, null,
      null, null, null, null, userId
    );
    
    console.log('\n✅ Outbound INSERT SUCCESS! Changes:', result.changes, 'LastInsertRowid:', result.lastInsertRowid);
    
    // Verify the insert
    const inserted = db.prepare('SELECT * FROM log_entries WHERE id=?').get(id);
    console.log('Inserted row:', inserted);
    
    // Clean up
    db.prepare('DELETE FROM log_entries WHERE id=?').run(id);
    console.log('✅ Test row cleaned up');
    
  } catch (error) {
    console.error('\n❌ Outbound INSERT FAILED:', error.message);
  }
} else {
  console.log('Missing userId or locationId');
}