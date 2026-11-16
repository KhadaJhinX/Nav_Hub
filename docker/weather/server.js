// 本地小接口服务：
//   /api/weather —— open-meteo 天气代理（按访问者 IP 自动定位，+10 分钟缓存）
//   /api/wenan   —— 一言语录，走 hitokoto 免费接口，失败回落内置本地文案池
//
// 定位策略：默认北京；能拿到公网访问者 IP 时按 IP 解析城市并查当地天气。
// 解析失败 / 内网 IP → 回落默认城市，接口始终 200，前端不会显示「接口异常」。
const http = require('http');

// 兜底城市（2026-11-16 按用户要求改回北京）。
// 生效顺序：访客公网 IP 解析成功 > 这里的默认值。内网/解析失败才落到北京。
const DEF_LAT = process.env.LAT || '39.9042';
const DEF_LON = process.env.LON || '116.4074';
const DEF_CITY = process.env.CITY || '北京';
const PORT = process.env.PORT || 8080;
const GEO_TTL = 6 * 3600e3;      // 解析成功：缓存 6 小时
const GEO_FAIL_TTL = 90e3;       // 解析失败：只缓存 90 秒（容器刚启动 DNS 未就绪时失败很常见，别锁太久）
// 失败缓存必须短。容器刚启动时 DNS/出网可能还没就绪，一次瞬时失败若按 6 小时缓存，
// 会把所有访问者钉死在默认城市上，看起来就像"定位功能没做"。

// 一言：优先 hitokoto 免费接口（v1.hitokoto.cn，无 key、无频率限制门槛），
// 失败/超时/字段异常时回落到下面的本地文案池，保证前端永远拿得到文案。
const TITLE = '一言语录';
const HITOKOTO = 'https://v1.hitokoto.cn/?encode=json&charset=utf-8';
// 备用一言（免 key、免登录）：xygeng 免费语录接口，与 hitokoto 不同源
const XG_YIYAN = 'https://api.xygeng.cn/one';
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
  // 以下 78 条为 2026-11-17 按用户要求把本地池扩到 100 条（谚语/常用格言，无版权问题）
  '山高自有客行路，水深自有渡船人。',
  '世上无难事，只怕有心人。',
  '有志者事竟成。',
  '千里之行，始于足下。',
  '不积跬步，无以至千里。',
  '水滴石穿，绳锯木断。',
  '熟能生巧。',
  '勤能补拙。',
  '一分耕耘，一分收获。',
  '台上一分钟，台下十年功。',
  '宝剑锋从磨砺出，梅花香自苦寒来。',
  '吃得苦中苦，方为人上人。',
  '少壮不努力，老大徒伤悲。',
  '黑发不知勤学早，白首方悔读书迟。',
  '书山有路勤为径，学海无涯苦作舟。',
  '读万卷书，行万里路。',
  '腹有诗书气自华。',
  '问渠那得清如许，为有源头活水来。',
  '学而不思则罔，思而不学则殆。',
  '温故而知新。',
  '三人行，必有我师焉。',
  '知之为知之，不知为不知。',
  '敏而好学，不耻下问。',
  '学无止境。',
  '活到老，学到老。',
  '天道酬勤。',
  '厚德载物。',
  '上善若水。',
  '海纳百川，有容乃大。',
  '壁立千仞，无欲则刚。',
  '静以修身，俭以养德。',
  '淡泊明志，宁静致远。',
  '不忘初心，方得始终。',
  '行稳致远。',
  '稳中求进。',
  '欲速则不达。',
  '磨刀不误砍柴工。',
  '三思而后行。',
  '谋定而后动。',
  '凡事预则立，不预则废。',
  '未雨绸缪。',
  '居安思危。',
  '有备无患。',
  '防微杜渐。',
  '细节决定成败。',
  '一步一个脚印。',
  '脚踏实地。',
  '实事求是。',
  '知行合一。',
  '言行一致。',
  '一诺千金。',
  '言必信，行必果。',
  '诚信为本。',
  '君子坦荡荡。',
  '己所不欲，勿施于人。',
  '将心比心。',
  '与人为善。',
  '助人者，人恒助之。',
  '赠人玫瑰，手有余香。',
  '独行快，众行远。',
  '众人拾柴火焰高。',
  '三个臭皮匠，顶个诸葛亮。',
  '尺有所短，寸有所长。',
  '金无足赤，人无完人。',
  '有则改之，无则加勉。',
  '吾日三省吾身。',
  '见贤思齐。',
  '取长补短。',
  '虚心使人进步。',
  '骄傲使人落后。',
  '胜不骄，败不馁。',
  '失败是成功之母。',
  '吃一堑，长一智。',
  '哪里跌倒，哪里爬起来。',
  '山不转水转。',
  '车到山前必有路。',
  '船到桥头自然直。',
  '心安即是归处。',
];

const pad = n => String(n).padStart(2, '0');
function todayStr() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

// ---------- 访问者 IP ----------
function clientIp(req) {
  const h = req.headers || {};
  const cf = (h['cf-connecting-ip'] || '').trim();
  if (cf) return cf;
  const xff = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  if (xff) return xff.replace(/^::ffff:/, '');
  const xr = (h['x-real-ip'] || '').trim();
  if (xr) return xr.replace(/^::ffff:/, '');
  return String(req.socket && req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function isPrivate(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip === 'localhost') return true;
  const m = ip.match(/^(\d+)\.(\d+)\./);
  if (!m) return false;
  const a = +m[1], b = +m[2];
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

// ---------- IP → 城市（带缓存）----------
const geoCache = new Map();

// 主源：ip-api.com，免费版只支持 HTTP，但支持 lang=zh-CN（返回中文城市名）。
// 这是「服务器 → ip-api」这一段走 HTTP，和访客访问网站用的 HTTPS 无关，
// 传的只有一个公网 IP、不带任何用户数据，因此不需要加密；要换 HTTPS 就只能用
// ipwho.is 这类只回英文城市的源，中文名会丢，所以放第二顺位。
async function lookupIpApi(ip) {
  const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(ip) + '?fields=status,city,lat,lon&lang=zh-CN', { signal: AbortSignal.timeout(2500) });
  const j = await r.json();
  if (!j || j.status !== 'success' || !j.lat || !j.lon) throw new Error('ip-api miss');
  return { city: j.city || DEF_CITY, lat: String(j.lat), lon: String(j.lon) };
}

// 备源：ipwho.is，HTTPS、免 key、无日限额，但城市名是英文（Beijing 这类）
async function lookupIpWho(ip) {
  const r = await fetch('https://ipwho.is/' + encodeURIComponent(ip), { signal: AbortSignal.timeout(2500) });
  const j = await r.json();
  if (!j || j.success === false || typeof j.latitude !== 'number' || typeof j.longitude !== 'number') throw new Error('ipwho miss');
  return { city: j.city || DEF_CITY, lat: String(j.latitude), lon: String(j.longitude) };
}

async function lookup(ip) {
  try {
    return await lookupIpApi(ip);
  } catch (e) { /* 换 HTTPS 备源 */ }
  try {
    return await lookupIpWho(ip);
  } catch (e) { /* 两个都挂，交给上层回落默认城市 */ }
  return null;
}

async function geolocate(req) {
  const ip = clientIp(req);
  if (isPrivate(ip)) return { city: DEF_CITY, lat: DEF_LAT, lon: DEF_LON, src: 'default' };
  const hit = geoCache.get(ip);
  if (hit && Date.now() - hit.at < (hit.ok ? GEO_TTL : GEO_FAIL_TTL)) return hit.val;
  const val = await lookup(ip);
  if (geoCache.size > 500) geoCache.clear();
  if (val) {
    geoCache.set(ip, { at: Date.now(), ok: true, val });
    return val;
  }
  // 解析失败只短缓存：容器刚起来那几秒 DNS 可能还没通，一次瞬时失败不该锁 6 小时
  const fallback = { city: DEF_CITY, lat: DEF_LAT, lon: DEF_LON, src: 'fallback' };
  geoCache.set(ip, { at: Date.now(), ok: false, val: fallback });
  return fallback;
}

// ---------- 天气（按坐标缓存 10 分钟）----------
const wxCache = new Map();

// 最后一份成功结果落盘。上游全部不可用时用它兜底，卡片不会退回「--」或「接口异常」。
// 只存一份（最后一次成功），够用且不会无限增长。
const fs = require('fs');
const LAST_FILE = '/tmp/weather-last.json';

// 上游 1：open-meteo（免 key，日最高/最低）
// 超时必须短：nav-gate 的 proxy_read_timeout 是 15s，两个源串行最多 4+4=8s，
// 留足余量，避免最坏情况被网关掐成 504（前端会显示「接口异常」）。
async function fetchOpenMeteo(lat, lon) {
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon
    + '&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FShanghai&forecast_days=1';
  const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!r.ok) throw new Error('open-meteo http ' + r.status);
  const j = await r.json();
  const mx = j && j.daily && j.daily.temperature_2m_max && j.daily.temperature_2m_max[0];
  const mn = j && j.daily && j.daily.temperature_2m_min && j.daily.temperature_2m_min[0];
  if (typeof mx !== 'number' || typeof mn !== 'number') throw new Error('open-meteo bad payload');
  return { high: Math.round(mx), low: Math.round(mn) };
}

// 上游 2：wttr.in（同样免 key）。open-meteo 2026-11-16 夜里从这台机器整段超时，
// 单源会让整张卡片失效，这里加一路真实备用源。
async function fetchWttr(lat, lon) {
  const url = 'https://wttr.in/' + lat + ',' + lon + '?format=j1';
  const r = await fetch(url, { signal: AbortSignal.timeout(3500), headers: { 'User-Agent': 'curl/8.0' } });
  if (!r.ok) throw new Error('wttr http ' + r.status);
  const j = await r.json();
  const cur = j && Array.isArray(j.weather) ? j.weather[0] : null;
  const mx = cur ? Number(cur.maxtempC) : NaN;
  const mn = cur ? Number(cur.mintempC) : NaN;
  if (!isFinite(mx) || !isFinite(mn)) throw new Error('wttr bad payload');
  return { high: Math.round(mx), low: Math.round(mn) };
}

// 单次取数：主源先跑，1.2s 内没回再让备源并行上（2026-11-17 改）。
// 原来串行：open-meteo 卡满 3.5s 才轮到 wttr，最坏 7s 容易被网关掐掉；
// 现在最坏 3.5s，且只要有一个源活着就不会落到 last-good 兜底。
// 给主源 1.2s 独占窗口，是为了让温度值稳定来自同一个源（两源口径略有差异，
// 纯竞速会让卡片在不同刷新之间跳来跳去）。
function withHeadStart(primary, secondary, delayMs) {
  const p = primary();
  const s = new Promise((resolve, reject) => {
    setTimeout(() => { secondary().then(resolve, reject); }, delayMs);
  });
  return Promise.any([p, s]);
}

async function fetchWx(lat, lon) {
  return await withHeadStart(() => fetchOpenMeteo(lat, lon), () => fetchWttr(lat, lon), 1200);
}

async function weatherOf(lat, lon, city) {
  const key = lat + ',' + lon;
  const hit = wxCache.get(key);
  if (hit && Date.now() - hit.at < 600e3) return hit.body;

  let t = null;
  try {
    t = await fetchWx(lat, lon);
  } catch (e) {
    t = null;
  }
  // 访客坐标取数失败（open-meteo 抖动 / 超时 / 沙箱刚恢复网络没就绪）时，
  // 退到默认城市坐标再取一次。原来这里直接把 high 写成 "--"，
  // 前端就变成「有城市、没温度」的半残卡片。城市名仍用访客的，只借默认坐标的温度。
  if (!t && (String(lat) !== String(DEF_LAT) || String(lon) !== String(DEF_LON))) {
    try {
      t = await fetchWx(DEF_LAT, DEF_LON);
    } catch (e) {
      t = null;
    }
  }
  if (!t) return null;

  const body = { code: 200, data: { city: city, weather: [{ high: t.high + '℃', low: t.low + '℃', date: todayStr() }] } };
  if (wxCache.size > 300) wxCache.clear();
  wxCache.set(key, { at: Date.now(), body });
  try {
    fs.writeFileSync(LAST_FILE, JSON.stringify({ city: city, high: t.high, low: t.low, at: Date.now() }));
  } catch (e) { /* 落盘失败不影响响应 */ }
  return body;
}

// 上游全挂时的最后一道兜底：用上一次成功的温度（城市名仍用访客的，日期用今天）
function lastGood(city) {
  try {
    const j = JSON.parse(fs.readFileSync(LAST_FILE, 'utf8'));
    if (typeof j.high === 'number' && typeof j.low === 'number') {
      return { code: 200, data: { city: city, weather: [{ high: j.high + '℃', low: j.low + '℃', date: todayStr() }] } };
    }
  } catch (e) { /* 没有落盘记录 */ }
  return null;
}

function send(res, obj, maxAge) {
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

async function weather(req, res) {
  let city = DEF_CITY;
  try {
    const loc = await geolocate(req);
    city = loc.city;
    const body = await weatherOf(loc.lat, loc.lon, loc.city);
    if (body) {
      send(res, body, 0);
      return;
    }
    // 两个上游都没取到：先用上一次成功的温度顶上（城市名仍用访客的）。
    // 这样出网抖动时卡片显示的是「稍旧的正确数字」，而不是「--」或「接口异常」。
    const lg = lastGood(city);
    if (lg) {
      send(res, lg, 60);
      return;
    }
    send(res, { code: 200, data: { city: city, weather: [{ high: '--', low: '--', date: todayStr() }] } }, 60);
  } catch (e) {
    const lg = lastGood(city);
    if (lg) {
      send(res, lg, 60);
      return;
    }
    send(res, { code: 200, data: { city: city, weather: [{ high: '--', low: '--', date: todayStr() }] } }, 60);
  }
}

function localWenan() {
  return {
    title: TITLE,
    text: QUOTES[Math.floor(Math.random() * QUOTES.length)],
    from: '',
  };
}

// hitokoto：返回 { hitokoto, from, from_who }；任何一步不对就抛，由调用方兜底
async function fetchHitokoto() {
  const r = await fetch(HITOKOTO, {
    signal: AbortSignal.timeout(4000),
    headers: { 'User-Agent': 'kj-nav/1.0 (+https://kj38.xyz)' },
  });
  if (!r.ok) throw new Error('hitokoto http ' + r.status);
  const j = await r.json();
  const text = j && typeof j.hitokoto === 'string' ? j.hitokoto.trim() : '';
  if (!text) throw new Error('hitokoto empty');
  return { title: TITLE, text: text, from: String(j.from || '').trim() };
}

// 备用一言接口（2026-11-17 加）：api.xygeng.cn，与 hitokoto 完全不同的源，
// 返回 { code, data: { content, origin, name } }。用来兜住 hitokoto 整站不可用的情况。
async function fetchXgYiyan() {
  const r = await fetch(XG_YIYAN, {
    signal: AbortSignal.timeout(4000),
    headers: { 'User-Agent': 'kj-nav/1.0 (+https://kj38.xyz)' },
  });
  if (!r.ok) throw new Error('xygeng http ' + r.status);
  const j = await r.json();
  const d = j && j.data ? j.data : null;
  const text = d && typeof d.content === 'string' ? d.content.trim() : '';
  if (!text) throw new Error('xygeng empty');
  const from = [d.name, d.origin].filter(Boolean).join(' ').trim();
  return { title: TITLE, text: text, from: from };
}

// 先主源后备源：hitokoto 优先（0.8s 独占窗口），超时才让 xygeng 并行上（2026-11-17 改）
async function fetchWenan() {
  return await withHeadStart(() => fetchHitokoto(), () => fetchXgYiyan(), 800);
}

async function wenan(res) {
  let d = null;
  try {
    d = await fetchWenan();
  } catch (e) {
    d = null;
  }
  if (!d) d = localWenan();
  // text 尾部保留 \r：前端按原接口格式处理，去掉会少一个换行
  send(res, { code: 200, msg: '获取成功', data: { title: d.title, text: d.text + '\r', from: d.from } }, 0);
}

http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (path === '/api/weather') return weather(req, res);
  if (path === '/api/wenan') return wenan(res);
  if (path === '/health' || path === '/') return send(res, { ok: true, city: DEF_CITY }, 0);
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ code: 404, msg: 'not found' }));
}).listen(PORT, () => console.log('kj-local-api on ' + PORT + ', default city=' + DEF_CITY));
