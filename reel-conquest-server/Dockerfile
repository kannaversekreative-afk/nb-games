FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js simhost.js ./
COPY game ./game
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/health >/dev/null || exit 1
USER node
CMD ["node", "server.js"]
