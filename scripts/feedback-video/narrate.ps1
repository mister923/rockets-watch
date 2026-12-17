param([string]$Manifest = '.gstack/jim-video-20260905/manifest.json', [string]$Issues = '', [switch]$Force)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$manifestFile = (Resolve-Path -LiteralPath $Manifest).Path
$segments = (Get-Content -LiteralPath $manifestFile -Raw -Encoding UTF8 | ConvertFrom-Json).segments
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
$speaker.SelectVoice('Microsoft David Desktop')
$speaker.Rate = 1
try {
  foreach ($segment in $segments) {
    if ($Issues -and $segment.id -notin $Issues.Split(',')) { continue }
    if ((Test-Path -LiteralPath $segment.audio) -and -not $Force) { continue }
    $speaker.SetOutputToWaveFile($segment.audio)
    $speaker.Speak($segment.narration)
    $speaker.SetOutputToNull()
    Write-Output ('Narrated ' + $segment.key)
  }
} finally { $speaker.Dispose() }
