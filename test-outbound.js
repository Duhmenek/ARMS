import { db } from './server/db.js';
import crypto from 'node:crypto';

const user = db.prepare('SELECT id FROM users WHERE username = ?').get('admin.adsiait.com');
console.log('User:', user);

if (user) {
  const id = crypto.randomUUID();
  const uniqueCode = 'LOG-261204-003';
  const locationId = null;
  const transactionType = 'Outbound';
  const createdBy = user.id;
  
  try {
    // Full 38-column insert matching server/index.js
    const stmt = db.prepare(`
      INSERT INTO log_entries
      (id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,
      outbound_to,trucker,driver,helper,si_number,seal_number,outbound_number,type_of_movement,starting_time,time_finished,cargo_type,
      checked_by,verified_by,received_by,item_rows,
      inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,
      delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    
    stmt.run(
      id, uniqueCode, locationId, transactionType,
      'MAT-001', 'Test Material', '2024-12-04', 'PO-001', 'DR-001', 'PRO-001', 'VAM-001', 'PLATE-001',
      'OPERATOR-001',
      'OUTBOUND TO', 'TRUCKER', 'DRIVER', 'HELPER', 'SI-001', 'SEAL-001', 'OB-001', 'OUTBOUND', '08:00', '10:00', 'CARGO',
      'CHECKED', 'VERIFIED', 'RECEIVED', '[]',
      null, null, null, null, null,
      null, null, null, null, createdBy
    );
    console.log('SUCCESS: Full 38-column insert worked');
  } catch (error) {
    console.error('ERROR:', error.message);
  }
}
db.close();