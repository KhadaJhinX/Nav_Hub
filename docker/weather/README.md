# 本地天气代理（kj-weather）

首页天气卡片原先请求 `https://api.xfyun.club/weather/`（作者的外部接口，已不可用，页面显示「获取失败! null」）。
这里用一个小容器把 open-meteo 的数据转成该接口的返回结构，前端改为请求同域 `/api/weather`。

## 部署

```bash
docker build -t kj-weather:latest /root/Nav_Hub/docker/weather
docker rm -f kj-weather 2>/dev/null
docker run -d --name kj-weather --network cloud_hub_default --restart unless-stopped kj-weather:latest
```

nginx（/etc/nginx/conf.d/nav.inc，宿主路径 /root/Token_Hub/proxy/nav.inc）里加：

```nginx
location = /api/weather {
    proxy_pass http://kj-weather:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Connection "";
    proxy_connect_timeout 5s;
    proxy_read_timeout 15s;
}
```

## 可调环境变量

- `LAT` / `LON`：经纬度，默认 35.3030 / 113.9268（新乡）
- `CITY`：显示的城市名，默认「新乡」

取数失败时返回 `high/low = "--"`，前端不会报错。
