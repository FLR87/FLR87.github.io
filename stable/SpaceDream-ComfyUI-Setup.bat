@echo off
rem SpaceDream - one-click ComfyUI for her pictures (Windows 10/11).
rem Installs its own portable ComfyUI with the ComfyUI-GGUF node and an image-editing model chosen for your video card,
rem and makes start shortcuts. Everything goes into one folder named SpaceDream-ComfyUI (in the place you pick), with
rem "Uninstall SpaceDream ComfyUI.bat" inside it. The PowerShell part follows the marker line below.
setlocal
set "SD_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:SD_SELF); $i=$t.LastIndexOf('#PS'+'START'); Invoke-Expression $t.Substring($i)"
echo.
pause
exit /b
#PSSTART
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Host.UI.RawUI.WindowTitle = 'SpaceDream - ComfyUI setup'

function Say($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Head($t) { Write-Host ''; Write-Host "== $t ==" -ForegroundColor Cyan }
function Fail($t) { Write-Host ''; Write-Host "Stopped: $t" -ForegroundColor Red; throw 'SDSTOP' }
function Ask($q, $def) { $a = Read-Host "$q [$def]"; if ([string]::IsNullOrWhiteSpace($a)) { $def } else { $a.Trim() } }
function GB($bytes) { [math]::Round($bytes / 1GB, 1) }
# Everything lives in a folder named SpaceDream-ComfyUI, so the uninstaller never removes more than that folder.
function Sd-Root($p) {
  $p = $p.Trim().Trim('"').TrimEnd('\')
  if ((Split-Path $p -Leaf) -eq 'SpaceDream-ComfyUI') { return $p }
  return (Join-Path $p 'SpaceDream-ComfyUI')
}
# The usual Windows folder window ('' when it cannot be shown or is cancelled)
function Pick-Folder {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $d = New-Object System.Windows.Forms.FolderBrowserDialog
    $d.Description = 'Where to install: a folder named SpaceDream-ComfyUI is made inside the folder you pick.'
    $d.ShowNewFolderButton = $true
    $d.SelectedPath = $env:USERPROFILE
    $top = New-Object System.Windows.Forms.Form
    $top.TopMost = $true
    $r = $d.ShowDialog($top)
    $top.Dispose()
    if ($r -eq [System.Windows.Forms.DialogResult]::OK) { return $d.SelectedPath }
  } catch { Say "  (the folder window could not open: $($_.Exception.Message))" DarkYellow }
  return ''
}
# The uninstaller written into the folder: it stops ComfyUI / the tunnel run from there, then removes the folder and the
# shortcuts that point into it, only after a y on this PC and only if the folder holds spacedream-pack.txt.
$UNINSTALL = @'
@echo off
rem SpaceDream - removes the ComfyUI the SpaceDream installer set up (this folder) and its desktop shortcuts.
set "SD_SELF=%~f0"
set "SD_ROOT=%~dp0"
cd /d "%TEMP%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:SD_SELF); $i=$t.LastIndexOf('#PS'+'START'); Invoke-Expression $t.Substring($i)" & exit /b
#PS_MARK
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'SpaceDream - remove ComfyUI'
$root = $env:SD_ROOT.TrimEnd('\')
function Done($t, $c) { Write-Host ''; Write-Host $t -ForegroundColor $c; Read-Host 'Press Enter to close' | Out-Null }
try {
  if ((Split-Path $root -Leaf) -ne 'SpaceDream-ComfyUI' -or -not (Test-Path (Join-Path $root 'spacedream-pack.txt'))) { Done "Not a folder made by the SpaceDream installer, nothing removed: $root" Red; return }
  Write-Host 'Counting...'
  $size = (Get-ChildItem -LiteralPath $root -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
  Write-Host ("This removes {0} ({1} GB): ComfyUI, the models and the start shortcuts." -f $root, [math]::Round($size / 1GB, 1)) -ForegroundColor White
  if ((Read-Host 'Remove it? (y/n)') -notmatch '^[yY]') { Done 'Nothing removed.' Gray; return }
  $run = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) }
  foreach ($x in $run) { Write-Host "  stopping $($x.Name)"; Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }
  if ($run) { Start-Sleep -Seconds 2 }
  $ws = New-Object -ComObject WScript.Shell
  foreach ($l in Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('Desktop')) -Filter '*.lnk' -ErrorAction SilentlyContinue) {
    $to = $ws.CreateShortcut($l.FullName).TargetPath
    if ($to -and $to.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { Remove-Item -LiteralPath $l.FullName -Force; Write-Host "  shortcut removed: $($l.Name)" }
  }
  Remove-Item -LiteralPath $root -Recurse -Force
  if (Test-Path -LiteralPath $root) { throw 'some files are still there' }
  Done 'Removed. Nothing of it is left on this PC.' Green
} catch { Done "Error: $($_.Exception.Message) - close ComfyUI and run this again, or delete the folder by hand." Red }
'@

# Packs: an image-editing model that keeps her face from her reference picture, plus what it needs.
# Files are looked up on HuggingFace when you install (by a name pattern), so a renamed file is still found.
$QWEN_TE  = @{ repos = @('Comfy-Org/Qwen-Image'); pat = 'qwen_2\.5_vl_7b_fp8_scaled\.safetensors$'; dir = 'text_encoders' }
$QWEN_VAE = @{ repos = @('Comfy-Org/Qwen-Image'); pat = 'qwen_image_vae\.safetensors$'; dir = 'vae' }
# Qwen Image Edit 2511 (since 0.13.11: keeps her face better, and the 18+ LoRAs are made for it)
$QWEN_LORA = @{ repos = @('lightx2v/Qwen-Image-Edit-2511-Lightning'); pat = 'Qwen-Image-Edit-2511-Lightning-8steps-V[\d.]+-bf16\.safetensors$'; dir = 'loras' }
function QwenUnet($q) { @{ repos = @('unsloth/Qwen-Image-Edit-2511-GGUF'); pat = "qwen-image-edit-2511-$q\.gguf$"; dir = 'unet' } }
# SAM 3.1 (optional, 1.6 GB): finds faces and hands for the "Improve" button of Genie (flr87.github.io/genie)
$SAM = @{ repos = @('Comfy-Org/sam3.1'); pat = 'sam3\.1_multiplex_fp16\.safetensors$'; dir = 'checkpoints' }
# Optional 18+ LoRAs (third-party, HuggingFace): used by the game only for explicit pictures with 18+ on
$LORAS18 = @(
  @{ repos = @('ScottzillaSystems/qwen-image-edit-plus-nsfw-lora'); pat = 'qwen-image-edit-plus-nsfw-lora\.safetensors$'; dir = 'loras' },
  @{ repos = @('Baraje/SexGod_NSFW_Female_Nudes_QWEN_Image_Edit_2511'); pat = 'SEXGOD_FemaleNudity_QwenEdit_2511.*\.safetensors$'; dir = 'loras' },
  @{ repos = @('nnndite/qweneditpenis'); pat = '2511_penis_v\d+\.safetensors$'; dir = 'loras' },
  @{ repos = @('nnndite/QwenEdit_2511_couple_nsfw_v1.safetensors'); pat = '^QwenEdit_2511.*nsfw_v\d+\.safetensors$'; dir = 'loras'; save = 'QwenEdit_2511_couple_nsfw_v1.safetensors' })
$PACKS = @(
  @{ key = 'qwen-q8'; name = 'Qwen Image Edit 2511 Q8_0 + Lightning (best, 24 GB+ video memory)';  min = 23; files = @((QwenUnet 'Q8_0'),  $QWEN_TE, $QWEN_VAE, $QWEN_LORA) },
  @{ key = 'qwen-q6'; name = 'Qwen Image Edit 2511 Q6_K + Lightning (16-23 GB)';                     min = 15; files = @((QwenUnet 'Q6_K'),  $QWEN_TE, $QWEN_VAE, $QWEN_LORA) },
  @{ key = 'qwen-q4'; name = 'Qwen Image Edit 2511 Q4_K_M + Lightning (12-15 GB)';                   min = 11; files = @((QwenUnet 'Q4_K_M'), $QWEN_TE, $QWEN_VAE, $QWEN_LORA) },
  @{ key = 'qwen-q3'; name = 'Qwen Image Edit 2511 Q3_K_M + Lightning (8-11 GB, slower)';            min = 8;  files = @((QwenUnet 'Q3_K_M'), $QWEN_TE, $QWEN_VAE, $QWEN_LORA) },
  @{ key = 'kontext'; name = 'Flux Kontext Q4_K_S (6-8 GB; filtered: poor at nudity)';          min = 6;  files = @(
      @{ repos = @('QuantStack/FLUX.1-Kontext-dev-GGUF'); pat = 'Q4_K_S\.gguf$'; dir = 'unet' },
      @{ repos = @('comfyanonymous/flux_text_encoders'); pat = '(^|/)clip_l\.safetensors$'; dir = 'text_encoders' },
      @{ repos = @('comfyanonymous/flux_text_encoders'); pat = 't5xxl_fp8_e4m3fn_scaled\.safetensors$|t5xxl_fp8_e4m3fn\.safetensors$'; dir = 'text_encoders' },
      @{ repos = @('Comfy-Org/Lumina-Image-2', 'ffxvs/vae-flux'); pat = '(^|/)ae\.safetensors$'; dir = 'vae' }) }
)

# Finds a file in a HuggingFace repo by pattern: @{ url; name; size }
function Find-Hf($f) {
  foreach ($r in $f.repos) {
    try { $m = Invoke-RestMethod -UseBasicParsing "https://huggingface.co/api/models/$r`?blobs=true" } catch { Say "  (could not read $r : $($_.Exception.Message))" DarkYellow; continue }
    $hit = $null
    foreach ($x in @($m.siblings)) { if ($x.rfilename -match $f.pat -and (-not $hit -or $x.rfilename.Length -lt $hit.rfilename.Length)) { $hit = $x } }
    if ($hit) { return [pscustomobject]@{ url = "https://huggingface.co/$r/resolve/main/" + ((($hit.rfilename -split '/') | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'); name = (Split-Path $hit.rfilename -Leaf); size = [int64]$hit.size; dir = $f.dir } }
  }
  Fail "no file matching '$($f.pat)' in $($f.repos -join ', ')"
}
# Downloads with resume and a progress bar (curl.exe ships with Windows 10 1803+)
function Get-File($url, $out) {
  for ($try = 1; $try -le 4; $try++) {
    & curl.exe -L --fail --retry 3 -C - -o $out $url
    if ($LASTEXITCODE -eq 0) { return }
    Say "  download interrupted (curl $LASTEXITCODE), trying again ($try/4)..." DarkYellow; Start-Sleep -Seconds (3 * $try)
  }
  Fail "could not download $url"
}

try {
  Say 'SpaceDream ComfyUI setup, version 4 (2026-12-18)' DarkGray
  Say 'SpaceDream: her pictures on your own PC, free.' White
  Say 'This sets up a separate portable ComfyUI just for the game, with an image model chosen for your video card.'

  Head 'Your PC'
  $gpu = ''; $vram = 0; $vendor = ''
  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if ($smi) {
    $line = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits | Select-Object -First 1)
    if ($line) { $p = $line.Split(','); $gpu = $p[0].Trim(); $vram = [math]::Round([double]$p[1].Trim() / 1024, 1); $vendor = 'nvidia' }
  }
  if (-not $vendor) {
    $vc = Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name
    $gpu = ($vc -join ', ')
    if ($gpu -match 'Radeon|AMD') { $vendor = 'amd' } elseif ($gpu -match 'Arc|Intel') { $vendor = 'intel' }
  }
  $ram = GB (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
  Say "Video card: $gpu"
  if ($vram) { Say "Video memory: $vram GB" } else { Say 'Video memory: unknown' }
  Say "Memory (RAM): $ram GB"
  if (-not $vendor) { Fail 'no NVIDIA, AMD or Intel video card found. Use OpenRouter for her pictures instead.' }
  if ($vendor -ne 'nvidia') {
    Say "Note: $vendor cards work with ComfyUI, but slower and less tested than NVIDIA." DarkYellow
    $vram = [double](Ask 'How many GB of video memory does it have?' '8')
  }
  if ($ram -lt 16) { Say 'Note: under 16 GB of RAM a big model may not fit; pick a smaller pack.' DarkYellow }

  Head 'Model'
  $rec = ($PACKS | Where-Object { $vram -ge $_.min } | Select-Object -First 1)
  if (-not $rec) { Fail "$vram GB of video memory is too little for an image-editing model. Use OpenRouter for her pictures." }
  for ($i = 0; $i -lt $PACKS.Count; $i++) {
    $mark = ''; if ($PACKS[$i].key -eq $rec.key) { $mark = '   <- recommended for your card' }
    $col = 'Gray'; if ($vram -lt $PACKS[$i].min) { $col = 'DarkGray' }
    Say ("  {0}. {1}{2}" -f ($i + 1), $PACKS[$i].name, $mark) $col
  }
  Say 'Qwen Image Edit is the least filtered of the models that keep her face from a reference.'
  $n = [int](Ask 'Pick a number' ([array]::IndexOf($PACKS, $rec) + 1))
  if ($n -lt 1 -or $n -gt $PACKS.Count) { Fail 'no such number' }
  $pack = $PACKS[$n - 1]

  Head 'Folder'
  Say 'Free space:'
  Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Free -gt 0 } | ForEach-Object { Say ("  {0}:  {1} GB free" -f $_.Name, (GB $_.Free)) }
  $def = Join-Path $env:USERPROFILE 'SpaceDream-ComfyUI'
  $base = ''
  if ((Ask "Pick the place in a window? (n = type a path, or keep $def)" 'y') -match '^[yY]') { $base = Pick-Folder }
  if (-not $base) { $base = Ask 'Install into' $def }
  $root = Sd-Root $base
  Say "Installing into: $root" White
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  $drive = (Get-Item $root).PSDrive
  Say 'Looking up the model files on HuggingFace...'
  $files = @($pack.files | ForEach-Object { Find-Hf $_ })
  $mods = Join-Path $root 'ComfyUI_windows_portable\ComfyUI\models'
  $need = 2.5GB
  foreach ($f in $files) {
    $have = Join-Path (Join-Path $mods $f.dir) $f.name
    if (-not ((Test-Path $have) -and ((Get-Item $have).Length -eq $f.size))) { $need += $f.size }
  }
  $free = (Get-PSDrive $drive.Name).Free
  foreach ($f in $files) { Say ("  {0}  {1} GB" -f $f.name, (GB $f.size)) }
  Say ("Needs about {0} GB on {1}: ({2} GB free)." -f (GB $need), $drive.Name, (GB $free))
  if ($free -lt $need) { Fail 'not enough free space on that drive.' }
  if ((Ask 'Start? (y/n)' 'y') -notmatch '^[yY]') { Fail 'cancelled.' }

  $cu = Join-Path $root 'ComfyUI_windows_portable'
  $py = Join-Path $cu 'python_embeded\python.exe'
  if (-not (Test-Path $py)) {
    Head 'ComfyUI'
    $asset = "ComfyUI_windows_portable_$vendor.7z"
    $z = Join-Path $root $asset
    Get-File "https://github.com/Comfy-Org/ComfyUI/releases/latest/download/$asset" $z
    $x = Join-Path $root '7zr.exe'
    Get-File 'https://www.7-zip.org/a/7zr.exe' $x
    Say 'Unpacking (a few minutes)...'
    & $x x $z "-o$root" -y | Out-Null
    if (-not (Test-Path $py)) { Fail 'ComfyUI did not unpack.' }
    Remove-Item $z -Force
  } else { Say 'ComfyUI is already there: keeping it.' }

  Head 'ComfyUI-GGUF node'
  $node = Join-Path $cu 'ComfyUI\custom_nodes\ComfyUI-GGUF'
  if (-not (Test-Path $node)) {
    $zip = Join-Path $root 'ComfyUI-GGUF.zip'
    Get-File 'https://github.com/city96/ComfyUI-GGUF/archive/refs/heads/main.zip' $zip
    Expand-Archive -Path $zip -DestinationPath (Join-Path $cu 'ComfyUI\custom_nodes') -Force
    Rename-Item (Join-Path $cu 'ComfyUI\custom_nodes\ComfyUI-GGUF-main') 'ComfyUI-GGUF'
    Remove-Item $zip -Force
  }
  & $py -s -m pip install --disable-pip-version-check --no-cache-dir -r (Join-Path $node 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { Fail 'could not install what ComfyUI-GGUF needs (pip).' }

  Head 'Model files'
  foreach ($f in $files) {
    $dir = Join-Path $cu ('ComfyUI\models\' + $f.dir)
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $out = Join-Path $dir $f.name
    if ((Test-Path $out) -and ((Get-Item $out).Length -eq $f.size)) { Say "  $($f.name): already there"; continue }
    Say "  $($f.name) ($(GB $f.size) GB)" White
    Get-File $f.url $out
  }

  if ($pack.key -like 'qwen*') {
    # models of the older Qwen Image Edit 2509 (installed before 0.13.11): no longer used by the game
    $old = @()
    foreach ($d in @('unet', 'loras')) {
      $dd = Join-Path $cu ('ComfyUI\models\' + $d)
      if (Test-Path $dd) { $old += @(Get-ChildItem -LiteralPath $dd -File | Where-Object { $_.Name -match '2509' }) }
    }
    if ($old.Count) {
      $sz = 0; foreach ($o in $old) { $sz += $o.Length }
      Head 'Old model'
      foreach ($o in $old) { Say "  $($o.Name)  $(GB $o.Length) GB" }
      if ((Ask ("Remove the old Qwen Image Edit 2509 files ({0} GB)? The game now uses 2511. (y/n)" -f (GB $sz)) 'y') -match '^[yY]') {
        foreach ($o in $old) { Remove-Item -LiteralPath $o.FullName -Force }
        Say '  removed.' Green
      }
    }

    Head 'Face and hand finder (optional)'
    Say 'Genie (flr87.github.io/genie) has an "Improve" button: it finds her face and hands in a picture and redraws them in more detail.'
    Say 'It needs one more file: SAM 3.1 by Meta, about 1.6 GB, under its own license (huggingface.co/Comfy-Org/sam3.1). SpaceDream itself does not use it.'
    if ((Ask 'Add it? (y/n)' 'y') -match '^[yY]') {
      $sd = Join-Path $cu 'ComfyUI\models\checkpoints'; New-Item -ItemType Directory -Force -Path $sd | Out-Null
      $a = Find-Hf $SAM
      $out = Join-Path $sd $a.name
      if ((Test-Path $out) -and ((Get-Item $out).Length -eq $a.size)) { Say "  $($a.name): already there" } else { Say "  $($a.name) ($(GB $a.size) GB)" White; Get-File $a.url $out }
      if (-not (Test-Path (Join-Path $cu 'ComfyUI\comfy_extras\nodes_sam3.py'))) {
        Say '  This ComfyUI is too old for SAM 3.1: run update\update_comfyui_stable.bat in ComfyUI_windows_portable.' DarkYellow
      }
      Say '  If ComfyUI is running, restart it.' Green
    }

    Head '18+ LoRAs (optional)'
    Say 'Qwen draws nudity like a mannequin. Four community LoRAs for Qwen Image Edit 2511 (about 6 GB together) add real anatomy, male too, and couples;'
    Say 'the game uses them only for explicit pictures with 18+ on. They are third-party files from HuggingFace.' DarkYellow
    if ((Ask 'Add the 18+ LoRAs? (y/n)' 'n') -match '^[yY]') {
      $ld = Join-Path $cu 'ComfyUI\models\loras'; New-Item -ItemType Directory -Force -Path $ld | Out-Null
      foreach ($l in $LORAS18) {
        $a = Find-Hf $l
        if ($l.save) { $a.name = $l.save }
        $out = Join-Path $ld $a.name
        if ((Test-Path $out) -and ((Get-Item $out).Length -eq $a.size)) { Say "  $($a.name): already there" } else { Say "  $($a.name) ($(GB $a.size) GB)" White; Get-File $a.url $out }
      }
      Say '  Restart ComfyUI, then "Check ComfyUI" in the game should say "+ 18+ LoRA x2 + male LoRA + couple LoRA".' Green
    }
  }

  Head 'Phone access (optional)'
  Say 'To use these pictures from the website on a phone, ComfyUI needs an https address (a Cloudflare quick tunnel).'
  Say 'Anyone who knows that address can use your ComfyUI while it runs, so start it only when you play.' DarkYellow
  $tun = (Ask 'Add "Start with phone access"? (y/n)' 'y') -match '^[yY]'
  if ($tun) { Get-File 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' (Join-Path $root 'cloudflared.exe') }

  Head 'Shortcuts'
  $start = Join-Path $root 'Start SpaceDream ComfyUI.bat'
  $run = '"%~dp0ComfyUI_windows_portable\python_embeded\python.exe" -s "%~dp0ComfyUI_windows_portable\ComfyUI\main.py" --windows-standalone-build --enable-cors-header "*" --port 8188'
  Set-Content -Path $start -Encoding ASCII -Value @('@echo off', 'title SpaceDream ComfyUI', 'echo In the game: Settings - Companion AI - Her pictures - ComfyUI, address http://127.0.0.1:8188', $run, 'pause')
  $links = @($start)
  if ($tun) {
    $phone = Join-Path $root 'Start with phone access.bat'
    Set-Content -Path $phone -Encoding ASCII -Value @('@echo off', 'title SpaceDream ComfyUI (phone)',
      'start "SpaceDream tunnel - copy the https://....trycloudflare.com address into the game" "%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:8188',
      'echo Copy the https://....trycloudflare.com address from the other window into the game (ComfyUI address).', $run, 'pause')
    $links += $phone
  }
  $packLines = @("pack=$($pack.key)", "gpu=$gpu", "vram=$vram") + @($files | ForEach-Object { "$($_.dir)/$($_.name)" })
  Set-Content -Path (Join-Path $root 'spacedream-pack.txt') -Encoding ASCII -Value $packLines
  $un = Join-Path $root 'Uninstall SpaceDream ComfyUI.bat'
  Set-Content -Path $un -Encoding ASCII -Value ($UNINSTALL.Replace('#PS_MARK', '#PS' + 'START') -split "\r?\n")
  $ws = New-Object -ComObject WScript.Shell
  foreach ($l in $links) {
    $sc = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) (([IO.Path]::GetFileNameWithoutExtension($l)) + '.lnk')))
    $sc.TargetPath = $l; $sc.WorkingDirectory = $root; $sc.Save()
  }

  Head 'Done'
  Say 'Start "Start SpaceDream ComfyUI" on the desktop (the first start takes a while).' Green
  Say 'In the game: Settings -> Companion AI -> Her pictures -> ComfyUI, address http://127.0.0.1:8188, then "Check ComfyUI".' Green
  if ($tun) { Say 'On a phone: "Start with phone access", then put the https://....trycloudflare.com address into the game.' Green }
  Say "To remove it all later: $un" White
} catch {
  if ($_.Exception.Message -ne 'SDSTOP') { Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red }
}
