# Organigrama interactivo — imagen de producción
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    API_PORT=3001 \
    DATA_DIR=/app/data
COPY package.json package-lock.json ./
# tsx se usa para ejecutar el servidor TypeScript
RUN npm ci --omit=dev && npm install --no-save tsx@4 && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
VOLUME ["/app/data"]
EXPOSE 3001
CMD ["npx", "tsx", "server/index.ts"]
