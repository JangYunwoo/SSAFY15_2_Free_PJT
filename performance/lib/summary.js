// 결과 요약: 화면 표 + JSON 파일(RESULT_FILE). 토큰 · 비밀번호는 넣지 않는다. 외부 라이브러리를 받지 않는다.
export const summaryTrendStats = ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'];

const f = (v, d = 1) => (v === undefined || v === null ? '-' : Number(v).toFixed(d));
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);

export function writeSummary(data, conditions) {
  const secs = data.state.testRunDurationMs / 1000;
  const slim = { conditions, durationSeconds: secs, metrics: {} };
  for (const [name, m] of Object.entries(data.metrics)) {
    slim.metrics[name] = { type: m.type, values: m.values, ...(m.thresholds ? { thresholds: m.thresholds } : {}) };
  }
  const lines = ['', `== ${conditions.scenario} (${conditions.profile || ''}) · ${f(secs, 0)}s ==`];
  lines.push(`${pad('metric', 46)}${padL('count', 8)}${padL('avg', 9)}${padL('med', 9)}${padL('p95', 9)}${padL('p99', 9)}${padL('max', 9)}`);
  for (const name of Object.keys(data.metrics).sort()) {
    const m = data.metrics[name];
    if (m.type !== 'trend') continue;
    const v = m.values;
    const countName = name.startsWith('http_req_duration') ? name.replace('http_req_duration', 'http_reqs') : null;
    const count = countName && data.metrics[countName] ? data.metrics[countName].values.count : '';
    lines.push(`${pad(name, 46)}${padL(count, 8)}${padL(f(v.avg), 9)}${padL(f(v.med), 9)}${padL(f(v['p(95)']), 9)}${padL(f(v['p(99)']), 9)}${padL(f(v.max), 9)}`);
  }
  lines.push('');
  for (const name of Object.keys(data.metrics).sort()) {
    const m = data.metrics[name];
    if (m.type === 'rate') lines.push(`${pad(name, 46)} rate=${f(m.values.rate * 100, 2)}%  (${m.values.passes}/${m.values.passes + m.values.fails})`);
    if (m.type === 'counter' && !name.includes('{')) lines.push(`${pad(name, 46)} count=${m.values.count}  ${f(m.values.rate, 2)}/s`);
    if (m.type === 'gauge') lines.push(`${pad(name, 46)} value=${m.values.value} max=${m.values.max}`);
  }
  const failed = Object.entries(data.metrics).filter(([, m]) => m.thresholds && Object.values(m.thresholds).some((t) => !t.ok)).map(([n]) => n);
  lines.push('', failed.length ? `기준 미달: ${failed.join(', ')}` : '기준 통과', '');
  const files = { stdout: lines.join('\n') };
  if (__ENV.RESULT_FILE) files[__ENV.RESULT_FILE] = JSON.stringify(slim, null, 2);
  return files;
}
