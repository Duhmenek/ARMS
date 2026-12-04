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

# Test master-options for various categories
$categories = @('vam_number', 'vendor_site_number', 'plate_number', 'pallet_count')
foreach ($cat in $categories) {
    try {
        $opts = Invoke-RestMethod -Uri "http://localhost:3000/api/master-options?category=$cat" -Method Get -Headers $matHeaders -WebSession $session
        Write-Host "Category '$cat' count: $($opts.Count)"
        if ($opts.Count -gt 0) {
            $opts | Select-Object -First 3 | Format-Table
        } else {
            Write-Host "  (empty)"
        }
    } catch {
        Write-Host "Category '$cat' error: $_"
    }
}