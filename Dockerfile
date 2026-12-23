FROM node:alpine
RUN apk update && apk upgrade --no-cache

WORKDIR /app
COPY app /app
RUN npm install

ENV FETCH_URL="<undefined>"
ENV FETCH_FILE="url.txt"
ENV FETCH_INTERVAL="5000"

ENTRYPOINT ["node","index.js"]
