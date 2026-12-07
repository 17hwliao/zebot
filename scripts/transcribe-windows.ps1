param([Parameter(Mandatory=$true)][string]$AudioPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$speechEngine = $null
try {
    Add-Type -AssemblyName System.Speech
    $recognizers = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
    $recognizer = $recognizers | Where-Object { $_.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
    if (-not $recognizer) { $recognizer = $recognizers | Select-Object -First 1 }
    if (-not $recognizer) { throw 'Windows speech recognition language is not installed' }
    $speechEngine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($recognizer)
    $speechEngine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $speechEngine.SetInputToWaveFile($AudioPath)
    $segments = [System.Collections.Generic.List[string]]::new()
    while ($true) {
        try { $recognized = $speechEngine.Recognize() }
        catch {
            if ($segments.Count -gt 0 -and $_.Exception.InnerException -is [System.InvalidOperationException]) { break }
            throw
        }
        if ($null -eq $recognized) { break }
        if ($recognized.Text) { $segments.Add($recognized.Text) }
    }
    if ($segments.Count -eq 0) { throw 'No speech recognized. Please try again or type your message.' }
    @{ text = $segments -join ' '; language = $recognizer.Culture.Name } | ConvertTo-Json -Compress
} catch {
    @{ error = $_.Exception.Message } | ConvertTo-Json -Compress
    exit 1
} finally {
    if ($speechEngine) { $speechEngine.Dispose() }
}
