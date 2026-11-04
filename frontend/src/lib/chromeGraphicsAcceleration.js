export function needsChromeGraphicsGuide(browser, createCanvas) {
  const ua = browser.userAgent;
  if (!/\bChrome\//.test(ua) || /Mobile|Android|\b(?:Edg|OPR|SamsungBrowser)\//.test(ua)) return false;
  const brands = browser.userAgentData?.brands;
  if (brands?.length && !brands.some(({ brand }) => brand === 'Google Chrome')) return false;

  // A strict WebGL probe can flag software rendering or unavailable WebGL, but cannot read Chrome settings.
  const gl = createCanvas().getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return true;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return false;
}
