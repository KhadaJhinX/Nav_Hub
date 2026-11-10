FROM node:18-alpine

ENV TZ=Asia/Shanghai

WORKDIR /app

# 依赖层（纯 JS 依赖，无原生编译）
# 注意：bin/www.js 运行期 require('colors-console')，而它在 devDependencies，
# 因此必须 --include=dev 安装完整依赖，否则启动即 MODULE_NOT_FOUND。
COPY package.json package-lock.json ./
# node-word-detection 是原生模块（敏感词过滤），需要临时编译链
RUN apk add --no-cache redis && apk add --no-cache --virtual .build-deps python3 make g++ \
    && npm install --registry=https://registry.npmmirror.com --include=dev --no-audit --no-fund \
    && npm cache clean --force \
    && apk del .build-deps

# 应用代码（含 public 静态资源、brand 品牌资源、views）
COPY . .

# 运行期需要可写的目录
RUN mkdir -p cache public/uploads public/brand /data \
    && chmod +x /app/docker-entrypoint.sh \
    && chown -R node:node /app /data

USER node

ENV NODE_ENV=production

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3001/api/config/get || exit 1

CMD ["/app/docker-entrypoint.sh"]
