/**
 * authMiddleWare —— 本地授权（已解除远端卡密校验）
 *
 * 原实现：每次请求都拿 xf_config 里的 km/key/domain/qq 去
 * https://auth.nitai5pro.xfabe.com/api/verification 换取 userskey，
 * 并把 sha256(domain+key+今日日期) 写入 repeatKey，跨天必定重新校验；
 * 远端不可达 / 域名不匹配就直接 render('auth') 或返回 190。
 *
 * 现在：仅从 xf_config 读取站点配置并挂到 req.configData / req.apiConfigData，
 * 不再发起任何外网请求，也不再校验 repeatKey，因此站点永久处于「已授权」状态。
 */
const path = require('path');
const rootPath = require(path.join(__dirname, '../rootPath'));
const db = require(rootPath('/db/db'));
const { c_json, currentTime, checkDomainOrIP, isValidQQ } = require(rootPath('/utils/functions'));
const { configTable: { updateConfig }, tableName: { configTable } } = require(rootPath('/db/sql'));

const CONFIG_CACHE_MS = 60 * 1000;
let cacheData = null;
let cacheAt = 0;

const getHost = (req) =>
  (req.get('host') && req.get('host').split(':')[0]) ||
  (req.headers['x-forwarded-host'] && req.headers['x-forwarded-host'].split(':')[0]) ||
  (req.headers.host && req.headers.host.split(':')[0]) ||
  '';

const today = () => {
  const { year, month, day } = currentTime();
  return `${year}-${month}-${day}`;
};

/** 读取 xf_config 并转成 { siteFields: xf_values } 的扁平对象 */
async function readConfig(force) {
  const now = Date.now();
  if (!force && cacheData && now - cacheAt < CONFIG_CACHE_MS) return cacheData;
  const { data } = await db.selectAll(configTable);
  cacheData = data.reduce((acc, row) => {
    acc[row.siteFields] = row.xf_values;
    return acc;
  }, {});
  cacheAt = now;
  return cacheData;
}

/** 首页渲染需要的字段 */
function pickSiteFields(cfg) {
  return {
    title: cfg.title,
    keywords: cfg.keywords,
    description: cfg.description,
    author: cfg.author,
    icon: cfg.icon,
    isOn: cfg.isOn,
    domain: cfg.domain,
    profile: cfg.profile,
  };
}

/** 授权页提交入口：本地直接判定通过，不再请求远端 */
async function checkKey(req, res, next) {
  const { domain, km, qq, key } = req.body || {};

  if (!domain || !km || !qq) {
    return c_json(res, 400, '如果是第一次验证，除了秘钥选项框，其他都不能为空!');
  }
  if (!isValidQQ(qq)) {
    return c_json(res, 400, '请输入正确的QQ号');
  }
  if (!checkDomainOrIP(domain)) {
    return c_json(res, 400, '请输入正确的域名或者ip');
  }
  const host = getHost(req);
  if (host && domain !== host) {
    return c_json(res, 400, '授权失败');
  }

  // 本地放行：写入一份自洽的 repeatKey，保证后台/接口读到的是「已授权」
  const userskey = key || `local-${Buffer.from(`${domain}:${km}`).toString('hex').slice(0, 32)}`;
  req.checkKeyInfo = {
    domain,
    km,
    qq,
    key: userskey,
    repeatKey: require('sha256')(`${domain}${userskey}${today()}`),
  };
  cacheData = null;
  cacheAt = 0;
  return next();
}

/** 前台页面守卫：只负责加载配置 */
async function secondaryCheck(req, res, next) {
  try {
    const cfg = await readConfig(true);
    if (!Object.keys(cfg).length) {
      return res.status(500).type('text/plain; charset=utf-8').send('站点配置缺失: xf_config 表为空');
    }
    req.configData = pickSiteFields(cfg);
    req.checkKeyInfo = {
      domain: cfg.domain,
      km: cfg.km,
      qq: cfg.qq,
      key: cfg.key,
      repeatKey: cfg.repeatKey,
    };
    return next();
  } catch (err) {
    console.error('[auth] 读取站点配置失败:', err);
    return c_json(res, 500, '服务器发生错误, 请稍后再试');
  }
}

/** 接口守卫：只负责加载配置 */
async function apiSecondaryCheck(req, res, next) {
  try {
    const cfg = await readConfig(false);
    if (!Object.keys(cfg).length) {
      return c_json(res, 400, 'xf_config表不得为空');
    }
    req.apiConfigData = pickSiteFields(cfg);
    return next();
  } catch (err) {
    console.error('[auth] 读取站点配置失败:', err);
    return c_json(res, 500, '服务器发生错误, 请稍后再试');
  }
}

module.exports = { checkKey, secondaryCheck, apiSecondaryCheck };
