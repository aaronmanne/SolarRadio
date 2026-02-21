FROM node:18-alpine AS build
WORKDIR /app/client

ARG VITE_SOCKET_URL
ENV VITE_SOCKET_URL=${VITE_SOCKET_URL}

COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client ./
RUN npm run build
FROM nginx:1.25-alpine
COPY --from=build /app/client/dist /usr/share/nginx/html
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
