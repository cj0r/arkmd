$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'exe'
  url64bit       = 'https://github.com/cj0r/arkmd/releases/download/v1.1.0/ArkMD_1.1.0_x64-setup.exe'
  checksum64     = 'c89b8a17b979b47483b6875d9a7ffad02885bf5abb7dd8e97898925a29ecbf61'
  checksumType64 = 'sha256'
  silentArgs     = '/S'
  validExitCodes = @(0)
  softwareName   = 'ArkMD'
}

Install-ChocolateyPackage @packageArgs
