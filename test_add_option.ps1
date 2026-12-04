$headers = @{
    'Content-Type' = 'application/json'
    'X-ARMS-Request' = '1'
}
$body = '{"username":"adsiait","password":"admin123"}'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$r = Invoke-RestMethod -Uri 'http://localhost:3000/api/login' -Method Post -Body $body -Headers $headers -WebSession $session
Write-Host "Login result: $r"

$matHeaders = @{'X-ARMS-Request'='1'}

# Test POST to master-options
$addBody = '{"category":"vam_number","value":"VAM-TEST-001","pairedValue":"Test Description"}'
$opts = Invoke-RestMethod -Uri 'http://localhost:3000/api/master-options' -Method Post -Body $addBody -Headers $matHeaders -WebSession $session
Write-Host "Added option, result count: $($opts.Count)"
$opts | Format-Table

# Test GET again
$opts2 = Invoke-RestMethod -Uri 'http://localhost:3000/api/master-options?category=vam_number' -Method Get -Headers $matHeaders -WebSession $session
Write-Host "GET result count: $($opts2.Count)"
$opts2 | Format-Table