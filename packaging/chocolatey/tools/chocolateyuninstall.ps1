$ErrorActionPreference = 'Stop'

$packageName  = $env:ChocolateyPackageName
$softwareName = 'ArkMD'

[array]$keys = Get-UninstallRegistryKey -SoftwareName $softwareName

if ($keys.Count -eq 1) {
  $file = $keys[0].UninstallString.Trim().Trim('"')
  Uninstall-ChocolateyPackage `
    -PackageName $packageName `
    -FileType 'exe' `
    -SilentArgs '/S' `
    -ValidExitCodes @(0) `
    -File $file
} elseif ($keys.Count -eq 0) {
  Write-Warning "$packageName has already been uninstalled by other means."
} else {
  Write-Warning "$($keys.Count) matching uninstall entries found; skipping automatic uninstall."
  $keys | ForEach-Object { Write-Warning "- $($_.DisplayName)" }
}
