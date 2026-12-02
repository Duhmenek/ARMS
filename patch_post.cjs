const fs = require('fs');
const content = fs.readFileSync('server/index.js', 'utf8');

const old =     ['Select Transaction',transactionType],
    ['MATERIAL No.',input.materialNumber],
    ['MATERIAL DESCRIPTION',input.materialDescription],
    ['DATE',input.date],
    ['DR/INV No.',input.drInvNumber],
    ['VAM No.',input.vamNumber],
    
    ['PO / OBD No.',input.po],
    ['PRO No. (PRD No.)',input.proNumber],
    ['PL/CV No.',input.plateNumber],
  ];
  if (transactionType === \"Outbound\") { required.push([\"Operator\", input.operator]); }
  const missing=required.filter(([,value])=>!String(value??'').trim()).map(([label])=>label);
  if(missing.length) return res.status(400).json({error:\Complete all required fields: \\});
  const fields={
    materialNumber:String(input.materialNumber||'').trim(),
    materialDescription:String(input.materialDescription||'').trim(),
    date:String(input.date||'').trim(),
    po:String(input.po||'').trim(),
    drInvNumber:String(input.drInvNumber||'').trim(),
    proNumber:String(input.proNumber||'').trim(),
    operator: transactionType === 'Inbound' ? '' : String(input.operator||'').trim(),
    vamNumber:String(input.vamNumber||'').trim(),
    plateNumber:String(input.plateNumber||'').trim(),
  };
  const locationId=String(input.locationId||'').trim()||null;
  if(locationId&&!db.prepare('SELECT id FROM storage_locations WHERE id=?').get(locationId)) return res.status(400).json({error:'Selected BIN no longer exists'});
  const create=db.transaction(()=>{
    const uniqueCode=nextLogUniqueCode();
    const id=uuid();
    db.prepare(\INSERT INTO log_entries
      (id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)\).run(id,uniqueCode,locationId,transactionType,fields.materialNumber,fields.materialDescription,fields.date,fields.po,fields.drInvNumber,fields.proNumber,fields.vamNumber,fields.plateNumber,fields.operator,null,null,null,null,null,null,null,null,null,req.user.id);
    addActivity(req.user,'log_entry','Pre-Print Log Entry Created',\Created \ for \\,uniqueCode,'Pre-Print');
    const row=db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.id=?').get(id);
    return mapLogEntry(row);
  });
  try { res.status(201).json(create()); } catch(error) { res.status(500).json({error:error.message}); };

const newS =   if (transactionType === 'Inbound') {
    const required = [
      ['Select Transaction', transactionType],
      ['MATERIAL No.', input.materialNumber],
      ['MATERIAL DESCRIPTION', input.materialDescription],
      ['DATE', input.date],
      ['DR/INV No.', input.drInvNumber],
      ['VAM No.', input.vamNumber],
      ['PO / OBD No.', input.po],
      ['PRO No. (PRD No.)', input.proNumber],
      ['PL/CV No.', input.plateNumber],
    ];
    const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
    if (missing.length) return res.status(400).json({ error: \Complete all required fields: \\ });
  } else {
    // Outbound required fields
    const required = [
      ['Select Transaction', transactionType],
      ['DATE', input.date],
      ['TO:', input.outboundTo],
      ['PRO #:', input.proNumber],
      ['TRUCKER:', input.trucker],
      ['DRIVER:', input.driver],
      ['PLATE #:', input.plateNumber],
      ['DR #:', input.drInvNumber],
      ['OUTBOUND #:', input.outboundNumber],
      ['PO #:', input.po],
    ];
    const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
    if (missing.length) return res.status(400).json({ error: \Complete all required fields: \\ });
  }

  const locationId = String(input.locationId || '').trim() || null;
  if (locationId && !db.prepare('SELECT id FROM storage_locations WHERE id=?').get(locationId)) return res.status(400).json({ error: 'Selected BIN no longer exists' });

  const create = db.transaction(() => {
    const uniqueCode = nextLogUniqueCode();
    const id = uuid();
    
    if (transactionType === 'Inbound') {
      db.prepare(\INSERT INTO log_entries
        (id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)\)
        .run(id, uniqueCode, locationId, transactionType,
          String(input.materialNumber || '').trim(),
          String(input.materialDescription || '').trim(),
          String(input.date || '').trim(),
          String(input.po || '').trim(),
          String(input.drInvNumber || '').trim(),
          String(input.proNumber || '').trim(),
          String(input.vamNumber || '').trim(),
          String(input.plateNumber || '').trim(),
          '', // operator is empty for Inbound
          null, null, null, null, null, null, null, null, null, req.user.id);
    } else {
      // Outbound
      db.prepare(\INSERT INTO log_entries
        (id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,
         outbound_to,trucker,driver,helper,si_number,seal_number,outbound_number,type_of_movement,starting_time,time_finished,cargo_type,
         checked_by,verified_by,received_by,item_rows,
         inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,
         delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)\)
        .run(id, uniqueCode, locationId, transactionType,
          String(input.materialNumber || '').trim(),
          String(input.materialDescription || '').trim(),
          String(input.date || '').trim(),
          String(input.po || '').trim(),
          String(input.drInvNumber || '').trim(),
          String(input.proNumber || '').trim(),
          String(input.vamNumber || '').trim(),
          String(input.plateNumber || '').trim(),
          String(input.operator || '').trim(), // operator for Outbound
          String(input.outboundTo || '').trim(),
          String(input.trucker || '').trim(),
          String(input.driver || '').trim(),
          String(input.helper || '').trim(),
          String(input.siNumber || '').trim(),
          String(input.sealNumber || '').trim(),
          String(input.outboundNumber || '').trim(),
          String(input.typeOfMovement || 'OUTBOUND').trim(),
          String(input.startingTime || '').trim(),
          String(input.timeFinished || '').trim(),
          String(input.cargoType || '').trim(),
          String(input.checkedBy || '').trim(),
          String(input.verifiedBy || '').trim(),
          String(input.receivedBy || '').trim(),
          JSON.stringify(input.itemRows || []),
          null, null, null, null, null,
          null, null, null, null, req.user.id);
    }
    
    addActivity(req.user, 'log_entry', 'Pre-Print Log Entry Created', \Created \ for \\, uniqueCode, 'Pre-Print');
    const row = db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.id=?').get(id);
    return mapLogEntry(row);
  });
  try { res.status(201).json(create()); } catch (error) { res.status(500).json({ error: error.message }); };

const newContent = content.replace(old, newS);
fs.writeFileSync('server/index.js', newContent);
console.log('Done:', newContent !== content);
