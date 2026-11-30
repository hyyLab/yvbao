$f2='F:\pet\Coopanion\data\extensions\cortico-world-project-flow-local\src\world.js'
$c=[IO.File]::ReadAllText($f2,[System.Text.Encoding]::UTF8)
$old1='Confirm the current WAITING_CONFIRM step in collaborative mode'
$new1='Fallback only. Explicitly called by the controller - NOT on heartbeat, NOT by any timer or event listener. When project_flow_fallback.enabled is false returns fallback_disabled and does nothing. Only when explicitly enabled confirms the current WAITING_CONFIRM step and advances; receipt marks executionMode fallback.'
$old3='Confirm current step in collaborative mode'
$new3='Fallback: explicit controller call only; disabled by default.'
if ($c.Contains($old1)) { $c=$c.Replace($old1,$new1); 'desc fixed' } else { 'desc not found' }
if ($c.Contains($old3)) { $c=$c.Replace($old3,$new3); 'summary en fixed' } else { 'summary en not found' }
[IO.File]::WriteAllText($f2,$c,[System.Text.Encoding]::UTF8)
