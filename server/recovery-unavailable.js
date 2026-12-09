export default function recoveryUnavailable(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(503).json({ error: 'This feature is temporarily unavailable.' });
}
