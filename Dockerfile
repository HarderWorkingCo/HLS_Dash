# Production container builds static assets, then serves them via a tiny HTTP server
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* .npmrc* ./
RUN npm ci || npm install
COPY . .
RUN npm run build

FROM caddy:2-alpine
WORKDIR /srv
COPY --from=build /app/dist/ /srv/
EXPOSE 80
CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":80"]
