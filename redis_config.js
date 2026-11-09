module.exports = {
	/** 
	 * 注意:
	 * 一定要先去宝塔下载redis才能把下面的isON参数设置为true
	 */
	// 是否连接redis
	isON: false,
	// redis 服务器地址
	host: 'localhost',
	// redis 端口(默认6379)
	port: 6379,
	// redis 密码(默认是没有密码的)
	password: '',
	// 连接池数量 (1-15之间选择)
	poolSize: 5,
	// redis 数据库索引 (默认0)
	database: 0,
	// socket 配置
	socket: {
		// 重试策略
		reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
		// 延长连接超时(毫秒)
		connectTimeout: 5000,
		// 心跳检测(毫秒)
		keepAlive: 300000
	}
}