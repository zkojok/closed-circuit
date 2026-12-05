# Registers a Scheduled Task that starts the bridge at logon (hidden window, auto-restart).
# Run from PowerShell:  powershell -ExecutionPolicy Bypass -File install_task.ps1
$bat = Join-Path $PSScriptRoot "run_bridge.bat"
if (-not (Test-Path (Join-Path $PSScriptRoot "config.bat"))) {
    Write-Error "windows\config.bat not found. Copy config.example.bat to config.bat and edit it first."
    exit 1
}
$action   = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$bat'`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "VideohubBridge" -Action $action -Trigger $trigger `
    -Settings $settings -Description "Videohub to Home Assistant MQTT bridge" -Force | Out-Null
Start-ScheduledTask -TaskName "VideohubBridge"
Write-Host "Installed and started. Log: $(Join-Path $PSScriptRoot 'videohub-bridge.log')"
