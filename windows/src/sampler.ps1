# Prints one line of JSON with raw readings every $Interval seconds.
# Uses CIM classes, whose names do not change with the Windows display language.
param([int]$Interval = 2)
$ErrorActionPreference = 'SilentlyContinue'
# Energy Meter counters exist only on some PCs (CPU and RAM power, no admin needed)
$meterClass = (Get-CimClass -ClassName 'Win32_PerfFormattedData_*EnergyMeter*' | Select-Object -First 1).CimClassName

$gpuNames = @(Get-CimInstance -ClassName Win32_VideoController | ForEach-Object { $_.Name })

while ($true) {
    $net = @{}
    foreach ($a in Get-NetAdapter -Physical) {
        $s = Get-NetAdapterStatistics -Name $a.Name
        if ($s) { $net[$a.Name] = @([int64]$s.ReceivedBytes, [int64]$s.SentBytes) }
    }
    $battery = Get-CimInstance -Namespace root\wmi -ClassName BatteryStatus | Select-Object -First 1
    $full = Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity | Select-Object -First 1
    $static = Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData | Select-Object -First 1
    $percent = Get-CimInstance -ClassName Win32_Battery | Select-Object -First 1
    $cpu = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"
    $meters = @{}
    if ($meterClass) {
        foreach ($m in Get-CimInstance -ClassName $meterClass) { $meters[$m.Name] = [double]$m.Power }
    }
    $os = Get-CimInstance -ClassName Win32_OperatingSystem
    # one row per process and engine: add up each engine, then take the busiest engine of each card
    $engines = @{}
    foreach ($e in Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine) {
        if ($e.Name -match 'luid_(0x\w+_0x\w+)_phys_\d+_eng_(\d+)') {
            $engines["$($Matches[1])|$($Matches[2])"] += [double]$e.UtilizationPercentage
        }
    }
    $busy = @{}
    foreach ($key in $engines.Keys) {
        $card = $key.Split('|')[0]
        $busy[$card] = [math]::Max([double]$busy[$card], [math]::Min($engines[$key], 100))
    }
    $gpus = @()
    foreach ($m in Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory) {
        if ($m.Name -match 'luid_(0x\w+_0x\w+)') {
            $gpus += @{ percent = [double]$busy[$Matches[1]]; memUsed = [double]$m.DedicatedUsage + [double]$m.SharedUsage }
        }
    }
    $sample = @{
        ram = @{ totalKb = [double]$os.TotalVisibleMemorySize; freeKb = [double]$os.FreePhysicalMemory
                 pageTotalKb = [double]$os.SizeStoredInPagingFiles; pageFreeKb = [double]$os.FreeSpaceInPagingFiles }
        gpus = $gpus
        gpuNames = $gpuNames
        net = $net
        cpu = [double]$cpu.PercentProcessorTime
        meters = $meters
        battery = if ($battery) {
            @{
                online = [bool]$battery.PowerOnline
                charging = [bool]$battery.Charging
                discharging = [bool]$battery.Discharging
                chargeMw = [double]$battery.ChargeRate
                dischargeMw = [double]$battery.DischargeRate
                remainingMwh = [double]$battery.RemainingCapacity
                millivolts = [double]$battery.Voltage
                fullMwh = [double]$full.FullChargedCapacity
                designMwh = [double]$static.DesignedCapacity
                percent = [double]$percent.EstimatedChargeRemaining
            }
        } else { $null }
    }
    # a closed pipe means the app is gone
    try { [Console]::Out.WriteLine((ConvertTo-Json $sample -Compress -Depth 4)); [Console]::Out.Flush() } catch { exit }
    Start-Sleep -Seconds $Interval
}
