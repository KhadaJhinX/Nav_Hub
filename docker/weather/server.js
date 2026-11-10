// 本地小接口服务：
//   /api/weather —— open-meteo 天气代理（+10 分钟缓存）
//   /api/wenan   —— 一言语录，内置本地文案（不再请求 node.api.xfabe.com）
const http = require('http');

const LAT = process.env.LAT || '39.9042';
const LON = process.env.LON || '116.4074';
const CITY = process.env.CITY || '北京';
const PORT = process.env.PORT || 8080;

// 一言：本地文案池，按「天」轮换，字段与原接口一致 { title, text }
const TITLE = '一言语录';
const QUOTES = [
  '心有猛虎，细嗅蔷薇。',
  '人生没有彩排，只有现场直播。',
  '慢慢来，比较快。',
  '把每一件小事做好，就是不简单。',
  '不必追光，你我皆是星辰。',
  '凡是过往，皆为序章。',
  '种一棵树最好的时间是十年前，其次是现在。',
  '少一点抱怨，多一点行动。',
  '做一个有创造力的人，勇于尝试新的可能。',
  '保持热爱，奔赴山海。',
  '所有的坚持，终将美好。',
  '愿你走出半生，归来仍是少年。',
  '把时间花在值得的人和事上。',
  '认真生活，就能找到生活藏起来的糖果。',
  '不驰于空想，不骛于虚声。',
  '路虽远，行则将至；事虽难，做则必成。',
  '与其感慨路难行，不如马上出发。',
  '世界很大，先把自己的小世界过好。',
  '自律给我自由。',
  '今天也要好好生活。',
  '星光不问赶路人，时光不负有心人。',
  '半山腰太挤了，去山顶看看吧。',
];

const pad = n => String(n).padStart(2, '0');
function todayStr() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
function dayIndex() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return Math.floor(d.getTime() / 86400000);
}

let wxCache = { at: 0, body: null };

function send(res, obj, maxAge) {
  // 注意：maxAge=0 必须真的不缓存（原来的 `maxAge || 600` 会把 0 变成 600）
  var cc = (maxAge === undefined || maxAge === null)
    ? 'public, max-age=600'
    : (maxAge <= 0 ? 'no-store, no-cache, must-revalidate, max-age=0' : 'public, max-age=' + maxAge);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cc,
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  res.end(JSON.stringify(obj));
}

async function weather(res) {
  try {
    if (!wxCache.body || Date.now() - wxCache.at > 600e3) {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + LAT + '&longitude=' + LON
        + '&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FShanghai&forecast_days=1';
      const r = await fetch(url);
      const j = await r.json();
      const high = Math.round(j.daily.temperature_2m_max[0]);
      const low = Math.round(j.daily.temperature_2m_min[0]);
      wxCache = {
        at: Date.now(),
        body: { code: 200, data: { city: CITY, weather: [{ high: high + '℃', low: low + '℃', date: todayStr() }] } },
      };
    }
    send(res, wxCache.body, 600);
  } catch (e) {
    send(res, { code: 200, data: { city: CITY, weather: [{ high: '--', low: '--', date: todayStr() }] } }, 60);
  }
}

function wenan(res) {
  // 随机返回，保证前端「刷新一言」每次都能拿到不同文案（不缓存）
  const text = QUOTES[Math.floor(Math.random() * QUOTES.length)];
  send(res, { code: 200, msg: '获取成功', data: { title: TITLE, text: text + '\r' } }, 0);
}

http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (path === '/api/weather') return weather(res);
  if (path === '/api/wenan') return wenan(res);
  if (path === '/health' || path === '/') return send(res, { ok: true, city: CITY }, 0);
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ code: 404, msg: 'not found' }));
}).listen(PORT, () => console.log('kj-local-api on ' + PORT + ', city=' + CITY));
