FROM node:20-alpine
WORKDIR /app
COPY server.js phone.js ./
COPY dist/index.html ./dist/index.html
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "server.js"]
