#Requires -Version 5.1
<#
.SYNOPSIS
    RepoPilot OSS -- Interactive Windows Launcher
.DESCRIPTION
    A polished interactive launcher for RepoPilot OSS on Windows.
    Provides guided setup, AI configuration, analysis, diagnostics,
    and output management through a clean menu-driven interface.
.NOTES
    Launched via run.bat. Do not run directly unless debugging.
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# --- Constants ------------------------------------------------------------------

$script:VERSION        = '1.0.0'
$script:PROJECT_ROOT   = Split-Path -Parent $PSScriptRoot
$script:CONFIG_DIR     = Join-Path $env:USERPROFILE '.repopilot-config'
$script:CONFIG_FILE    = Join-Path $script:CONFIG_DIR 'ai-config.json'
$script:OUTPUT_DIR     = '.repopilot'
$script:BUILD_DONE     = $false

$script:PROVIDERS = [ordered]@{
    'openai'     = @{ Label = 'OpenAI';        Default = 'gpt-4o';                           Models = @('gpt-4o','gpt-4o-mini','gpt-4-turbo') }
    'anthropic'  = @{ Label = 'Anthropic';      Default = 'claude-sonnet-4-20250514';          Models = @('claude-sonnet-4-20250514','claude-3-5-haiku-20241022','claude-3-opus-20240229') }
    'google'     = @{ Label = 'Google Gemini';  Default = 'gemini-2.0-flash';                  Models = @('gemini-2.0-flash','gemini-2.0-pro','gemini-1.5-pro') }
    'openrouter' = @{ Label = 'OpenRouter';     Default = 'anthropic/claude-sonnet-4-20250514'; Models = @('anthropic/claude-sonnet-4-20250514','openai/gpt-4o','google/gemini-2.0-flash-001') }
}

$script:TARGETS = [ordered]@{
    'claude'   = @{ Label = 'Claude Code';      File = 'CLAUDE.md' }
    'cursor'   = @{ Label = 'Cursor';           File = '.cursorrules' }
    'copilot'  = @{ Label = 'GitHub Copilot';   File = 'COPILOT.md' }
    'codex'    = @{ Label = 'OpenAI Codex';     File = 'AGENTS.md' }
    'windsurf' = @{ Label = 'Windsurf';         File = '.windsurfrules' }
    'generic'  = @{ Label = 'Generic';          File = 'AI-INSTRUCTIONS.md' }
}

# --- UI Helpers -----------------------------------------------------------------

function Write-Banner {
    Clear-Host
    Write-Host ''
    Write-Host '  +--------------------------------------------------+' -ForegroundColor DarkCyan
    Write-Host '  |                                                  |' -ForegroundColor DarkCyan
    Write-Host '  |        RepoPilot OSS ' -ForegroundColor DarkCyan -NoNewline
    Write-Host "v$script:VERSION" -ForegroundColor Cyan -NoNewline
    Write-Host '                      |' -ForegroundColor DarkCyan
    Write-Host '  |        Hybrid Repository Intelligence            |' -ForegroundColor DarkCyan
    Write-Host '  |                                                  |' -ForegroundColor DarkCyan
    Write-Host '  +--------------------------------------------------+' -ForegroundColor DarkCyan
    Write-Host ''
}

function Write-Section {
    param([string]$Title)
    Write-Host ''
    Write-Host "  -- $Title " -ForegroundColor White -NoNewline
    $pad = 50 - $Title.Length
    if ($pad -gt 0) { Write-Host ('-' * $pad) -ForegroundColor DarkGray }
    else { Write-Host '' }
    Write-Host ''
}

function Write-Status {
    param(
        [string]$Icon,
        [string]$Label,
        [string]$Value,
        [ConsoleColor]$IconColor = 'Green'
    )
    Write-Host "    $Icon " -ForegroundColor $IconColor -NoNewline
    Write-Host "$Label  " -ForegroundColor Gray -NoNewline
    Write-Host $Value -ForegroundColor White
}

function Write-Ok   { param([string]$Msg) Write-Host "    + $Msg" -ForegroundColor Green }
function Write-Warn { param([string]$Msg) Write-Host "    ! $Msg" -ForegroundColor Yellow }
function Write-Err  { param([string]$Msg) Write-Host "    x $Msg" -ForegroundColor Red }
function Write-Info { param([string]$Msg) Write-Host "    - $Msg" -ForegroundColor DarkGray }

function Write-MenuItem {
    param(
        [string]$Key,
        [string]$Label,
        [string]$Description = '',
        [ConsoleColor]$KeyColor = 'Cyan'
    )
    Write-Host "    [" -ForegroundColor DarkGray -NoNewline
    Write-Host $Key -ForegroundColor $KeyColor -NoNewline
    Write-Host ']  ' -ForegroundColor DarkGray -NoNewline
    Write-Host $Label -ForegroundColor White -NoNewline
    if ($Description) {
        Write-Host "  $Description" -ForegroundColor DarkGray
    } else {
        Write-Host ''
    }
}

function Read-Choice {
    param(
        [string]$Prompt = 'Select',
        [string[]]$Valid = @(),
        [string]$Default = ''
    )
    $suffix = if ($Default) { " (default: $Default)" } else { '' }
    Write-Host ''
    Write-Host "    > $Prompt$suffix`: " -ForegroundColor Cyan -NoNewline
    $userInput = Read-Host
    $userInput = $userInput.Trim()
    if (-not $userInput -and $Default) { return $Default }
    if ($Valid.Count -gt 0 -and $userInput -notin $Valid) { return $null }
    return $userInput
}

function Read-YesNo {
    param(
        [string]$Prompt,
        [bool]$Default = $false
    )
    $hint = if ($Default) { 'Y/n' } else { 'y/N' }
    Write-Host ''
    Write-Host "    > $Prompt ($hint): " -ForegroundColor Cyan -NoNewline
    $answer = Read-Host
    $answer = $answer.Trim().ToLower()
    if (-not $answer) { return $Default }
    return ($answer -eq 'y' -or $answer -eq 'yes')
}

function Pause-Continue {
    Write-Host ''
    Write-Host '    Press Enter to continue...' -ForegroundColor DarkGray -NoNewline
    $null = Read-Host
}

# --- Environment Checks --------------------------------------------------------

function Test-NodeVersionSupported {
    param([string]$Version)

    try {
        $parsed = [version]$Version.Trim().TrimStart('v')
        return ($parsed.Major -gt 22) -or
            ($parsed.Major -eq 22 -and $parsed.Minor -ge 12)
    } catch { return $false }
}

function Test-NodeAvailable {
    try {
        $version = & node --version 2>$null
        if ($LASTEXITCODE -ne 0) { return $false }
        return Test-NodeVersionSupported ([string]$version)
    } catch { return $false }
}

function Get-NodeVersion {
    try {
        $v = & node --version 2>$null
        return $v
    } catch { return $null }
}

function Get-NpmVersion {
    try {
        $v = & npm --version 2>$null
        return $v
    } catch { return $null }
}

function Test-ProjectReady {
    $pkg = Join-Path $script:PROJECT_ROOT 'package.json'
    $nm  = Join-Path $script:PROJECT_ROOT 'node_modules'
    return (Test-Path $pkg) -and (Test-Path $nm)
}

function Test-BuildReady {
    $dist = Join-Path $script:PROJECT_ROOT 'dist'
    $cli  = Join-Path $dist 'cli.js'
    return (Test-Path $dist) -and (Test-Path $cli)
}

# --- AI Config Helpers ----------------------------------------------------------

function Get-AIConfig {
    if (-not (Test-Path $script:CONFIG_FILE)) { return $null }
    try {
        $raw = Get-Content $script:CONFIG_FILE -Raw -ErrorAction Stop
        $cfg = $raw | ConvertFrom-Json
        if ($cfg.provider -and $cfg.apiKey) { return $cfg }
        return $null
    } catch { return $null }
}

function Save-AIConfig {
    param(
        [string]$Provider,
        [string]$ApiKey,
        [string]$Model = ''
    )
    if (-not (Test-Path $script:CONFIG_DIR)) {
        New-Item -ItemType Directory -Path $script:CONFIG_DIR -Force | Out-Null
    }
    $obj = [ordered]@{
        provider     = $Provider
        apiKey       = $ApiKey
        configuredAt = (Get-Date).ToString('o')
    }
    if ($Model) { $obj['model'] = $Model }
    $json = $obj | ConvertTo-Json -Depth 4
    Set-Content -Path $script:CONFIG_FILE -Value $json -Encoding UTF8 -Force
}

function Remove-AIConfig {
    if (Test-Path $script:CONFIG_FILE) {
        Remove-Item $script:CONFIG_FILE -Force
        return $true
    }
    return $false
}

function Get-MaskedKey {
    param([string]$Key)
    if ($Key.Length -le 8) { return '****' }
    return $Key.Substring(0, 4) + '...' + $Key.Substring($Key.Length - 4)
}

# --- Build Helper ---------------------------------------------------------------

function Invoke-Build {
    param([switch]$Force)
    if ($script:BUILD_DONE -and -not $Force) { return $true }
    if ((Test-BuildReady) -and -not $Force -and $env:REPOPILOT_SKIP_BUILD -eq '1') {
        $script:BUILD_DONE = $true
        return $true
    }

    Write-Host '    Building project...' -ForegroundColor DarkGray

    Push-Location $script:PROJECT_ROOT
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $buildOutput = & npm run build 2>&1
        $buildCode = $LASTEXITCODE
        $ErrorActionPreference = $prevPref
        if ($buildCode -ne 0) {
            Write-Err 'Build failed.'
            Write-Info 'Run "npm install" from the project root and try again.'
            Pop-Location
            return $false
        }
        $script:BUILD_DONE = $true
        Write-Ok 'Build successful.'
        Pop-Location
        return $true
    } catch {
        Write-Err "Build error: $_"
        Pop-Location
        return $false
    }
}

function Invoke-CLI {
    param([string[]]$Arguments)
    $cli = Join-Path (Join-Path $script:PROJECT_ROOT 'dist') 'cli.js'
    Push-Location $script:PROJECT_ROOT
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & node $cli @Arguments 2>&1 | ForEach-Object {
            if ($_ -is [System.Management.Automation.ErrorRecord]) {
                [Console]::Error.WriteLine($_.ToString())
            } else {
                Write-Host $_
            }
        }
        $code = $LASTEXITCODE
        $ErrorActionPreference = $prevPref
    } finally {
        Pop-Location
    }
    return $code
}

# --- Install Dependencies ------------------------------------------------------

function Install-Dependencies {
    Write-Host '    Installing dependencies...' -ForegroundColor DarkGray
    Push-Location $script:PROJECT_ROOT
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $output = & npm install 2>&1
        $installCode = $LASTEXITCODE
        $ErrorActionPreference = $prevPref
        if ($installCode -ne 0) {
            Write-Err 'npm install failed.'
            Pop-Location
            return $false
        }
        Write-Ok 'Dependencies installed.'
        Pop-Location
        return $true
    } catch {
        Write-Err "Install error: $_"
        Pop-Location
        return $false
    }
}

# ===============================================================================
# MENU FLOWS
# ===============================================================================

# --- Main Menu ------------------------------------------------------------------

function Show-MainMenu {
    Write-Banner

    # Show quick status
    $cfg = Get-AIConfig
    if ($cfg) {
        Write-Status '*' 'AI Provider' "$($cfg.provider) -- $(Get-MaskedKey $cfg.apiKey)" 'Green'
    } else {
        Write-Status 'o' 'AI Provider' 'Not configured (static mode only)' 'DarkGray'
    }
    Write-Host ''

    Write-Section 'Analysis'
    Write-MenuItem '1' 'Analyze repository'      '-- static scan (no AI needed)'
    Write-MenuItem '2' 'Analyze with AI'          '-- static + LLM synthesis'
    Write-MenuItem '3' 'Explain this repo'        '-- generate a human-readable briefing'

    Write-Section 'AI Configuration'
    Write-MenuItem '4' 'Configure AI provider'    '-- set up or change provider and key'
    Write-MenuItem '5' 'Set or update API key'    '-- rotate key for current provider'
    Write-MenuItem '6' 'Change provider or model' '-- switch to a different LLM'
    Write-MenuItem '7' 'View current config'      '-- show provider, model, key status'
    Write-MenuItem '8' 'Reset AI configuration'   '-- remove stored credentials'

    Write-Section 'Maintenance'
    Write-MenuItem '9' 'Run diagnostics'          '-- check environment and config'
    Write-MenuItem '0' 'Open output folder'       '-- open .repopilot/ in Explorer'

    Write-Host ''
    Write-MenuItem 'Q' 'Exit' '' 'DarkYellow'
}

# --- Repository Path Prompt -----------------------------------------------------

function Read-RepoPath {
    Write-Host ''
    Write-Host '    Enter the path to the repository you want to analyze.' -ForegroundColor Gray
    Write-Host '    Use "." for the current directory.' -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '    > Repository path (default: .): ' -ForegroundColor Cyan -NoNewline
    $p = Read-Host
    $p = $p.Trim()
    if (-not $p) { $p = '.' }

    $resolved = Resolve-Path $p -ErrorAction SilentlyContinue
    if (-not $resolved) {
        Write-Err "Path does not exist: $p"
        return $null
    }
    if (-not (Test-Path $resolved -PathType Container)) {
        Write-Err "Not a directory: $p"
        return $null
    }
    return $resolved.Path
}

# --- Target Selection ----------------------------------------------------------

function Read-AITarget {
    Write-Section 'Instruction Target'
    Write-Host '    Choose which AI agent format to generate:' -ForegroundColor Gray
    Write-Host ''
    $i = 1
    foreach ($key in $script:TARGETS.Keys) {
        $t = $script:TARGETS[$key]
        Write-MenuItem "$i" "$($t.Label)" "-- $($t.File)"
        $i++
    }
    $choice = Read-Choice -Prompt 'Target' -Valid @('1','2','3','4','5','6') -Default '1'
    if (-not $choice) { $choice = '1' }
    $keys = @($script:TARGETS.Keys)
    $idx = [int]$choice - 1
    if ($idx -lt 0 -or $idx -ge $keys.Count) { $idx = 0 }
    return $keys[$idx]
}

# --- Output Profile Selection --------------------------------------------------

function Read-OutputProfile {
    Write-Section 'Output Profile'
    Write-Host '    What to generate:' -ForegroundColor Gray
    Write-Host ''
    Write-MenuItem '1' 'Full bundle'        '-- instruction + report.md + report.json (recommended)'
    Write-MenuItem '2' 'Instruction only'   '-- agent manual only'
    Write-MenuItem '3' 'Maintainer audit'   '-- report.md + report.json'
    Write-MenuItem '4' 'JSON to terminal'   '-- structured output for piping'
    $choice = Read-Choice -Prompt 'Profile' -Valid @('1','2','3','4') -Default '1'
    if (-not $choice) { $choice = '1' }
    return $choice
}

# --- Analyze (Static) ----------------------------------------------------------

function Invoke-AnalyzeStatic {
    Write-Banner
    Write-Section 'Static Analysis'
    Write-Host '    All findings are deterministic. No AI provider needed.' -ForegroundColor Gray

    if (-not (Invoke-Build)) { Pause-Continue; return }

    $repoPath = Read-RepoPath
    if (-not $repoPath) { Pause-Continue; return }

    $profile = Read-OutputProfile

    if ($profile -eq '4') {
        # JSON to stdout
        Write-Host ''
        Write-Host '    Running analysis (JSON output)...' -ForegroundColor DarkGray
        Write-Host ''
        $code = Invoke-CLI @('scan', $repoPath, '--json')
        if ($code -ne 0) { Write-Err 'Analysis failed.' }
        Pause-Continue
        return
    }

    $target = 'claude'
    $rootFlag = @()
    if ($profile -ne '3') {
        $target = Read-AITarget
        if (Read-YesNo 'Also write instruction file to repo root?' $false) {
            $rootFlag = @('--claude-md')
        }
    }

    Write-Section 'Running Analysis'
    $absRepo = (Resolve-Path $repoPath).Path
    $outPath = Join-Path $absRepo $script:OUTPUT_DIR
    Write-Status '>' 'Target'  $absRepo 'Cyan'
    Write-Status '>' 'Output'  $outPath 'Cyan'
    Write-Status '>' 'Mode'    'Static (deterministic)' 'Cyan'
    Write-Host ''

    $cliArgs = @('scan', $repoPath, '--output', $script:OUTPUT_DIR, '--overwrite', '--target', $target) + $rootFlag
    $code = Invoke-CLI $cliArgs

    if ($code -ne 0) {
        Write-Err 'Analysis failed. Check the output above for details.'
        Pause-Continue
        return
    }

    # Clean up unwanted artifacts based on profile
    $targetInfo = $script:TARGETS[$target]
    if ($profile -eq '2') {
        Remove-Item (Join-Path $outPath 'report.md')   -ErrorAction SilentlyContinue
        Remove-Item (Join-Path $outPath 'report.json')  -ErrorAction SilentlyContinue
    }
    if ($profile -eq '3') {
        $instrFile = Join-Path $outPath $targetInfo.File
        Remove-Item $instrFile -ErrorAction SilentlyContinue
    }

    Write-Host ''
    Show-CompletionSummary -OutPath $outPath -Target $target -Profile $profile -AIMode $false
    Pause-Continue
}

# --- Analyze (AI-Assisted) ------------------------------------------------------

function Invoke-AnalyzeAI {
    Write-Banner
    Write-Section 'AI-Assisted Analysis'
    Write-Host '    Static analysis augmented with LLM synthesis.' -ForegroundColor Gray
    Write-Host '    AI output is always labeled separately from observed facts.' -ForegroundColor DarkGray

    if (-not (Invoke-Build)) { Pause-Continue; return }

    # Check AI config
    $cfg = Get-AIConfig
    if (-not $cfg) {
        Write-Host ''
        Write-Warn 'No AI provider configured.'
        Write-Host ''
        if (Read-YesNo 'Set up an AI provider now?' $true) {
            Invoke-ConfigureProvider
            $cfg = Get-AIConfig
            if (-not $cfg) {
                Write-Err 'AI configuration still missing. Returning to menu.'
                Pause-Continue
                return
            }
        } else {
            Write-Info 'Returning to main menu.'
            Pause-Continue
            return
        }
    } else {
        Write-Ok "Using provider: $($cfg.provider)  key: $(Get-MaskedKey $cfg.apiKey)"
    }

    $repoPath = Read-RepoPath
    if (-not $repoPath) { Pause-Continue; return }

    $profile = Read-OutputProfile

    if ($profile -eq '4') {
        Write-Host ''
        Write-Host '    Running AI-assisted analysis (JSON output)...' -ForegroundColor DarkGray
        Write-Host ''
        $code = Invoke-CLI @('scan', $repoPath, '--json', '--ai')
        if ($code -ne 0) { Write-Err 'Analysis failed.' }
        Pause-Continue
        return
    }

    $target = 'claude'
    $rootFlag = @()
    if ($profile -ne '3') {
        $target = Read-AITarget
        if (Read-YesNo 'Also write instruction file to repo root?' $false) {
            $rootFlag = @('--claude-md')
        }
    }

    Write-Section 'Running Analysis'
    $absRepo = (Resolve-Path $repoPath).Path
    $outPath = Join-Path $absRepo $script:OUTPUT_DIR
    Write-Status '>' 'Target'  $absRepo 'Cyan'
    Write-Status '>' 'Output'  $outPath 'Cyan'
    Write-Status '>' 'Mode'    'AI-assisted (static + LLM synthesis)' 'Magenta'
    Write-Host ''

    $cliArgs = @('scan', $repoPath, '--output', $script:OUTPUT_DIR, '--overwrite', '--target', $target, '--ai') + $rootFlag
    $code = Invoke-CLI $cliArgs

    if ($code -ne 0) {
        Write-Err 'Analysis failed. Check the output above for details.'
        Pause-Continue
        return
    }

    # Clean up unwanted artifacts based on profile
    $targetInfo = $script:TARGETS[$target]
    if ($profile -eq '2') {
        Remove-Item (Join-Path $outPath 'report.md')   -ErrorAction SilentlyContinue
        Remove-Item (Join-Path $outPath 'report.json')  -ErrorAction SilentlyContinue
    }
    if ($profile -eq '3') {
        $instrFile = Join-Path $outPath $targetInfo.File
        Remove-Item $instrFile -ErrorAction SilentlyContinue
    }

    Write-Host ''
    Show-CompletionSummary -OutPath $outPath -Target $target -Profile $profile -AIMode $true
    Pause-Continue
}

# --- Explain This Repo ---------------------------------------------------------

function Invoke-ExplainRepo {
    Write-Banner
    Write-Section 'Explain This Repo'
    Write-Host '    Generates REPO-BRIEF.md with architecture briefing,' -ForegroundColor Gray
    Write-Host '    functional areas, entrypoints, and onboarding context.' -ForegroundColor Gray

    if (-not (Invoke-Build)) { Pause-Continue; return }

    $repoPath = Read-RepoPath
    if (-not $repoPath) { Pause-Continue; return }

    $aiFlag = @()
    $cfg = Get-AIConfig
    if ($cfg) {
        if (Read-YesNo 'Use AI-assisted mode for richer explanation?' $true) {
            $aiFlag = @('--ai')
        }
    }

    Write-Section 'Generating Briefing'
    Write-Host ''
    $code = Invoke-CLI (@('scan', $repoPath, '--explain') + $aiFlag)
    if ($code -ne 0) {
        Write-Err 'Explain failed. Check output above.'
    } else {
        Write-Host ''
        Write-Ok 'REPO-BRIEF.md content generated above.'
    }
    Pause-Continue
}

# --- Configure AI Provider -----------------------------------------------------

function Invoke-ConfigureProvider {
    Write-Banner
    Write-Section 'AI Provider Configuration'
    Write-Host '    RepoPilot supports optional AI-assisted analysis.' -ForegroundColor Gray
    Write-Host '    AI synthesis augments static scanning with LLM insights.' -ForegroundColor Gray
    Write-Host '    AI output is always labeled separately from observed facts.' -ForegroundColor DarkGray
    Write-Host ''

    # Provider selection
    Write-Host '    Select an AI provider:' -ForegroundColor White
    Write-Host ''
    $i = 1
    foreach ($key in $script:PROVIDERS.Keys) {
        $p = $script:PROVIDERS[$key]
        Write-MenuItem "$i" "$($p.Label)" "-- default: $($p.Default)"
        $i++
    }

    $provChoice = Read-Choice -Prompt 'Provider' -Valid @('1','2','3','4') -Default '1'
    if (-not $provChoice) { Write-Err 'Invalid choice.'; return }
    $provKeys = @($script:PROVIDERS.Keys)
    $provName = $provKeys[[int]$provChoice - 1]
    $provInfo = $script:PROVIDERS[$provName]

    Write-Host ''
    Write-Ok "Selected: $($provInfo.Label)"

    # API key
    Write-Host ''
    Write-Host '    Enter your API key.' -ForegroundColor Gray
    Write-Host '    It will be stored locally and never logged or committed.' -ForegroundColor DarkGray
    Write-Host ''
    Write-Host "    > API key for $($provInfo.Label): " -ForegroundColor Cyan -NoNewline

    # Read key securely (masked input)
    $secureKey = Read-Host -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    try {
        $apiKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }

    if (-not $apiKey -or $apiKey.Trim().Length -eq 0) {
        Write-Err 'API key cannot be empty.'
        return
    }
    $apiKey = $apiKey.Trim()

    # Model selection
    $model = ''
    Write-Host ''
    Write-Host '    Available models:' -ForegroundColor Gray
    $mi = 1
    foreach ($m in $provInfo.Models) {
        $defaultTag = if ($m -eq $provInfo.Default) { ' (default)' } else { '' }
        Write-Host ('      {0}) {1}{2}' -f $mi, $m, $defaultTag) -ForegroundColor White
        $mi++
    }

    if (Read-YesNo "Use default model ($($provInfo.Default))?" $true) {
        $model = ''
    } else {
        Write-Host ''
        Write-Host '    > Model name: ' -ForegroundColor Cyan -NoNewline
        $model = (Read-Host).Trim()
    }

    # Save configuration
    Write-Host ''
    Write-Host '    Saving configuration...' -ForegroundColor DarkGray
    Save-AIConfig -Provider $provName -ApiKey $apiKey -Model $model

    Write-Host ''
    Write-Ok "Provider configured: $($provInfo.Label)"
    Write-Status '*' 'Provider' $provName 'Green'
    Write-Status '*' 'Key'      (Get-MaskedKey $apiKey) 'Green'
    if ($model) {
        Write-Status '*' 'Model' $model 'Green'
    } else {
        Write-Status '*' 'Model' "$($provInfo.Default) (default)" 'Green'
    }
    Write-Host ''
    Write-Info "Config stored in: $script:CONFIG_DIR"
}

# --- Set or Update API Key ------------------------------------------------------

function Invoke-UpdateKey {
    Write-Banner
    Write-Section 'Update API Key'

    $cfg = Get-AIConfig
    if (-not $cfg) {
        Write-Warn 'No existing configuration found.'
        Write-Info 'Please configure a provider first (option 4).'
        Pause-Continue
        return
    }

    Write-Status '*' 'Current provider' $cfg.provider 'Cyan'
    Write-Status '*' 'Current key'      (Get-MaskedKey $cfg.apiKey) 'Cyan'
    Write-Host ''

    Write-Host '    > Enter new API key: ' -ForegroundColor Cyan -NoNewline
    $secureKey = Read-Host -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    try {
        $newKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }

    if (-not $newKey -or $newKey.Trim().Length -eq 0) {
        Write-Err 'API key cannot be empty.'
        Pause-Continue
        return
    }
    $newKey = $newKey.Trim()

    $modelVal = ''
    if ($cfg.PSObject.Properties.Name -contains 'model' -and $cfg.model) {
        $modelVal = $cfg.model
    }
    Save-AIConfig -Provider $cfg.provider -ApiKey $newKey -Model $modelVal

    Write-Host ''
    Write-Ok "API key updated for $($cfg.provider)."
    Write-Status '*' 'New key' (Get-MaskedKey $newKey) 'Green'
    Pause-Continue
}

# --- Change Provider or Model --------------------------------------------------

function Invoke-ChangeProvider {
    Write-Banner
    Write-Section 'Change Provider or Model'

    $cfg = Get-AIConfig
    if ($cfg) {
        Write-Status '*' 'Current' "$($cfg.provider) -- $(Get-MaskedKey $cfg.apiKey)" 'Cyan'
        Write-Host ''
    }

    Write-Host '    This will replace your current AI configuration.' -ForegroundColor Yellow
    if ($cfg -and -not (Read-YesNo 'Continue?' $true)) {
        return
    }

    Invoke-ConfigureProvider
}

# --- View Current Config -------------------------------------------------------

function Invoke-ViewConfig {
    Write-Banner
    Write-Section 'Current AI Configuration'

    $cfg = Get-AIConfig
    if (-not $cfg) {
        Write-Info 'No AI configuration found.'
        Write-Info 'RepoPilot will operate in static-only mode.'
        Write-Info 'Use option [4] to configure a provider.'
    } else {
        Write-Status '*' 'Provider'  $cfg.provider 'Green'
        Write-Status '*' 'API Key'   (Get-MaskedKey $cfg.apiKey) 'Green'
        $modelDisplay = if ($cfg.PSObject.Properties.Name -contains 'model' -and $cfg.model) { $cfg.model } else { '(default)' }
        Write-Status '*' 'Model'     $modelDisplay 'Green'
        if ($cfg.PSObject.Properties.Name -contains 'configuredAt' -and $cfg.configuredAt) {
            Write-Status '*' 'Configured' $cfg.configuredAt 'DarkGray'
        }
    }

    Write-Host ''
    Write-Info "Config location: $script:CONFIG_DIR"

    # Check env overrides
    if ($env:REPOPILOT_AI_PROVIDER -or $env:REPOPILOT_AI_KEY) {
        Write-Host ''
        Write-Section 'Environment Overrides'
        if ($env:REPOPILOT_AI_PROVIDER) {
            Write-Status '*' 'REPOPILOT_AI_PROVIDER' $env:REPOPILOT_AI_PROVIDER 'Yellow'
        }
        if ($env:REPOPILOT_AI_KEY) {
            Write-Status '*' 'REPOPILOT_AI_KEY' '(present, masked)' 'Yellow'
        }
        if ($env:REPOPILOT_AI_MODEL) {
            Write-Status '*' 'REPOPILOT_AI_MODEL' $env:REPOPILOT_AI_MODEL 'Yellow'
        }
        Write-Info 'Environment variables take precedence over stored config.'
    }

    Pause-Continue
}

# --- Reset AI Configuration ----------------------------------------------------

function Invoke-ResetConfig {
    Write-Banner
    Write-Section 'Reset AI Configuration'

    $cfg = Get-AIConfig
    if (-not $cfg) {
        Write-Info 'No AI configuration found. Nothing to reset.'
        Pause-Continue
        return
    }

    Write-Warn "This will remove your stored AI configuration for: $($cfg.provider)"
    Write-Warn 'Your API key will be deleted from local storage.'
    Write-Host ''

    if (-not (Read-YesNo 'Are you sure you want to reset?' $false)) {
        Write-Info 'Reset cancelled.'
        Pause-Continue
        return
    }

    $removed = Remove-AIConfig
    if ($removed) {
        Write-Ok 'AI configuration has been reset.'
        Write-Info 'RepoPilot will now operate in static-only mode.'
    } else {
        Write-Err 'Could not remove configuration file.'
    }
    Pause-Continue
}

# --- Diagnostics ---------------------------------------------------------------

function Invoke-Diagnostics {
    Write-Banner
    Write-Section 'Diagnostics'
    Write-Host '    Checking your environment and configuration...' -ForegroundColor Gray
    Write-Host ''

    $allOk = $true

    # Node.js
    $nodeVer = Get-NodeVersion
    if ($nodeVer -and (Test-NodeAvailable)) {
        Write-Ok "Node.js: $nodeVer"
    } elseif ($nodeVer) {
        Write-Err "Node.js: $nodeVer (version 22.12 or later required)"
        Write-Info 'Install Node.js 22.12+ from https://nodejs.org and restart.'
        $allOk = $false
    } else {
        Write-Err 'Node.js: NOT FOUND'
        Write-Info 'Install Node.js 22.12+ from https://nodejs.org and restart.'
        $allOk = $false
    }

    # npm
    $npmVer = Get-NpmVersion
    if ($npmVer) {
        Write-Ok "npm: v$npmVer"
    } else {
        Write-Err 'npm: NOT FOUND'
        Write-Info 'npm should come with Node.js. Reinstall Node.js.'
        $allOk = $false
    }

    # package.json
    $pkgPath = Join-Path $script:PROJECT_ROOT 'package.json'
    if (Test-Path $pkgPath) {
        Write-Ok "package.json: found"
    } else {
        Write-Err "package.json: NOT FOUND at $script:PROJECT_ROOT"
        $allOk = $false
    }

    # node_modules
    $nmPath = Join-Path $script:PROJECT_ROOT 'node_modules'
    if (Test-Path $nmPath) {
        Write-Ok 'node_modules: installed'
    } else {
        Write-Warn 'node_modules: MISSING'
        Write-Info 'Run option [1] or [2] -- dependencies will be installed automatically.'
        $allOk = $false
    }

    # Build
    if (Test-BuildReady) {
        Write-Ok 'dist/cli.js: built'
    } else {
        Write-Warn 'dist/cli.js: NOT BUILT'
        Write-Info 'The project will be built automatically when you run analysis.'
        $allOk = $false
    }

    # Source files
    $srcIndex = Join-Path (Join-Path $script:PROJECT_ROOT 'src') 'cli.ts'
    if (Test-Path $srcIndex) {
        Write-Ok 'Source files: present (src/cli.ts found)'
    } else {
        Write-Err 'Source files: MISSING (src/cli.ts not found)'
        $allOk = $false
    }

    # AI Configuration
    Write-Host ''
    Write-Host '    -- AI Configuration --' -ForegroundColor White
    Write-Host ''
    $cfg = Get-AIConfig
    if ($cfg) {
        Write-Ok  "Provider: $($cfg.provider)"
        Write-Ok  "API key: $(Get-MaskedKey $cfg.apiKey)"
        $modelDisplay = if ($cfg.PSObject.Properties.Name -contains 'model' -and $cfg.model) { $cfg.model } else { '(default)' }
        Write-Ok  "Model: $modelDisplay"
        Write-Info "AI-assisted analysis: available"
    } else {
        Write-Info 'No AI configuration found.'
        Write-Info 'Static analysis: available'
        Write-Info 'AI-assisted analysis: requires configuration (option 4)'
    }

    # Environment overrides
    if ($env:REPOPILOT_AI_PROVIDER -or $env:REPOPILOT_AI_KEY) {
        Write-Host ''
        Write-Host '    -- Environment Overrides --' -ForegroundColor White
        Write-Host ''
        if ($env:REPOPILOT_AI_PROVIDER) { Write-Ok "REPOPILOT_AI_PROVIDER = $env:REPOPILOT_AI_PROVIDER" }
        if ($env:REPOPILOT_AI_KEY) { Write-Ok 'REPOPILOT_AI_KEY = (present)' }
        if ($env:REPOPILOT_AI_MODEL) { Write-Ok "REPOPILOT_AI_MODEL = $env:REPOPILOT_AI_MODEL" }
    }

    # Config location
    Write-Host ''
    Write-Host '    -- Paths --' -ForegroundColor White
    Write-Host ''
    Write-Info "Project root: $script:PROJECT_ROOT"
    Write-Info "Config directory: $script:CONFIG_DIR"
    Write-Info "Config file: $script:CONFIG_FILE"
    Write-Info "Output directory: $script:OUTPUT_DIR (relative to scanned repo)"

    # Summary
    Write-Host ''
    if ($allOk) {
        Write-Ok 'All checks passed. RepoPilot is ready to use.'
    } else {
        Write-Warn 'Some checks need attention. See messages above.'
    }

    # Version & platform info
    Write-Host ''
    Write-Info "RepoPilot OSS v$script:VERSION"
    Write-Info "PowerShell $($PSVersionTable.PSVersion)"
    Write-Info "Platform: $([System.Environment]::OSVersion.VersionString)"

    Pause-Continue
}

# --- Open Output Folder --------------------------------------------------------

function Invoke-OpenOutput {
    Write-Banner
    Write-Section 'Open Output Folder'

    Write-Host '    Enter the repository path where analysis was run.' -ForegroundColor Gray
    Write-Host ''
    Write-Host '    > Repository path (default: .): ' -ForegroundColor Cyan -NoNewline
    $p = (Read-Host).Trim()
    if (-not $p) { $p = '.' }

    $resolved = Resolve-Path $p -ErrorAction SilentlyContinue
    if (-not $resolved) {
        Write-Err "Path does not exist: $p"
        Pause-Continue
        return
    }

    $outDir = Join-Path $resolved.Path $script:OUTPUT_DIR
    if (Test-Path $outDir) {
        Write-Ok "Opening: $outDir"
        Start-Process explorer.exe -ArgumentList $outDir
    } else {
        Write-Warn "No output folder found at: $outDir"
        Write-Info 'Run an analysis first to generate output.'
    }
    Pause-Continue
}

# --- Completion Summary --------------------------------------------------------

function Show-CompletionSummary {
    param(
        [string]$OutPath,
        [string]$Target,
        [string]$Profile,
        [bool]$AIMode
    )

    Write-Section 'Complete'
    $targetInfo = $script:TARGETS[$Target]

    if ($Profile -eq '4') {
        Write-Ok 'JSON output printed above.'
        return
    }

    Write-Ok "Artifacts written to: $OutPath"
    Write-Host ''

    if ($Profile -ne '3') {
        Write-Info "  $($targetInfo.File)"
    }
    if ($Profile -ne '2') {
        Write-Info '  report.md'
        Write-Info '  report.json'
    }
    Write-Info '  REPO-BRIEF.md'

    Write-Host ''
    if ($AIMode) {
        Write-Info 'AI synthesis was used. Verify AI-labeled sections for accuracy.'
    }
    Write-Info 'Review report.md and resolve any maintainer confirmations.'
}

# ===============================================================================
# FIRST-RUN SETUP
# ===============================================================================

function Invoke-FirstRunSetup {
    <#
    .SYNOPSIS
        Detect and handle first-time setup needs.
        Returns $true if setup is complete and we can proceed.
    #>

    # Check Node.js
    $nodeVersion = Get-NodeVersion
    if (-not $nodeVersion) {
        Write-Banner
        Write-Section 'Setup Required'
        Write-Err 'Node.js is not installed or not in PATH.'
        Write-Host ''
        Write-Info 'RepoPilot requires Node.js 22.12 or later.'
        Write-Info 'Download from: https://nodejs.org'
        Write-Info 'After installing, close and reopen this window.'
        Write-Host ''
        Pause-Continue
        return $false
    }

    if (-not (Test-NodeVersionSupported $nodeVersion)) {
        Write-Banner
        Write-Section 'Setup Required'
        Write-Err "Node.js $nodeVersion is not supported."
        Write-Host ''
        Write-Info 'RepoPilot requires Node.js 22.12 or later.'
        Write-Info 'Download from: https://nodejs.org'
        Write-Info 'After upgrading, close and reopen this window.'
        Write-Host ''
        Pause-Continue
        return $false
    }

    # Check package.json
    $pkgPath = Join-Path $script:PROJECT_ROOT 'package.json'
    if (-not (Test-Path $pkgPath)) {
        Write-Banner
        Write-Section 'Setup Error'
        Write-Err 'package.json not found.'
        Write-Info 'Please run this launcher from the RepoPilot project directory.'
        Pause-Continue
        return $false
    }

    # Install dependencies if needed
    $nmPath = Join-Path $script:PROJECT_ROOT 'node_modules'
    if (-not (Test-Path $nmPath)) {
        Write-Banner
        Write-Section 'First-Time Setup'
        Write-Info 'Dependencies are not installed yet.'
        Write-Host ''
        if (Read-YesNo 'Install dependencies now? (npm install)' $true) {
            if (-not (Install-Dependencies)) {
                Pause-Continue
                return $false
            }
        } else {
            Write-Warn 'Dependencies are required. Cannot continue without them.'
            Pause-Continue
            return $false
        }
    }

    return $true
}

# ===============================================================================
# MAIN LOOP
# ===============================================================================

function Start-Launcher {
    # Set console encoding for Unicode
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8

    # Set window title
    $Host.UI.RawUI.WindowTitle = "RepoPilot OSS v$script:VERSION"

    # First-run setup
    if (-not (Invoke-FirstRunSetup)) { return }

    # Main loop
    while ($true) {
        Show-MainMenu
        $choice = Read-Choice -Prompt 'Select' -Valid @('1','2','3','4','5','6','7','8','9','0','q','Q') -Default '1'

        switch ($choice) {
            '1' { Invoke-AnalyzeStatic }
            '2' { Invoke-AnalyzeAI }
            '3' { Invoke-ExplainRepo }
            '4' { Invoke-ConfigureProvider; Pause-Continue }
            '5' { Invoke-UpdateKey }
            '6' { Invoke-ChangeProvider; Pause-Continue }
            '7' { Invoke-ViewConfig }
            '8' { Invoke-ResetConfig }
            '9' { Invoke-Diagnostics }
            '0' { Invoke-OpenOutput }
            { $_ -eq 'q' -or $_ -eq 'Q' } {
                Write-Host ''
                Write-Host '    Goodbye!' -ForegroundColor DarkCyan
                Write-Host ''
                return
            }
            default {
                Write-Host ''
                Write-Warn 'Invalid choice. Please select a valid option.'
                Start-Sleep -Milliseconds 800
            }
        }
    }
}

# --- Entry Point ----------------------------------------------------------------

Start-Launcher
