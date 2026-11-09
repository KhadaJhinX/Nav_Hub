// 极简天气代理：前端 /api/weather → open-meteo，返回 {code:200,data:{city,weather:[{high,low}]}}
const http = require('http');
const LAT = process.env.LAT || '35.3030';
const LON = process.env.LON || '113.9268';
const CITY = process.env.CITY || '新乡';
let cache = { at: 0, body: null };
const pad = n => String(n).padStart(2, '0');
function today() { const d = new Date(Date.now() + 8 * 3600e3); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
http.createServer(async (req, res) => {
  if (!req.url.startsWith('/')) { res.writeHead(404); return res.end(); }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=600');
  try {
    if (!cache.body || Date.now() - cache.at > 600e3) {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FShanghai&forecast_days=1`;
      const r = await fetch(url);
      const j = await r.json();
      const high = Math.round(j.daily.temperature_2m_max[0]);
      const low = Math.round(j.daily.temperature_2m_min[0]);
      cache = { at: Date.now(), body: JSON.stringify({ code: 200, data: { city: CITY, weather: [{ high: high + '℃', low: low + '℃', date: today() }] } }) };
    }
    res.end(cache.body);
  } catch (e) {
    res.end(JSON.stringify({ code: 200, data: { city: CITY, weather: [{ high: '--', low: '--', date: today() }] } }));
  }
}).listen(8080, () => console.log('weather on 8080'));
