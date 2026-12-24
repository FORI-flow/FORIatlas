FROM node:24-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN ATLAS_API=/ npm run build
FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ /app/backend/
COPY --from=frontend /app/frontend/dist /app/frontend/dist
ENV DEMO_MODE=true
EXPOSE 8000
CMD ["sh","-c","uvicorn mvp:app --app-dir backend/app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
