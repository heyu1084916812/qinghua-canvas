param(
  [switch]$Dev,
  [switch]$ReleaseGate
)

$ErrorActionPreference = 'Stop'

# Force UTF-8 (no BOM) on stdio before any ReadLine/WriteLine so PowerShell 5.1
# on Chinese Windows (CP936/GBK) does not corrupt non-ASCII JSON-RPC payloads.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom

$envUrl = $env:QINGHUA_CANVAS_URL
$envToken = $env:QINGHUA_CANVAS_TOKEN
if ($envUrl -and $envToken) {
  $gatewayUrl = $envUrl.TrimEnd('/')
  $gatewayToken = $envToken
} else {
  $appData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { [Environment]::GetFolderPath('LocalApplicationData') }
  $configName = if ($ReleaseGate) { 'canvas-gateway.release-gate.json' } elseif ($Dev) { 'canvas-gateway.dev.json' } else { 'canvas-gateway.json' }
  $configPath = Join-Path $appData "com.qinghua.canvas\$configName"
  if (-not (Test-Path -LiteralPath $configPath)) {
    throw "Canvas gateway config not found: $configPath"
  }
  $config = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $config.url -or -not $config.token) {
    throw "Canvas gateway config is missing url/token: $configPath"
  }
  $gatewayUrl = ([string]$config.url).TrimEnd('/')
  $gatewayToken = [string]$config.token
}

$headers = @{ Authorization = "Bearer $gatewayToken" }
$sessionId = [Guid]::NewGuid().ToString('N').Substring(0, 12)

function ConvertTo-AsciiJson([string]$json) {
  [System.Text.RegularExpressions.Regex]::Replace(
    $json,
    '[^\x00-\x7F]',
    { param($m) '\u{0:x4}' -f [int][char]$m.Value }
  )
}

function Write-Rpc($id, $result) {
  $payload = [ordered]@{
    jsonrpc = '2.0'
    id = $id
    result = $result
  }
  $json = ConvertTo-AsciiJson ($payload | ConvertTo-Json -Compress -Depth 64)
  [Console]::Out.Write($json + "`n")
  [Console]::Out.Flush()
}

function Write-RpcError($id, [int]$code, [string]$message) {
  $payload = [ordered]@{
    jsonrpc = '2.0'
    id = $id
    error = [ordered]@{ code = [int]$code; message = [string]$message }
  }
  $json = ConvertTo-AsciiJson ($payload | ConvertTo-Json -Compress -Depth 32)
  [Console]::Out.Write($json + "`n")
  [Console]::Out.Flush()
}

function Format-GatewayError($errRecord) {
  $rawBody = ''
  if ($null -ne $errRecord.ErrorDetails -and -not [string]::IsNullOrWhiteSpace([string]$errRecord.ErrorDetails.Message)) {
    $rawBody = [string]$errRecord.ErrorDetails.Message
  } else {
    $resp = $errRecord.Exception.Response
    if ($null -ne $resp) {
      try {
        $stream = $resp.GetResponseStream()
        if ($null -ne $stream) {
          $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
          $rawBody = $reader.ReadToEnd()
          $reader.Dispose()
        }
      } catch { }
    }
  }
  if (-not [string]::IsNullOrWhiteSpace($rawBody)) {
    try {
      $parsed = $rawBody | ConvertFrom-Json
      if ($null -ne $parsed -and -not [string]::IsNullOrWhiteSpace([string]$parsed.error)) {
        return [string]$parsed.error
      }
    } catch { }
  }
  return [string]$errRecord.Exception.Message
}

function Invoke-GatewayGet($path) {
  Invoke-RestMethod -Uri "$gatewayUrl$path" -Headers $headers -Method Get -TimeoutSec 35
}

function Invoke-GatewayAction($name, $arguments, $idempotencyKey) {
  $body = [ordered]@{
    name = [string]$name
    arguments = $arguments
    idempotencyKey = [string]$idempotencyKey
  } | ConvertTo-Json -Compress -Depth 64
  $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
  Invoke-RestMethod -Uri "$gatewayUrl/action" -Headers $headers -Method Post -ContentType 'application/json; charset=utf-8' -Body $bodyBytes -TimeoutSec 240
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $request = $null
  try {
    $request = $line | ConvertFrom-Json
    if ($request.jsonrpc -ne '2.0' -or $null -eq $request.id) { continue }

    switch ([string]$request.method) {
      'initialize' {
        $requestedVersion = if ($null -ne $request.params -and $request.params.protocolVersion) {
          [string]$request.params.protocolVersion
        } else {
          ''
        }
        $negotiatedVersion = if ($requestedVersion -in @('2024-11-05', '2025-03-26', '2025-06-18')) {
          $requestedVersion
        } else {
          '2024-11-05'
        }
        Write-Rpc $request.id ([ordered]@{
          protocolVersion = $negotiatedVersion
          capabilities = @{ tools = @{} }
          serverInfo = @{ name = 'qinghua-canvas'; version = '0.1.20' }
        })
      }
      'ping' {
        Write-Rpc $request.id @{}
      }
      'resources/list' {
        Write-Rpc $request.id @{ resources = @() }
      }
      'prompts/list' {
        Write-Rpc $request.id @{ prompts = @() }
      }
      'tools/list' {
        $capabilities = Invoke-GatewayGet '/capabilities'
        $rawTools = @($capabilities.result.tools)
        $tools = foreach ($tool in $rawTools) {
          $schema = $tool.inputSchema
          if ($null -eq $schema) { $schema = $tool.parameters }
          if ($null -eq $schema) {
            $schema = [pscustomobject]@{ type = 'object'; properties = [pscustomobject]@{} }
          }
          if ($null -eq $schema.type) {
            $schema | Add-Member -NotePropertyName type -NotePropertyValue 'object' -Force
          }
          if ($null -eq $schema.properties) {
            $schema | Add-Member -NotePropertyName properties -NotePropertyValue ([pscustomobject]@{}) -Force
          }
          [ordered]@{
            name = [string]$tool.name
            description = [string]$tool.description
            inputSchema = $schema
          }
        }
        Write-Rpc $request.id @{
          tools = @($tools)
        }
      }
      'tools/call' {
        $name = [string]$request.params.name
        if ([string]::IsNullOrWhiteSpace($name)) { throw 'tools/call is missing a tool name' }
        $arguments = if ($null -eq $request.params.arguments) { @{} } else { $request.params.arguments }
        $metaKey = $request.params._meta.idempotencyKey
        $idempotencyKey = if ($metaKey) { [string]$metaKey } else { "mcp:${sessionId}:$($request.id)" }
        $response = Invoke-GatewayAction $name $arguments $idempotencyKey
        Write-Rpc $request.id ([ordered]@{
          content = @(@{
            type = 'text'
            text = ($response | ConvertTo-Json -Depth 64)
          })
          isError = ($response.ok -eq $false)
        })
      }
      default {
        Write-RpcError $request.id (-32601) "Unknown method: $($request.method)"
      }
    }
  } catch {
    $id = if ($null -ne $request) { $request.id } else { $null }
    Write-RpcError $id (-32000) (Format-GatewayError $_)
  }
}
