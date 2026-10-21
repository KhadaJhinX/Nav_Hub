// KJ云导航（Nav_Hub）运行时配置示例
// 使用方法：复制本文件为 config.js，再按私有交付渠道提供的值填写。
// 注意：config.js 已被 .gitignore 排除，严禁提交含真实密码/密钥的配置。
module.exports = {
	host: 'localhost',                    // 数据库地址（容器部署时为 MySQL 服务名，如 kj-mysql）
	port: 3306,                           // 数据库端口
	user: 'your_db_user',                 // 数据库用户名
	password: 'your_db_password',         // 数据库密码（部署时填写）
	database: 'your_db_name',             // 数据库名
	webPort: '3001',                      // 应用监听端口
	secretKey: 'change_me_to_a_random_string', // 加密字符串（必须修改为随机英文/数字）
	cookieName: 'xf_token',               // 登录 Cookie 名称
	charset: 'utf8mb4',                   // 数据库字符集
	isTheDB: true,                        // 是否连接数据库
	isTest: false                         // 是否为演示站
}
