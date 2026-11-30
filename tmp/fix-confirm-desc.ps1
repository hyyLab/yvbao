$f2='F:\pet\Coopanion\data\extensions\cortico-world-project-flow-local\src\world.js'
$c=[IO.File]::ReadAllText($f2,[System.Text.Encoding]::UTF8)
$old1='Confirm the current WAITING_CONFIRM step in collaborative mode'
$new1='Fallback only. Explicitly called by the controller - NOT on heartbeat, NOT by any timer or event listener. When project_flow_fallback.enabled is false returns fallback_disabled and does nothing. Only when explicitly enabled confirms the current WAITING_CONFIRM step and advances; receipt marks executionMode fallback.'
$old2='协作模式确认当前步骤并推进'
$new2='Fallback：仅主控显式调用（非心跳/定时器触发）；默认关闭返回 fallback_disabled'
$old3='Confirm current step in collaborative mode'
$new3='Fallback: explicit controller call only; disabled by default.'
if ($c.Contains($old1)) { $c=$c.Replace($old1,$new1); 'desc fixed' } else { 'desc not found' }
if ($c.Contains($old2)) { $c=$c.Replace($old2,$new2); 'summary zh fixed' } else { 'summary zh not found' }
if ($c.Contains($old3)) { $c=$c.Replace($old3,$new3); 'summary en fixed' } else { 'summary en not found' }
[IO.File]::WriteAllText($f2,$c,[System.Text.Encoding]::UTF8)
