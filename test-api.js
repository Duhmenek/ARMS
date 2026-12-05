// fetch is global in Node 18+

async function test() {
  // Login
  const loginRes = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-arms-request': '1' },
    body: JSON.stringify({ username: 'admin.adsiait.com', password: 'adsiait@2026' }),
    credentials: 'include'
  });
  
  const loginData = await loginRes.json();
  console.log('Login:', loginRes.status, loginData);
  
  if (!loginRes.ok) return;
  
  const cookie = loginRes.headers.get('set-cookie');
  const headers = { 'Content-Type': 'application/json', 'x-arms-request': '1', 'Cookie': cookie };
  
  // Create a storage location first
  const locRes = await fetch('http://localhost:3000/api/private/storage-locations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ zone: 'A', shelf: '1', folder: '1', maxCapacity: 25, trackType: 'Outbound' }),
    credentials: 'include'
  });
  const locData = await locRes.json();
  console.log('Storage location:', locRes.status, locData);
  
  // Create outbound log entry
  const logPayload = {
    transactionType: 'Outbound',
    materialNumber: 'MAT-001',
    materialDescription: 'Test Material',
    date: '2024-12-04',
    po: 'PO-001',
    drInvNumber: 'DR-001',
    proNumber: 'PRO-001',
    vamNumber: 'VAM-001',
    plateNumber: 'PLATE-001',
    operator: 'OPERATOR-001',
    outboundTo: 'OUTBOUND TO',
    trucker: 'TRUCKER',
    driver: 'DRIVER',
    helper: 'HELPER',
    siNumber: 'SI-001',
    sealNumber: 'SEAL-001',
    outboundNumber: 'OB-001',
    typeOfMovement: 'OUTBOUND',
    startingTime: '08:00',
    timeFinished: '10:00',
    cargoType: 'CARGO',
    checkedBy: 'CHECKED',
    verifiedBy: 'VERIFIED',
    receivedBy: 'RECEIVED',
    locationId: locData.id,
    itemRows: [],
    // New required fields
    destination: 'MANILA',
    shippingLine: 'MAERSK',
    vanPlateNumber: 'ABC-123',
    cyLocation: 'CY-01',
    vanType: 'WV',
    foNumber: 'FO-001',
    activityType: 'STRIPPING/UNLOADING'
  };
  console.log('Sending payload:', JSON.stringify(logPayload, null, 2));
  
  const logRes = await fetch('http://localhost:3000/api/private/log-entries', {
    method: 'POST',
    headers,
    body: JSON.stringify(logPayload),
    credentials: 'include'
  });
  
  const logData = await logRes.json();
  console.log('Log entry:', logRes.status, logData);
}

test().catch(console.error);