FROM node:18-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY server ./server
EXPOSE 3001
CMD ["node", "server/index.js"]