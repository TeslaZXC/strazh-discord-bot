FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build && npm test

# В рантайме нужен только собранный файл и админка — без node_modules
FROM node:22-alpine
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3004 DB_PATH=/data/strazh.db
COPY --from=build /app/dist ./dist
VOLUME /data
EXPOSE 3004
CMD ["node", "dist/server.mjs"]
