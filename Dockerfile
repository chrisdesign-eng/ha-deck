# 寓控中枢 服务端
# 国内网络拉不到 Docker Hub 时，可以换成镜像源，例如：
#   NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine NPM_REGISTRY=https://registry.npmmirror.com docker compose up -d --build
ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /app
ENV NODE_ENV=production PORT=8099 DATA_DIR=/data TZ=Asia/Shanghai
RUN apk add --no-cache tzdata
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --registry=${NPM_REGISTRY} && npm cache clean --force
COPY server.js ./
COPY lib ./lib
COPY public ./public
VOLUME /data
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1
CMD ["node", "server.js"]
