FROM node:22-alpine
WORKDIR /app
COPY server.js backup.js slogans.txt ./
COPY public ./public
ENV DATA_DIR=/data PORT=3000 NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
