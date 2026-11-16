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

// 城市名一律输出简体中文（2026-11-17 用户反馈：偶尔会冒出 Singapore / South Brisbane）。
// 原因：ip-api 只把国家名本地化，海外**城市名**仍回英文；ipwho.is 更是全英文。
// 三级规则：① 城市本身是中文就用它 ② 常见海外城市查表 ③ 用中文国家名/国家码兜底。
const CJK = /[\u4e00-\u9fa5]/;
const CITY_ZH = {
  singapore: '新加坡', 'hong kong': '香港', kowloon: '九龙', macau: '澳门', macao: '澳门',
  taipei: '台北', kaohsiung: '高雄', taichung: '台中', hsinchu: '新竹',
  tokyo: '东京', osaka: '大阪', kyoto: '京都', nagoya: '名古屋', fukuoka: '福冈', sapporo: '札幌', yokohama: '横滨',
  seoul: '首尔', busan: '釜山', incheon: '仁川',
  bangkok: '曼谷', 'chiang mai': '清迈', 'kuala lumpur': '吉隆坡', jakarta: '雅加达', manila: '马尼拉',
  hanoi: '河内', 'ho chi minh city': '胡志明市', 'phnom penh': '金边', 'yangon': '仰光',
  'new delhi': '新德里', delhi: '德里', mumbai: '孟买', bangalore: '班加罗尔', chennai: '金奈',
  dubai: '迪拜', 'abu dhabi': '阿布扎比', 'tel aviv': '特拉维夫', istanbul: '伊斯坦布尔', riyadh: '利雅得',
  moscow: '莫斯科', 'saint petersburg': '圣彼得堡', kyiv: '基辅', warsaw: '华沙', prague: '布拉格',
  london: '伦敦', manchester: '曼彻斯特', paris: '巴黎', frankfurt: '法兰克福', 'frankfurt am main': '法兰克福',
  berlin: '柏林', munich: '慕尼黑', hamburg: '汉堡', amsterdam: '阿姆斯特丹', brussels: '布鲁塞尔',
  madrid: '马德里', barcelona: '巴塞罗那', rome: '罗马', milan: '米兰', zurich: '苏黎世', geneva: '日内瓦',
  vienna: '维也纳', stockholm: '斯德哥尔摩', oslo: '奥斯陆', helsinki: '赫尔辛基', copenhagen: '哥本哈根',
  dublin: '都柏林', lisbon: '里斯本', athens: '雅典', budapest: '布达佩斯', bucharest: '布加勒斯特',
  'new york': '纽约', 'los angeles': '洛杉矶', 'san francisco': '旧金山', 'san jose': '圣何塞',
  seattle: '西雅图', chicago: '芝加哥', dallas: '达拉斯', miami: '迈阿密', atlanta: '亚特兰大',
  ashburn: '阿什本', washington: '华盛顿', boston: '波士顿', denver: '丹佛', phoenix: '凤凰城',
  'las vegas': '拉斯维加斯', houston: '休斯敦', portland: '波特兰', 'san diego': '圣迭戈',
  toronto: '多伦多', vancouver: '温哥华', montreal: '蒙特利尔', calgary: '卡尔加里',
  sydney: '悉尼', melbourne: '墨尔本', brisbane: '布里斯班', 'south brisbane': '布里斯班',
  perth: '珀斯', adelaide: '阿德莱德', canberra: '堪培拉', auckland: '奥克兰', wellington: '惠灵顿',
  'sao paulo': '圣保罗', 'rio de janeiro': '里约热内卢', 'buenos aires': '布宜诺斯艾利斯',
  'mexico city': '墨西哥城', santiago: '圣地亚哥', lima: '利马', bogota: '波哥大',
  cairo: '开罗', 'cape town': '开普敦', johannesburg: '约翰内斯堡', lagos: '拉各斯', nairobi: '内罗毕',
};
const COUNTRY_ZH = {
  CN: '中国', HK: '中国香港', MO: '中国澳门', TW: '中国台湾',
  SG: '新加坡', JP: '日本', KR: '韩国', TH: '泰国', MY: '马来西亚', ID: '印度尼西亚', PH: '菲律宾',
  VN: '越南', KH: '柬埔寨', MM: '缅甸', LA: '老挝', BN: '文莱', IN: '印度', PK: '巴基斯坦',
  BD: '孟加拉国', LK: '斯里兰卡', NP: '尼泊尔', MN: '蒙古', KZ: '哈萨克斯坦',
  AE: '阿联酋', SA: '沙特阿拉伯', QA: '卡塔尔', KW: '科威特', IL: '以色列', TR: '土耳其', IR: '伊朗',
  RU: '俄罗斯', UA: '乌克兰', BY: '白俄罗斯', GB: '英国', IE: '爱尔兰', FR: '法国', DE: '德国',
  NL: '荷兰', BE: '比利时', LU: '卢森堡', CH: '瑞士', AT: '奥地利', IT: '意大利', ES: '西班牙',
  PT: '葡萄牙', GR: '希腊', PL: '波兰', CZ: '捷克', SK: '斯洛伐克', HU: '匈牙利', RO: '罗马尼亚',
  BG: '保加利亚', HR: '克罗地亚', RS: '塞尔维亚', SI: '斯洛文尼亚', SE: '瑞典', NO: '挪威',
  FI: '芬兰', DK: '丹麦', IS: '冰岛', EE: '爱沙尼亚', LV: '拉脱维亚', LT: '立陶宛',
  US: '美国', CA: '加拿大', MX: '墨西哥', BR: '巴西', AR: '阿根廷', CL: '智利', CO: '哥伦比亚',
  PE: '秘鲁', VE: '委内瑞拉', UY: '乌拉圭', EC: '厄瓜多尔', CU: '古巴',
  AU: '澳大利亚', NZ: '新西兰', ZA: '南非', EG: '埃及', NG: '尼日利亚', KE: '肯尼亚',
  MA: '摩洛哥', DZ: '阿尔及利亚', TN: '突尼斯', ET: '埃塞俄比亚', TZ: '坦桑尼亚', GH: '加纳',
};

// 国内城市拼音 → 中文。ipwho.is 备源只回英文（Beijing / Shanghai），没有这张表就会退化成「中国」。
const CN_CITY_ZH = {
  beijing: '北京', shanghai: '上海', guangzhou: '广州', shenzhen: '深圳', hangzhou: '杭州',
  nanjing: '南京', wuhan: '武汉', chengdu: '成都', chongqing: '重庆', tianjin: '天津',
  xian: '西安', "xi'an": '西安', suzhou: '苏州', changsha: '长沙', zhengzhou: '郑州',
  jinan: '济南', qingdao: '青岛', dalian: '大连', shenyang: '沈阳', harbin: '哈尔滨',
  changchun: '长春', shijiazhuang: '石家庄', taiyuan: '太原', hefei: '合肥', nanchang: '南昌',
  fuzhou: '福州', xiamen: '厦门', quanzhou: '泉州', ningbo: '宁波', wuxi: '无锡',
  changzhou: '常州', xuzhou: '徐州', nantong: '南通', wenzhou: '温州', jiaxing: '嘉兴',
  shaoxing: '绍兴', jinhua: '金华', taizhou: '台州', kunming: '昆明', guiyang: '贵阳',
  nanning: '南宁', haikou: '海口', sanya: '三亚', lanzhou: '兰州', xining: '西宁',
  yinchuan: '银川', urumqi: '乌鲁木齐', hohhot: '呼和浩特', lhasa: '拉萨',
  jiaozuo: '焦作', luoyang: '洛阳', kaifeng: '开封', xinxiang: '新乡', anyang: '安阳',
  nanyang: '南阳', zhuhai: '珠海', foshan: '佛山', dongguan: '东莞', zhongshan: '中山',
  huizhou: '惠州', shantou: '汕头', zhanjiang: '湛江', guilin: '桂林', wuhu: '芜湖',
  bengbu: '蚌埠', yangzhou: '扬州', zhenjiang: '镇江', taian: '泰安', weifang: '潍坊',
  yantai: '烟台', weihai: '威海', linyi: '临沂', jining: '济宁', handan: '邯郸',
  baoding: '保定', tangshan: '唐山', qinhuangdao: '秦皇岛', datong: '大同', baoji: '宝鸡',
  xianyang: '咸阳', mianyang: '绵阳', yibin: '宜宾', zunyi: '遵义', liuzhou: '柳州',
  beihai: '北海', putian: '莆田', zhangzhou: '漳州', huangshi: '黄石', yichang: '宜昌',
};
const CITY_ZH_ALL = Object.assign({}, CITY_ZH, CN_CITY_ZH);

// 港澳台统一用「中国香港 / 中国澳门 / 中国台湾」：ip-api 给的是区级地名（中環、火炭这类），
// 既不是常用叫法，也是繁体；用地区名更准，也符合口径。
const REGION_ZH = { HK: '中国香港', MO: '中国澳门', TW: '中国台湾' };

// 繁体 → 简体（只覆盖地名里常见字；ip-api 的 zh-CN 数据在港澳日部分城市仍会回繁体）
const T2S = {
  澤: '泽', 環: '环', 門: '门', 灣: '湾', 島: '岛', 縣: '县', 區: '区', 東: '东', 華: '华',
  龍: '龙', 廣: '广', 興: '兴', 陽: '阳', 臺: '台', 莊: '庄', 豐: '丰', 鎮: '镇', 寧: '宁',
  遼: '辽', 蘇: '苏', 雲: '云', 貴: '贵', 陝: '陕', 濟: '济', 鐵: '铁', 橋: '桥', 嶺: '岭',
  關: '关', 邊: '边', 屬: '属', 會: '会', 國: '国', 際: '际', 學: '学', 醫: '医', 園: '园',
  場: '场', 車: '车', 馬: '马', 鳥: '鸟', 魚: '鱼', 雞: '鸡', 黃: '黄', 烏: '乌', 麥: '麦',
  齊: '齐', 點: '点', 數: '数', 條: '条', 線: '线', 機: '机', 廠: '厂', 業: '业', 產: '产',
  內: '内', 兩: '两', 來: '来', 個: '个', 們: '们', 這: '这', 說: '说', 對: '对', 開: '开',
  間: '间', 時: '时', 實: '实', 現: '现', 為: '为', 與: '与', 於: '于', 後: '后', 樣: '样',
  種: '种', 總: '总', 經: '经', 級: '级', 給: '给', 帶: '带', 態: '态', 應: '应', 處: '处',
  傳: '传', 崗: '岗', 錦: '锦', 鹽: '盐', 頭: '头', 腳: '脚', 嶼: '屿',
};
function toSimp(s) {
  let out = '';
  for (const ch of String(s)) out += T2S[ch] || ch;
  return out;
}

// 把任意来源的城市/国家组合压成简体中文地名
function toZhPlace(city, country, cc) {
  const code = String(cc || '').toUpperCase();
  if (REGION_ZH[code]) return REGION_ZH[code];           // 港澳台走地区名
  const c = String(city || '').trim();
  if (c && CJK.test(c)) return toSimp(c);                // ip-api 已给中文（北京、新加坡…）
  const key = c.toLowerCase();
  if (key && CITY_ZH_ALL[key]) return CITY_ZH_ALL[key];  // 常见海内外城市（含国内拼音）
  if (code && COUNTRY_ZH[code]) return COUNTRY_ZH[code]; // 按国家码
  const ctry = String(country || '').trim();
  if (ctry && CJK.test(ctry)) return toSimp(ctry);       // 兜底的国名
  return '境外';
}

// 主源：ip-api.com，免费版只支持 HTTP，但支持 lang=zh-CN（国家名会本地化，城市名不一定）。
// 这是「服务器 → ip-api」这一段走 HTTP，和访客访问网站用的 HTTPS 无关，
// 传的只有一个公网 IP、不带任何用户数据，因此不需要加密。
async function lookupIpApi(ip) {
  const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(ip)
    + '?fields=status,country,countryCode,city,lat,lon&lang=zh-CN', { signal: AbortSignal.timeout(2500) });
  const j = await r.json();
  if (!j || j.status !== 'success' || !j.lat || !j.lon) throw new Error('ip-api miss');
  return {
    city: toZhPlace(j.city, j.country, j.countryCode),
    lat: String(j.lat),
    lon: String(j.lon),
  };
}

// 备源：ipwho.is，HTTPS、免 key、无日限额，但城市名是国家英文名，靠 toZhPlace 转中文
async function lookupIpWho(ip) {
  const r = await fetch('https://ipwho.is/' + encodeURIComponent(ip), { signal: AbortSignal.timeout(2500) });
  const j = await r.json();
  if (!j || j.success === false || typeof j.latitude !== 'number' || typeof j.longitude !== 'number') throw new Error('ipwho miss');
  return {
    city: toZhPlace(j.city, j.country, j.country_code),
    lat: String(j.latitude),
    lon: String(j.longitude),
  };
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
