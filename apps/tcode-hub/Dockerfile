# 构建上下文为 apps/tcode-hub；先在该目录执行 `pnpm run bundle` 生成 dist/hub.mjs 与 dist/web。
# hub.mjs 已内联全部依赖，镜像内不需要 node_modules；SQLite 使用 Node 内置的 node:sqlite，因此要求 Node 24。
FROM node:24-alpine

ENV NODE_ENV=production \
    HUB_HOST=0.0.0.0 \
    HUB_PORT=51234 \
    HUB_DATA_DIR=/data

WORKDIR /app
COPY dist/hub.mjs ./hub.mjs
COPY dist/web ./web

VOLUME ["/data"]
EXPOSE 51234

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.HUB_PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["node", "hub.mjs"]
CMD ["serve"]
