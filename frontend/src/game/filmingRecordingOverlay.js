import { filmingDistanceLimitLabel, filmingPerformanceRows } from './filmingPerformance.js';

function roundedBox(ctx, x, y, width, height, radius, fill, stroke = null) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

// 녹화 캔버스에 성능 패널만 다시 그린다. HTML 전체를 복사하지 않아 녹화 시간과 촬영 UI는 포함되지 않는다.
export function drawFilmingRecordingOverlay(ctx, overlay, outputWidth, outputHeight, viewportWidth, fontFamily = 'sans-serif') {
  if (!overlay) return;
  const scale = outputWidth / viewportWidth;
  const viewportHeight = outputHeight / scale;
  const width = Math.min(380, viewportWidth - 32);
  const height = 248;
  const x = 16;
  const y = Math.max(0, viewportHeight - 16 - height);
  ctx.save();
  ctx.scale(scale, scale);
  roundedBox(ctx, x, y, width, height, 16, 'rgba(29, 32, 44, 0.92)', '#ebcf91');
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff4d8';
  ctx.font = `700 17px ${fontFamily}`;
  ctx.fillText('📊 렌더링 성능', x + 14, y + 31);

  filmingPerformanceRows(overlay.performance).forEach(([label, value], index) => {
    const rowY = y + 62 + index * 36;
    ctx.fillStyle = '#d8cdb4';
    ctx.font = `13px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 16, rowY);
    ctx.fillStyle = '#fff4d8';
    ctx.font = `700 19px ${fontFamily}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(value), x + width - 16, rowY);
    ctx.fillStyle = '#ffffff26';
    ctx.fillRect(x + 16, rowY + 8, width - 32, 1);
  });

  roundedBox(ctx, x + 14, y + 173, 174, 34, 8, '#3b4150', '#c5b68e');
  ctx.fillStyle = '#fff4d8';
  ctx.textAlign = 'left';
  ctx.font = `13px ${fontFamily}`;
  ctx.fillText(filmingDistanceLimitLabel(overlay.distanceLimitEnabled), x + 25, y + 195);
  ctx.fillStyle = '#d8cdb4';
  ctx.fillText('F2 · 촬영 패널로 돌아가기', x + 14, y + 231);
  ctx.restore();
}
