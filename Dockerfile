FROM node:lts
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY app.js index.js ./
COPY routes/ ./routes/
COPY controllers/ ./controllers/
COPY models/ ./models/
EXPOSE 3000
CMD ["npm", "start"]
