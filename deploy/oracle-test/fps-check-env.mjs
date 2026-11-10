const {FPS_BRIDGE_SECRET, FPS_ALLOWED_ORIGINS} = process.env;
if (!FPS_BRIDGE_SECRET || FPS_BRIDGE_SECRET.length < 32) throw new Error('FPS bridge secret is missing or too short');
const origins = (FPS_ALLOWED_ORIGINS || '').split(',').filter(Boolean);
if (!origins.length || origins.some(value => {
  try { const url = new URL(value); return url.origin !== value || url.protocol !== 'https:'; }
  catch { return true; }
})) throw new Error('FPS public HTTPS origins must be configured');
