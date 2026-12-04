const fs = require('fs');
let content = fs.readFileSync('C:\\Users\\Administrator\\arms-app\\server\\index.js', 'utf8');

// Find the Outbound section
const startIdx = content.indexOf('} else {\n      // Outbound');
if (startIdx === -1) {
  console.log('Start not found');
  process.exit(1);
}

// Find the end of this block (next "    }" at same indentation level)
let endIdx = startIdx;
let braceCount = 0;
let inBlock = false;
for (let i = startIdx; i < content.length; i++) {
  if (content[i] === '{') {
    braceCount++;
    inBlock = true;
  } else if (content[i] === '}') {
    braceCount--;
    if (inBlock && braceCount === 0) {
      endIdx = i + 1;
      break;
    }
  }
}

console.log('Block from', startIdx, 'to', endIdx);
const oldBlock = content.substring(startIdx, endIdx);
console.log('Old block length:', oldBlock.length);

// New block
const newBlock = `} else {
      // Outbound - use column names matching DB schema
      db.prepare("INSERT INTO log_entries"
        + "(id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,"
        + "destination,shipping_line,van_plate_number,cy_location,van_type,fo_number,activity_type,trucker,driver,helper,si_number,seal_number,outbound_number,type_of_movement,starting_time,time_finished,cargo_type,"
        + "checked_by,verified_by,received_by,item_rows,"
        + "inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,"
        + "delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,"
        + "loading_time_s,loading_time_f,trucker_rep,trucker_rep_date,trucker_rep_time,"
        + "picked_by,counted_checked_by,loaded_by,validated_by,created_by)"
        + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, uniqueCode, locationId, transactionType,
          String(input.materialNumber || "").trim(),
          String(input.materialDescription || "").trim(),
          String(input.date || "").trim(),
          String(input.po || "").trim(),
          String(input.drInvNumber || "").trim(),
          String(input.proNumber || "").trim(),
          String(input.vamNumber || "").trim(),
          String(input.plateNumber || "").trim(),
          String(input.operator || "").trim(), // operator for Outbound
          String(input.destination || "").trim(),        // destination
          String(input.shippingLine || "").trim(),       // shipping_line
          String(input.vanPlateNumber || "").trim(),     // van_plate_number
          String(input.cyLocation || "").trim(),         // cy_location
          String(input.vanType || "WV").trim(),          // van_type
          String(input.foNumber || "").trim(),           // fo_number
          String(input.activityType || "STRIPPING/UNLOADING").trim(), // activity_type
          String(input.trucker || "").trim(),
          String(input.driver || "").trim(),
          String(input.helper || "").trim(),
          String(input.siNumber || "").trim(),
          String(input.sealNumber || "").trim(),
          String(input.outboundNumber || "").trim(),
          String(input.typeOfMovement || "OUTBOUND").trim(),
          String(input.startingTime || "").trim(),
          String(input.timeFinished || "").trim(),
          String(input.cargoType || "").trim(),
          String(input.checkedBy || "").trim(),
          String(input.verifiedBy || "").trim(),
          String(input.receivedBy || "").trim(),
          JSON.stringify(input.itemRows || []),
          null, null, null, null, null,
          null, null, null, null,
          String(input.loadingTimeS || "").trim(),
          String(input.loadingTimeF || "").trim(),
          String(input.truckerRep || "").trim(),
          String(input.truckerRepDate || "").trim(),
          String(input.truckerRepTime || "").trim(),
          String(input.pickedBy || "").trim(),
          String(input.countedCheckedBy || "").trim(),
          String(input.loadedBy || "").trim(),
          String(input.validatedBy || "").trim(),
          req.user.id);
    }`;

if (content.includes(oldBlock)) {
  content = content.replace(oldBlock, newBlock);
  fs.writeFileSync('C:\\Users\\Administrator\\arms-app\\server\\index.js', content);
  console.log('Replaced successfully');
} else {
  console.log('Old block not found exactly');
  // Try to find similar
  console.log('Looking for:');
  console.log(oldBlock.substring(0, 200));
}