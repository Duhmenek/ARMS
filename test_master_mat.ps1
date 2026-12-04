$headers = @{
    'Content-Type' = 'application/json'
    'X-ARMS-Request' = '1'
}
$body = '{"username":"adsiait","password":"admin123"}'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$r = Invoke-RestMethod -Uri 'http://localhost:3000/api/login' -Method Post -Body $body -Headers $headers -WebSession $session
Write-Host "Login result: $r"

$matHeaders = @{'X-ARMS-Request'='1'}

# Test master-materials
$materials = Invoke-RestMethod -Uri 'http://localhost:3000/api/master-materials' -Method Get -Headers $matHeaders -WebSession $session
Write-Host "Materials count: $($materials.Count)"
$materials | Select-Object -First 5 | Format-Table