# Registers a Scheduled Task that starts the stream monitor at logon.
# Run: powershell -ExecutionPolicy Bypass -File install_monitor_task.ps1
$bat = Join-Path $PSScriptRoot "run_monitor.bat"
$action   = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$bat'`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "StreamMonitor" -Action $action -Trigger $trigger `
    -Settings $settings -Description "Stream signal monitor to Home Assistant" -Force | Out-Null
Start-ScheduledTask -TaskName "StreamMonitor"
Write-Host "Installed and started. Log: $(Join-Path $PSScriptRoot 'stream-monitor.log')"
