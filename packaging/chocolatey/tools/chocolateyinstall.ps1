$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'exe'
  url64bit       = 'https://github.com/cj0r/arkmd/releases/download/v1.0.0/ArkMD_1.0.0_x64-setup.exe'
  checksum64     = '848347a51ce110af631d8b2040a3fd7610c454440e6284cc08772aee7c26befd'
  checksumType64 = 'sha256'
  silentArgs     = '/S'
  validExitCodes = @(0)
  softwareName   = 'ArkMD'
}

Install-ChocolateyPackage @packageArgs
