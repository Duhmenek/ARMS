const fs = require('fs');
const content = fs.readFileSync('server/index.js', 'utf8');

const lines = content.split('\n');

const newReturnLines = [
'  return {',
'    id:row.id,uniqueCode:row.unique_code,transactionType:row.transaction_type,materialNumber:row.material_number,',
'    locationId:row.storage_location_id||\"\",',
'    materialDescription:row.material_description,date:row.gr_date,po:row.po,drInvNumber:row.dr_inv_number,',
'    proNumber:row.pro_number,vamNumber:row.vam_number,plateNumber:row.plate_number,operator:row.operator,',
'    // Outbound fields',
'    outboundTo:row.outbound_to||\"\",trucker:row.trucker||\"\",driver:row.driver||\"\",helper:row.helper||\"\",',
'    siNumber:row.si_number||\"\",sealNumber:row.seal_number||\"\",outboundNumber:row.outbound_number||\"\",',
'    typeOfMovement:row.type_of_movement||\"OUTBOUND\",startingTime:row.starting_time||\"\",timeFinished:row.time_finished||\"\",',
'    cargoType:row.cargo_type||\"\",checkedBy:row.checked_by||\"\",verifiedBy:row.verified_by||\"\",receivedBy:row.received_by||\"\",',
'    itemRows:JSON.parse(row.item_rows||\"[]\"),',
'    materialCondition:row.inspection_material_condition,truckCvCondition:row.inspection_truck_cv_condition,',
'    noInfestation:row.inspection_no_infestation,truckCvOdor:row.inspection_truck_cv_odor,truckCvSeal:row.inspection_truck_cv_seal,',
'    gateIn:row.delivery_truck_gate_in,unloadingStart:row.delivery_truck_unloading_start,',
'    unloadingEnd:row.delivery_truck_unloading_end,dwellMinutes:row.delivery_truck_dwell_minutes,',
'    batchDetails:{left:normalizeRows(\"left\"),right:normalizeRows(\"right\")},',
'    breakdown:{left:normalizeBreakdown(\"left\"),right:normalizeBreakdown(\"right\")},',
'    remarks:row.remarks||\"\",status:row.status||\"Pre-Print\",createdBy:row.created_by_name||\"\",createdAt:row.created_at,',
'  };',
];

const newLines = [
  ...lines.slice(0, 36),
  ...newReturnLines,
  ...lines.slice(49)
];

fs.writeFileSync('server/index.js', newLines.join('\n'));
console.log('Done');
