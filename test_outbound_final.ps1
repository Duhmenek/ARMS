$headers = @{
    'Content-Type' = 'application/json'
    'X-ARMS-Request' = '1'
}
$body = '{"username":"adsiait","password":"admin123"}'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
try {
    $r = Invoke-RestMethod -Uri 'http://localhost:3000/api/login' -Method Post -Body $body -Headers $headers -WebSession $session
    Write-Host "Login result: $($r | ConvertTo-Json)"
} catch {
    Write-Host "Login Error: $($_.Exception.Message)"
    if ($_.Exception.Response) {
        $stream = $_.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $respBody = $reader.ReadToEnd()
        Write-Host "Login Response: $respBody"
    }
    exit
}

$matHeaders = @{'X-ARMS-Request'='1'}

# Test Outbound POST to log-entries
$outboundBody = @{
    transactionType = "Outbound"
    date = "2027-01-15"
    destination = "TEST DEST"
    shippingLine = "TEST LINE"
    trucker = "TEST TRUCKER"
    vanPlateNumber = "ABC123"
    cyLocation = "TEST CY"
    vanType = "WV"
    sealNumber = "SEAL123"
    foNumber = "FO123"
    activityType = "STRIPPING/UNLOADING"
    cargoType = "PALLETIZED"
    checkedBy = "CHECKER"
    verifiedBy = "VERIFIER"
    receivedBy = "RECEIVER"
    locationId = ""
} | ConvertTo-Json -Depth 5

Write-Host "Sending Outbound POST..."
Write-Host "Body: $outboundBody"
try {
    $result = Invoke-RestMethod -Uri 'http://localhost:3000/api/private/log-entries' -Method Post -Body $outboundBody -Headers $matHeaders -WebSession $session
    Write-Host "Result: $($result | ConvertTo-Json -Depth 5)"
} catch {
    Write-Host "Error: $($_.Exception.Message)"
    if ($_.Exception.Response) {
        $stream = $_.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $respBody = $reader.ReadToEnd()
        Write-Host "Response Body: $respBody"
        Write-Host "Status Code: $($_.Exception.Response.StatusCode)"
    }
}