# KJ云导航（Nav_Hub）

KJ云导航是一个面向个人 / 小团队的导航聚合站：首页按分类展示站点、支持搜索与主题切换，
后台提供站点、分类、用户、站点配置等管理能力，并集成 xf-MusicPlayer 悬浮音乐播放器。
服务端基于 **Node.js + Express + MySQL**，视图层使用 EJS，前端为原生 JS / Vue 页面。

## 部署入口

| 项目 | 地址 / 说明 |
| --- | --- |
| 公网首页 | `https://156.233.232.47/`（HTTPS 443，edge nginx 终止 TLS） |
| 备用入口 | `https://156.233.232.47:8001/` |
| 管理后台 | `/admin/login.html`（后台入口参数 `adminKey` 由私有交付渠道提供，不写入仓库） |
| 容器 | `nav-hub`，应用端口 `3001`，仅暴露在 Docker 内网 `kj_apps`，由 edge 反向代理 |
| 健康检查 | `GET /api/config/get` |

## 目录结构

```
Nav_Hub/
├── app.js                  # Express 启动入口
├── bin/www                 # HTTP 服务入口
├── config.example.js       # 运行时配置模板（复制为 config.js 后填写）
├── routes/                 # 前台 / 后台 API 路由
├── middleWare/             # 鉴权、授权、验证码等中间件
├── views/                  # EJS / HTML 视图（含后台页面）
├── public/                 # 前端静态资源（admin / assets / brand）
├── musicMp3/ 音乐/         # 悬浮播放器音频资源
├── db/                     # 数据库脚本与访问封装
├── Dockerfile              # 生产镜像（node:18-alpine）
└── docker-compose.yml      # 单容器编排（kj_apps 网络）
```

## 配置与敏感信息

- `config.js` 保存数据库地址、账号密码、`secretKey` 等运行时配置，**已 gitignore，不随仓库分发**。
- 首次部署：复制 `config.example.js` 为 `config.js`，按私有交付渠道提供的值填写；
  `secretKey` 必须替换为随机字符串。
- 服务器上的真实配置保留在项目目录（权限 `600`），并在 `/opt/ops/private/configs/Nav_Hub/` 留有备份。
- 数据库导出（`*.sql` / `数据库.sql`）、`授权码`、`卡密.txt`、`public/uploads/`（用户上传）、
  `demo/` 等均不纳入仓库。

## 构建与部署

```bash
docker compose build
docker compose up -d
docker logs -f nav-hub
```

更新代码：`git pull` 后重新 `docker compose build && docker compose up -d`。
注意：**不要删除运行中的 `config.js` 与 `public/uploads/`**，二者不在仓库内。

## 仓库说明

本仓库为交付源码（`master` 分支），敏感配置均已 gitignore；
仓库中不含任何密码、API Key、数据库备份、授权码 / 卡密或用户上传数据。
