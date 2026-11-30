$dir = 'F:\pet\Coopanion\data\home\companion\workspace\tmp'
$keep = @('astock.dump','astock-trend.tar.gz','cbc-strategies-diag.log','astock-dev3.log','astock-dev3.err.log','astock-dev2.log')
$deleted = 0; $freed = 0
Get-ChildItem $dir -File | Where-Object { $keep -notcontains $_.Name } | ForEach-Object {
    $old = $_.LastWriteTime -lt (Get-Date '2026-11-30')
    $junk = $_.Name -match '^(read-reply|fix-mojibake|gpt-reply|run-cbc-strategies-diag\.ps1|run-cbc-strategies-diag2\.ps1|check-dates\.sql|astock-dev\.log|astock-dev\.err\.log|astock-dev2\.err\.log)'
    if ($old -or $junk) {
        $freed += $_.Length
        Remove-Item $_.FullName -Force
        $deleted++
    }
}
# empty edge profile dir (no cookies, superseded)
if (Test-Path "$dir\edge-9222-profile") { Remove-Item "$dir\edge-9222-profile" -Recurse -Force; "removed edge-9222-profile dir" }
"deleted $deleted files, freed $([math]::Round($freed/1MB,1)) MB"
"remaining:"
Get-ChildItem $dir | Select-Object Name | ForEach-Object { $_.Name }
