$ErrorActionPreference = 'Stop'

function Find-WebView2Runtime {
    foreach ($root in (${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA | Select-Object -Unique)) {
        if ($root) {
            Get-ChildItem (Join-Path $root 'Microsoft/EdgeWebView/Application/*/msedgewebview2.exe') -File -ErrorAction SilentlyContinue
        }
    }
}

$runtime = Find-WebView2Runtime | Select-Object -First 1
if (-not $runtime) {
    if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Install the WebView2 runtime before running Desktop E2E' }
    $bootstrapper = Join-Path $env:RUNNER_TEMP 'MicrosoftEdgeWebview2Setup.exe'
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper
    $signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)') {
        throw 'Invalid Microsoft signature for the WebView2 bootstrapper'
    }
    $setup = Start-Process -FilePath $bootstrapper -ArgumentList '/silent', '/install' -WindowStyle Hidden -PassThru -Wait
    $runtime = Find-WebView2Runtime | Select-Object -First 1
    if (-not $runtime) { throw "WebView2 is unavailable after setup (exit $($setup.ExitCode))" }
}
Write-Host "WebView2 runtime $($runtime.VersionInfo.ProductVersion); desktop session $((Get-Process -Id $PID).SessionId)"
