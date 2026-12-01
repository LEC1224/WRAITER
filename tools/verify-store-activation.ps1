param(
    [Parameter(Mandatory)][string]$Package,
    [switch]$RunWack
)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true') {
    throw 'Run the Store package validation workflow on its disposable Windows runner. It installs a one-day local test certificate.'
}
$identity = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../build/store-identity.json') | ConvertFrom-Json
$inputPackage = Get-Item -LiteralPath $Package
if (Get-AppxPackage -Name $identity.identityName) { throw 'The test requires a clean Store installation.' }
$results = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'wraiter-store-results') -Force
$scratch = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ('store-test-' + [guid]::NewGuid()))
$signed = Join-Path $scratch.FullName 'activation.msix'
$kit = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10'
$signTool = Get-ChildItem -Path (Join-Path $kit 'bin/*/x64/signtool.exe') |
    Sort-Object { [Version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$signTool) { throw 'The Windows SDK SignTool was unavailable.' }

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class StoreActivation {
    [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] private class Manager {}
    [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IManager {
        [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint pid);
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetPackageFullName(IntPtr process, ref uint length, StringBuilder fullName);
    public static int Activate(string appId) {
        var manager = (IManager)new Manager();
        try {
            uint pid;
            Marshal.ThrowExceptionForHR(manager.ActivateApplication(appId, null, 0, out pid));
            return checked((int)pid);
        } finally { Marshal.FinalReleaseComObject(manager); }
    }
    public static string FullName(IntPtr process) {
        uint length = 0;
        int error = GetPackageFullName(process, ref length, null);
        if (error != 122) throw new Win32Exception(error);
        var name = new StringBuilder((int)length);
        error = GetPackageFullName(process, ref length, name);
        if (error != 0) throw new Win32Exception(error);
        return name.ToString();
    }
}
'@

$certificate = $null
$installed = $null
try {
    Copy-Item -LiteralPath $inputPackage.FullName -Destination $signed
    $certificate = New-SelfSignedCertificate -Type Custom -Subject $identity.publisher -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyUsage DigitalSignature -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter ([DateTime]::Now.AddDays(1)) -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}')
    $publicCertificate = Export-Certificate -Cert $certificate -FilePath (Join-Path $scratch.FullName 'test.cer')
    Import-Certificate -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' -FilePath $publicCertificate.FullName | Out-Null
    & $signTool.FullName sign /fd SHA256 /s My /sha1 $certificate.Thumbprint $signed
    if ($LASTEXITCODE) { throw "Test signing failed with exit $LASTEXITCODE." }
    Add-AppxPackage -Path $signed
    $installed = Get-AppxPackage -Name $identity.identityName
    if (!$installed -or $installed.Publisher -ne $identity.publisher) { throw 'The reserved Store identity was not installed.' }
    $appId = $installed.PackageFamilyName + '!' + $identity.applicationId
    $activated = Get-Process -Id ([StoreActivation]::Activate($appId))
    $actualIdentity = [StoreActivation]::FullName($activated.Handle)
    if ($actualIdentity -cne $installed.PackageFullName) { throw 'The activated process reported a different package identity.' }
    [ordered]@{
        sourceSha256 = (Get-FileHash -LiteralPath $inputPackage.FullName -Algorithm SHA256).Hash
        package = $actualIdentity
        application = $appId
        image = $env:ImageOS
        architecture = $env:PROCESSOR_ARCHITECTURE
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $results.FullName 'activation.json') -Encoding UTF8
    Write-Output "Activated $actualIdentity via $appId."
    if (!$activated.HasExited) { Stop-Process -Id $activated.Id -Force }
    if ($RunWack) {
        $appcert = Join-Path $kit 'App Certification Kit/appcert.exe'
        if (!(Test-Path -LiteralPath $appcert)) { throw 'The Windows App Certification Kit is unavailable on this image.' }
        $reportFile = Join-Path $results.FullName 'certification.xml'
        & $appcert test -packagefullname $installed.PackageFullName -reportoutputpath $reportFile
        if ($LASTEXITCODE -ne 0) { throw "Windows App Certification Kit exited with $LASTEXITCODE." }
        [xml]$report = Get-Content -Raw -LiteralPath $reportFile
        $overall = $report.SelectSingleNode('//*[local-name()="OVERALL_RESULT"] | //@*[local-name()="OVERALL_RESULT"]')
        if ($overall -and $overall.InnerText -match 'fail') { throw 'Windows App Certification Kit reported a failure. See certification.xml.' }
    }
} finally {
    if ($installed) { Remove-AppxPackage -Package $installed.PackageFullName -ErrorAction Continue }
    if ($certificate) {
        foreach ($store in @('Cert:\CurrentUser\My', 'Cert:\LocalMachine\TrustedPeople')) {
            $entry = Join-Path $store $certificate.Thumbprint
            if (Test-Path -LiteralPath $entry) { Remove-Item -LiteralPath $entry -Force }
        }
    }
}
