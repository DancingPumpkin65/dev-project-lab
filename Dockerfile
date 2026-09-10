FROM node:lts
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY app.js index.js ./
COPY routes/ ./routes/
COPY controllers/ ./controllers/
COPY models/ ./models/
COPY projects/inventory-dashboard/ ./projects/inventory-dashboard/
COPY projects/booking-check/check.mjs ./projects/booking-check/check.mjs
EXPOSE 3000
CMD ["npm", "start"]
