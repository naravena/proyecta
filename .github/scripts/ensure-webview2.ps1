$ErrorActionPreference = 'Stop'

function Find-WebView2Runtime {
    foreach ($root in (${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA | Select-Object -Unique)) {
        if ($root) {
            Get-ChildItem (Join-Path $root 'Microsoft/EdgeWebView/Application/*/msedgewebview2.exe') -File -ErrorAction SilentlyContinue
        }
    }
}

$runtime = Find-WebView2Runtime | Select-Object -First 1
if (-not $runtime) { throw 'Install the WebView2 runtime before running Desktop E2E' }
Write-Host "WebView2 runtime $($runtime.VersionInfo.ProductVersion); desktop session $((Get-Process -Id $PID).SessionId)"
