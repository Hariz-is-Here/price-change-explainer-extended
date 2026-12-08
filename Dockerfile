FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY . .
RUN npx nuxt prepare && npm run build

FROM node:24-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    NUXT_DATA_DIR=/data \
    NUXT_EXPORTS_DIR=/import/exports \
    NUXT_COMPANY_FILES_DIR=/import/company_files
WORKDIR /app
COPY --from=build /app/.output ./.output
COPY --from=build /app/scripts/backup.mjs /app/scripts/restore.mjs ./scripts/
RUN ln -s .output/server/node_modules node_modules && mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
