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
// 本地兜底文案池：100 条，六类混装（general 通用 / soup 鸡汤 / dog 舔狗 / emo Emo / netease 热评 / classic 名言）。
// 远程接口全挂或某个分类没有远程版本时，按分类 tag 从这个池子里取；取不到就全池随机。
// 2026-11-20 按用户要求重写：不再按分类各开一个池，统一 100 条、各类都有。
const LOCAL_QUOTES = [
  { c: 'general', t: '你只管努力，剩下的交给时间。' },
  { c: 'general', t: '把每一件小事做好，就是不简单。' },
  { c: 'general', t: '慢慢来，比较快。' },
  { c: 'general', t: '人生没有彩排，只有现场直播。' },
  { c: 'general', t: '不驰于空想，不骛于虚声。' },
  { c: 'general', t: '与其感慨路难行，不如马上出发。' },
  { c: 'general', t: '世界很大，先把自己的小世界过好。' },
  { c: 'general', t: '把时间花在值得的人和事上。' },
  { c: 'general', t: '认真生活，就能找到生活藏起来的糖果。' },
  { c: 'general', t: '心有猛虎，细嗅蔷薇。' },
  { c: 'general', t: '保持热爱，奔赴山海。' },
  { c: 'general', t: '所有的坚持，终将美好。' },
  { c: 'general', t: '愿你走出半生，归来仍是少年。' },
  { c: 'general', t: '星光不问赶路人，时光不负有心人。' },
  { c: 'general', t: '别急，一切都在来的路上。' },
  { c: 'general', t: '心里有光，哪里都是远方。' },
  { c: 'general', t: '温柔半两，从容一生。' },
  { c: 'general', t: '生活原本沉闷，但跑起来就有风。' },
  { c: 'general', t: '未来可期，人间值得。' },
  { c: 'general', t: '好事正在路上，别错过。' },
  { c: 'soup', t: '你的善良，必须带点锋芒。' },
  { c: 'soup', t: '生活明朗，万物可爱。' },
  { c: 'soup', t: '熬过无人问津的日子，才有诗和远方。' },
  { c: 'soup', t: '走出舒适区，才能遇见更好的自己。' },
  { c: 'soup', t: '温柔地生活，坚定地热爱。' },
  { c: 'soup', t: '每天都是限量版，请好好珍惜。' },
  { c: 'soup', t: '知足常乐，随遇而安。' },
  { c: 'soup', t: '做自己的太阳，无需凭借谁的光。' },
  { c: 'soup', t: '心存美好，岁月便会温柔以待。' },
  { c: 'soup', t: '再小的努力，乘以365都很明显。' },
  { c: 'soup', t: '自律是最高级的自由。' },
  { c: 'soup', t: '与其临渊羡鱼，不如退而结网。' },
  { c: 'soup', t: '每一个不曾起舞的日子，都是对生命的辜负。' },
  { c: 'soup', t: '慢慢变好，才是给自己最好的礼物。' },
  { c: 'soup', t: '把日子过成诗，简单而精致。' },
  { c: 'soup', t: '善待自己，才是终身浪漫的开始。' },
  { c: 'soup', t: '把期望降低，把依赖变少，你会过得很好。' },
  { c: 'soup', t: '好好生活，慢慢相遇。' },
  { c: 'dog', t: '她说困了，我说晚安，然后我熬到凌晨看她王者在线。' },
  { c: 'dog', t: '她说「你人真好」，我知道这句话的意思是「但我们不可能」。' },
  { c: 'dog', t: '她换了新头像，我放大了看了十分钟，想知道是谁拍的。' },
  { c: 'dog', t: '我把她的备注改成「全世界」，她说肉麻。' },
  { c: 'dog', t: '她说想吃炸鸡，我冒着大雨去买，到她楼下她说已经吃饱了。' },
  { c: 'dog', t: '我约她看电影，她说要陪妈妈，后来我看到她和别人在电影院。' },
  { c: 'dog', t: '我说想见她，她说「下次一定」，我信了三年。' },
  { c: 'dog', t: '她给我发了语音，我听了五十遍，其实只有「嗯嗯」两个字。' },
  { c: 'dog', t: '我每天的第一个消息都是给她，她每天的第一条朋友圈都不是回我。' },
  { c: 'dog', t: '我送她花，她说花粉过敏，后来我看到她捧着别人的玫瑰。' },
  { c: 'dog', t: '她问我是不是喜欢她，我说是，她说「我们适合做朋友」。' },
  { c: 'dog', t: '我删了她的聊天框，五分钟后又加回来，因为怕错过她回消息。' },
  { c: 'dog', t: '她说她喜欢猫，我研究养猫攻略，结果她对猫毛过敏。' },
  { c: 'dog', t: '她说她今天很累，我陪她聊到三点，她说困了先撤。' },
  { c: 'dog', t: '我把工资存起来给她买礼物，她说她喜欢上了别人。' },
  { c: 'emo', t: '我好像在等一个不会来的人。' },
  { c: 'emo', t: '我学会了不动声色，也学会了不再期待。' },
  { c: 'emo', t: '我在人群里笑得很大声，回家后一句话都不想说。' },
  { c: 'emo', t: '你的冷漠，是我学会识趣的最好老师。' },
  { c: 'emo', t: '我们之间，隔着一条永远不会亮起的「正在输入」。' },
  { c: 'emo', t: '我把喜欢藏进了每一次「好的」里。' },
  { c: 'emo', t: '深夜的词不达意，都是白天的欲言又止。' },
  { c: 'emo', t: '我假装很好，只是不想让你看到我的不好。' },
  { c: 'emo', t: '你走之后，我学会了和自己吃饭。' },
  { c: 'emo', t: '我以为熬过冬天，春天就会来，其实只是更长的冬天。' },
  { c: 'emo', t: '我把自己活成了你最陌生的样子。' },
  { c: 'emo', t: '我在等你说再见，才敢真正离开。' },
  { c: 'emo', t: '我懂了很多道理，却还是过不好这一夜。' },
  { c: 'emo', t: '晚安，是对今天最后的认输。' },
  { c: 'emo', t: '我把温柔都给了不懂珍惜的人。' },
  { c: 'netease', t: '不努力就只能听到别人的好消息。' },
  { c: 'netease', t: '有些人适合怀念，不适合相见。' },
  { c: 'netease', t: '我这么努力，只是想离你近一点。' },
  { c: 'netease', t: '最怕在某个年纪，突然听懂一首歌。' },
  { c: 'netease', t: '你走以后，我学会了报喜不报忧。' },
  { c: 'netease', t: '我们的故事，卡在了副歌之前。' },
  { c: 'netease', t: '我怀念的不是你，是那个不顾一切的自己。' },
  { c: 'netease', t: '有时候，一首歌就听完了一段青春。' },
  { c: 'netease', t: '越长大越发现，快乐是要自己给的。' },
  { c: 'netease', t: '成年人的世界，连告别都是悄无声息的。' },
  { c: 'netease', t: '我在评论区哭，因为歌里唱的是我的故事。' },
  { c: 'netease', t: '你过得不好，我会心疼；你过得好了，我又会心酸。' },
  { c: 'netease', t: '喜欢是放肆，爱是克制。' },
  { c: 'netease', t: '我们都曾奋不顾身，后来都学会了全身而退。' },
  { c: 'netease', t: '我从你的全世界路过，却不敢说一句喜欢你。' },
  { c: 'classic', t: '世上无难事，只怕有心人。' },
  { c: 'classic', t: '千里之行，始于足下。' },
  { c: 'classic', t: '不积跬步，无以至千里。' },
  { c: 'classic', t: '水滴石穿，绳锯木断。' },
  { c: 'classic', t: '宝剑锋从磨砺出，梅花香自苦寒来。' },
  { c: 'classic', t: '少壮不努力，老大徒伤悲。' },
  { c: 'classic', t: '书山有路勤为径，学海无涯苦作舟。' },
  { c: 'classic', t: '读万卷书，行万里路。' },
  { c: 'classic', t: '腹有诗书气自华。' },
  { c: 'classic', t: '温故而知新。' },
  { c: 'classic', t: '三人行，必有我师焉。' },
  { c: 'classic', t: '知之为知之，不知为不知。' },
  { c: 'classic', t: '敏而好学，不耻下问。' },
  { c: 'classic', t: '静以修身，俭以养德。' },
  { c: 'classic', t: '淡泊明志，宁静致远。' },
  { c: 'classic', t: '不忘初心，方得始终。' },
  { c: 'classic', t: '行稳致远。' },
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

// 地名一律输出简体中文（2026-11-17 用户反馈：偶尔会冒出 Singapore / South Brisbane）。
// 原因：ip-api 只把国家名本地化，海外城市名仍回英文；ipwho.is 更是全英文。
// 规则见下方 toZhPlace：中国到市、港澳台到地区、其余到国家。
const CJK = /[\u4e00-\u9fa5]/;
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
// ip-api 对国内部分 IP 会回区/县级地名（海淀、浦东），这里并回所属城市
const CN_DISTRICT_ZH = {
  海淀: '北京', 朝阳: '北京', 东城: '北京', 西城: '北京', 丰台: '北京', 通州: '北京',
  昌平: '北京', 大兴: '北京', 顺义: '北京',
  浦东: '上海', 徐汇: '上海', 静安: '上海', 黄浦: '上海', 长宁: '上海', 闵行: '上海',
  天河: '广州', 海珠: '广州', 越秀: '广州', 番禺: '广州', 白云: '广州',
  南山: '深圳', 福田: '深圳', 罗湖: '深圳', 宝安: '深圳', 龙岗: '深圳',
  西湖: '杭州', 滨江: '杭州', 拱墅: '杭州',
  鼓楼: '南京', 玄武: '南京', 建邺: '南京',
  江汉: '武汉', 武昌: '武汉', 洪山: '武汉',
  锦江: '成都', 武侯: '成都', 高新: '成都',
  渝中: '重庆', 江北: '重庆',
};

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

// 地名显示规则（2026-11-17 用户定）：
//   · 中国大陆 IP → 具体到市（北京 / 焦作）
//   · 港澳台     → 中国香港 / 中国澳门 / 中国台湾
//   · 其他国家   → 只显示国家名（日本 / 新加坡 / 美国），不再显示东京都、阿什本这类城市
function toZhPlace(city, country, cc) {
  const code = String(cc || '').toUpperCase();
  const c = String(city || '').trim();
  if (code === 'CN' || (!code && c && CJK.test(c))) {
    if (c && CN_DISTRICT_ZH[c]) return CN_DISTRICT_ZH[c];
    if (c && CJK.test(c)) return toSimp(c);
    const pinyin = CN_CITY_ZH[c.toLowerCase()];
    if (pinyin) return pinyin;
    return '中国';
  }
  if (REGION_ZH[code]) return REGION_ZH[code];
  if (COUNTRY_ZH[code]) return COUNTRY_ZH[code];
  const ctry = String(country || '').trim();
  if (ctry && CJK.test(ctry)) return toSimp(ctry);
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

// ---------------- 一言 / 随机文案 ----------------
// 2026-11-20 修：后台「随机文案」六个选项此前完全没生效 —— /api/wenan 不读 textName，
// 不管选哪一项都返回同一条 hitokoto，看起来就像「选择失效」。
// 现在按选项分派：能对上 hitokoto 分类的走该分类，对不上的用本地分池；
// 三路兜底顺序不变：hitokoto → api.xygeng.cn → 本地文案池。
// hitokoto 分类：a 动画 b 漫画 c 游戏 d 文学 e 原创 f 来自网络 g 其他 h 影视 i 诗词 j 网易云 k 哲学 l 抖机灵




// 选项 → 数据源。hk 为空串表示 hitokoto 不限分类；remote=false 表示两个远程接口都没有对应分类，直接用本地池。
// tag 决定本地兜底从哪个分类里取（池子仍是同一个 100 条混装池）。
// 后台下拉框的选项值就是这几个中文串（views/admin/config.html:176-181），前端按原样拼进 textName。
const WENAN_CATS = {
  '一言语录': { hk: '',  tag: 'general', remote: true  },
  '心灵鸡汤': { hk: '',  tag: 'soup',    remote: false },
  '舔狗日记': { hk: '',  tag: 'dog',     remote: false },
  'Emo文案':  { hk: '',  tag: 'emo',     remote: false },
  '网易热评': { hk: 'j', tag: 'netease', remote: true  },
  '经典名言': { hk: 'i', tag: 'classic', remote: true  },
};
const WENAN_DEFAULT = '一言语录';

function pickCat(name) {
  const key = String(name || '').trim();
  return WENAN_CATS[key] ? key : WENAN_DEFAULT;
}

function localWenan(cat) {
  const c = WENAN_CATS[cat] || WENAN_CATS[WENAN_DEFAULT];
  const sub = LOCAL_QUOTES.filter(function (x) { return x.c === c.tag; });
  const pool = sub.length ? sub : LOCAL_QUOTES;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { title: cat, text: pick.t, from: '' };
}

// hitokoto：返回 { hitokoto, from, from_who }；任何一步不对就抛，由调用方兜底
async function fetchHitokoto(cat) {
  const c = WENAN_CATS[cat] || WENAN_CATS[WENAN_DEFAULT];
  const url = c.hk ? HITOKOTO + '&c=' + encodeURIComponent(c.hk) : HITOKOTO;
  const r = await fetch(url, {
    signal: AbortSignal.timeout(4000),
    headers: { 'User-Agent': 'kj-nav/1.0 (+https://kj38.xyz)' },
  });
  if (!r.ok) throw new Error('hitokoto http ' + r.status);
  const j = await r.json();
  const text = j && typeof j.hitokoto === 'string' ? j.hitokoto.trim() : '';
  if (!text) throw new Error('hitokoto empty');
  return { title: cat, text: text, from: String(j.from || '').trim() };
}

// 备用一言接口：api.xygeng.cn，与 hitokoto 完全不同的源，返回 { code, data: { content, origin, name } }。
async function fetchXgYiyan(cat) {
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
  return { title: cat, text: text, from: from };
}

// 先主源后备源：hitokoto 优先（0.8s 独占窗口），超时才让 xygeng 并行上
async function fetchWenan(cat) {
  const c = WENAN_CATS[cat] || WENAN_CATS[WENAN_DEFAULT];
  if (!c.remote) return localWenan(cat);
  return await withHeadStart(() => fetchHitokoto(cat), () => fetchXgYiyan(cat), 800);
}

async function wenan(req, res) {
  let cat = WENAN_DEFAULT;
  try {
    const u = new URL(req.url || '/', 'http://local');
    cat = pickCat(u.searchParams.get('textName'));
  } catch (e) { /* 参数解析失败就用默认分类 */ }

  let d = null;
  try {
    d = await fetchWenan(cat);
  } catch (e) {
    d = null;
  }
  if (!d) d = localWenan(cat);
  // text 尾部保留 \r：前端按原接口格式处理，去掉会少一个换行
  send(res, { code: 200, msg: '获取成功', data: { title: d.title, text: d.text + '\r', from: d.from } }, 0);
}

http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (path === '/api/weather') return weather(req, res);
  if (path === '/api/wenan') return wenan(req, res);
  if (path === '/health' || path === '/') return send(res, { ok: true, city: DEF_CITY }, 0);
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ code: 404, msg: 'not found' }));
}).listen(PORT, () => console.log('kj-local-api on ' + PORT + ', default city=' + DEF_CITY));
