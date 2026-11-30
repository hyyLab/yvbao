$src = 'F:\pet\Coopanion\data\home\companion\workspace\handoffs'
$dst = 'F:\pet\Coopanion\data\home\companion\workspace\archive'
# keep: 11-29 evening onward (18:09 latest big one + 11-30 files); compress the rest
$keep = @('2026-11-30T06-00-36Z.md','2026-11-29T18-09-18Z.md')
$old = Get-ChildItem $src -Filter '*.md' | Where-Object { $keep -notcontains $_.Name }
$stamp = '2026-11-29to30-pre-evening'
$zip = Join-Path $dst "handoffs-$stamp.zip"
Compress-Archive -Path ($old.FullName) -DestinationPath $zip -Force
"zipped $($old.Count) files -> $zip"
$old | ForEach-Object { Remove-Item $_.FullName -Force }
"remaining in handoffs:"
Get-ChildItem $src | Select-Object -ExpandProperty Name
