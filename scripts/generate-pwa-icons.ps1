Add-Type -AssemblyName System.Drawing

function New-VinskapetIcon([int]$size, [string]$outputPath) {
  $bitmap = New-Object System.Drawing.Bitmap($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  $background = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#6e1738'))
  $cream = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#fbf8f4'))
  $sage = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#8fa18a'))
  $graphics.FillRectangle($background, 0, 0, $size, $size)

  $margin = [int]($size * 0.095)
  $graphics.FillEllipse($sage, $size * 0.68, $size * 0.1, $size * 0.24, $size * 0.24)
  $graphics.FillEllipse($cream, $margin, $margin, $size - (2 * $margin), $size - (2 * $margin))

  $font = New-Object System.Drawing.Font('Georgia', ($size * 0.45), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $wineBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#6e1738'))
  $graphics.DrawString('V', $font, $wineBrush, (New-Object System.Drawing.RectangleF(0, ($size * -0.015), $size, $size)), $format)

  $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $wineBrush.Dispose()
  $format.Dispose()
  $font.Dispose()
  $sage.Dispose()
  $cream.Dispose()
  $background.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
}

$publicPath = Join-Path $PSScriptRoot '..\public'
New-VinskapetIcon 192 (Join-Path $publicPath 'icon-192.png')
New-VinskapetIcon 512 (Join-Path $publicPath 'icon-512.png')
